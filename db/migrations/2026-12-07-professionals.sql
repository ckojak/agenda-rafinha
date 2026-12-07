-- ============================================================================
-- Multi-profissional — Lash Rhafinha Morais (07/12/2026)
-- NÃO APLICADO — aguardando confirmação do Carlos (regra dele).
-- Rode o arquivo inteiro de uma vez no SQL Editor do Neon. As instruções
-- são idempotentes (IF NOT EXISTS / ON CONFLICT / WHERE IS NULL): se parar
-- no meio, pode rodar de novo.
--
-- O que faz:
--  1. Cria a tabela professionals (Rafinha é a primeira).
--  2. Liga services e bookings a uma profissional (serviços e agendamentos
--     existentes passam a ser da Rafinha).
--  3. Corrige o índice único de horário: antes era (data, hora) — duas
--     profissionais NÃO poderiam atender no mesmo horário. Agora é
--     (profissional, data, hora).
--  4. get_day_slots() e create_booking() passam a filtrar por profissional
--     (parâmetro novo com default — chamadas antigas continuam funcionando).
--  5. get_booking_status() devolve também o nome da profissional.
--
-- Horários de atendimento (business_hours) continuam GLOBAIS (do estúdio)
-- nesta versão — a disponibilidade de cada profissional é definida pelos
-- agendamentos dela. Horários por profissional ficam para um próximo passo.
-- ============================================================================

-- 1. Tabela professionals
create table if not exists public.professionals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  title text,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists professionals_updated_at on public.professionals;
create trigger professionals_updated_at
  before update on public.professionals
  for each row execute function public.set_updated_at();

-- Rafinha é a primeira profissional (id fixo para o backfill ser determinístico).
insert into public.professionals (id, name, title, active, sort_order)
values ('11111111-1111-1111-1111-111111111111', 'Rafinha Moraes', 'Lash designer', true, 1)
on conflict (id) do nothing;

-- 2. services -> professional_id
alter table public.services add column if not exists professional_id uuid references public.professionals(id);
update public.services set professional_id = '11111111-1111-1111-1111-111111111111' where professional_id is null;
alter table public.services alter column professional_id set not null;
create index if not exists services_professional_idx on public.services (professional_id);

-- 3. bookings -> professional_id (herda da profissional do serviço)
alter table public.bookings add column if not exists professional_id uuid references public.professionals(id);
update public.bookings b set professional_id = s.professional_id
  from public.services s where s.id = b.service_id and b.professional_id is null;
alter table public.bookings alter column professional_id set not null;
create index if not exists bookings_professional_idx on public.bookings (professional_id);

-- 4. Índice único de horário passa a incluir a profissional
drop index if exists public.bookings_unique_active_slot;
create unique index if not exists bookings_unique_active_slot
  on public.bookings (professional_id, booking_date, start_time)
  where status in ('pending', 'confirmed');

-- 5. get_day_slots(date, duration, professional_id default null)
--    professional_id null = comportamento antigo (qualquer agendamento bloqueia).
drop function if exists public.get_day_slots(date, int);
create or replace function public.get_day_slots(p_date date, p_duration_minutes int, p_professional_id uuid default null)
returns jsonb
language plpgsql
as $$
declare
  v_weekday int;
  v_open boolean;
  v_start time;
  v_end time;
  v_now_time time := (now() at time zone 'America/Sao_Paulo')::time;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_slots jsonb := '[]'::jsonb;
  v_t time;
  v_slot_end time;
  v_busy boolean;
begin
  perform public.release_expired_bookings();

  v_weekday := extract(dow from p_date)::int; -- 0 = Domingo
  select bh.is_open, bh.start_time, bh.end_time
    into v_open, v_start, v_end
    from public.business_hours bh where bh.weekday = v_weekday;

  if not found or not v_open then
    return jsonb_build_object('date', p_date, 'open', false, 'slots', '[]'::jsonb);
  end if;

  v_t := v_start;
  while v_t + (p_duration_minutes || ' minutes')::interval <= v_end loop
    v_slot_end := v_t + (p_duration_minutes || ' minutes')::interval;
    if p_date = v_today and v_t <= v_now_time then
      v_busy := true;
    else
      select exists (
        select 1 from public.bookings b
        where b.booking_date = p_date
          and b.status in ('pending', 'confirmed')
          and (b.status = 'confirmed' or b.expires_at > now())
          and (p_professional_id is null or b.professional_id = p_professional_id)
          and b.start_time < v_slot_end
          and b.end_time > v_t
      ) into v_busy;
    end if;
    v_slots := v_slots || jsonb_build_object(
      'start_time', to_char(v_t, 'HH24:MI'),
      'end_time', to_char(v_slot_end, 'HH24:MI'),
      'status', case when v_busy then 'busy' else 'free' end
    );
    v_t := v_t + interval '30 minutes';
  end loop;

  return jsonb_build_object('date', p_date, 'open', true, 'slots', v_slots);
end;
$$;

-- 6. create_booking(..., p_professional_id uuid default null)
--    null = usa a profissional do serviço. Se informado e diferente do
--    serviço, erro. Trava de advisory lock passa a incluir a profissional.
--    Conflito de horário só conta na mesma profissional.
drop function if exists public.create_booking(uuid, date, time, text, text, text, text, int);
create or replace function public.create_booking(
  p_service_id uuid,
  p_booking_date date,
  p_start_time time,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_payment_method text,
  p_hold_minutes int default 30,
  p_professional_id uuid default null
)
returns jsonb
language plpgsql
as $$
declare
  v_service record;
  v_professional_id uuid;
  v_professional_name text;
  v_end_time time;
  v_deposit_cents int;
  v_expires_at timestamptz;
  v_booking_id uuid;
  v_weekday int;
  v_hours record;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_now_time time := (now() at time zone 'America/Sao_Paulo')::time;
  v_conflict boolean;
begin
  select * into v_service
    from public.services
    where id = p_service_id and is_active = true;
  if not found then
    raise exception 'Serviço indisponível';
  end if;

  -- Profissional: a informada, ou a do serviço.
  v_professional_id := coalesce(p_professional_id, v_service.professional_id);
  if p_professional_id is not null and p_professional_id <> v_service.professional_id then
    raise exception 'Serviço não é desta profissional';
  end if;
  select name into v_professional_name
    from public.professionals
    where id = v_professional_id and active = true;
  if not found then
    raise exception 'Profissional indisponível';
  end if;

  perform pg_advisory_xact_lock(hashtext('agenda-rafinha-' || v_professional_id::text || '-' || p_booking_date::text));

  if p_booking_date < v_today then
    raise exception 'Não é possível agendar em data passada';
  end if;
  if p_booking_date = v_today and p_start_time <= v_now_time then
    raise exception 'Horário já passou';
  end if;
  if length(btrim(p_customer_name)) < 2 then
    raise exception 'Informe seu nome';
  end if;
  if p_customer_phone !~ '^\d{10,11}$' then
    raise exception 'WhatsApp inválido — use só números com DDD';
  end if;
  if p_payment_method not in ('pix', 'card') then
    raise exception 'Forma de pagamento inválida';
  end if;

  v_end_time := p_start_time + (v_service.duration_minutes || ' minutes')::interval;
  v_weekday := extract(dow from p_booking_date)::int;
  select * into v_hours from public.business_hours where weekday = v_weekday;
  if not found or not v_hours.is_open then
    raise exception 'Estúdio fechado neste dia';
  end if;
  if p_start_time < v_hours.start_time or v_end_time > v_hours.end_time then
    raise exception 'Horário fora do atendimento';
  end if;

  perform public.release_expired_bookings();

  select exists (
    select 1 from public.bookings b
    where b.booking_date = p_booking_date
      and b.professional_id = v_professional_id
      and b.status in ('pending', 'confirmed')
      and (b.status = 'confirmed' or b.expires_at > now())
      and b.start_time < v_end_time
      and b.end_time > p_start_time
  ) into v_conflict;
  if v_conflict then
    raise exception 'Horário indisponível';
  end if;

  -- 50% do preço, em centavos, arredondado para cima (divisão inteira).
  v_deposit_cents := (v_service.price_cents + 1) / 2;
  v_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  insert into public.bookings (
    professional_id, service_id, booking_date, start_time, end_time,
    customer_name, customer_phone, customer_email,
    status, payment_method, deposit_amount_cents, deposit_status, expires_at
  ) values (
    v_professional_id, p_service_id, p_booking_date, p_start_time, v_end_time,
    btrim(p_customer_name), p_customer_phone, nullif(btrim(p_customer_email), ''),
    'pending', p_payment_method, v_deposit_cents, 'pending', v_expires_at
  ) returning id into v_booking_id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'professional_id', v_professional_id,
    'professional_name', v_professional_name,
    'service_id', p_service_id,
    'service_name', v_service.name,
    'service_price_cents', v_service.price_cents,
    'deposit_amount_cents', v_deposit_cents,
    'booking_date', p_booking_date,
    'start_time', to_char(p_start_time, 'HH24:MI'),
    'end_time', to_char(v_end_time, 'HH24:MI'),
    'expires_at', v_expires_at,
    'status', 'pending'
  );
end;
$$;

-- 7. get_booking_status devolve também o nome da profissional
create or replace function public.get_booking_status(p_booking_id uuid)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'status', b.status,
    'deposit_status', b.deposit_status,
    'payment_method', b.payment_method,
    'professional_id', b.professional_id,
    'professional_name', pr.name,
    'service_name', s.name,
    'service_price_cents', s.price_cents,
    'deposit_amount_cents', b.deposit_amount_cents,
    'booking_date', to_char(b.booking_date, 'YYYY-MM-DD'),
    'start_time', to_char(b.start_time, 'HH24:MI'),
    'end_time', to_char(b.end_time, 'HH24:MI'),
    'expires_at', b.expires_at,
    'mp_payment_id', b.mp_payment_id,
    'pix_qr_code_base64', case when b.status = 'pending' then b.pix_qr_code_base64 end,
    'pix_copy_paste', case when b.status = 'pending' then b.pix_copy_paste end
  )
  from public.bookings b
  join public.services s on s.id = b.service_id
  left join public.professionals pr on pr.id = b.professional_id
  where b.id = p_booking_id;
$$;
