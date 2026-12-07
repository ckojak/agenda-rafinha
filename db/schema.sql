-- ============================================================================
-- Lash Rhafinha Morais — Agenda Online
-- Schema do banco (Neon Postgres, plano gratuito)
-- Rode com: psql "$DATABASE_URL" -f db/schema.sql
--           (ou cole no SQL Editor do painel do Neon)
-- Depois rode db/seed.sql para os serviços e horários iniciais.
-- ============================================================================
-- Tabelas: services, business_hours, bookings, payments, webhook_logs
-- Funções:
--   get_day_slots(date, duration_minutes) -> horários livres/ocupados do dia
--   get_booking_status(uuid)              -> status seguro de um agendamento
--   create_booking(...)                   -> cria a reserva com trava de dia
--   release_expired_bookings()            -> libera reservas pendentes expiradas
-- Fuso de referência: America/Sao_Paulo
-- O acesso é feito SOMENTE pela API (Vercel Serverless Functions) com a
-- DATABASE_URL. O frontend nunca fala com o banco direto.
-- ============================================================================

-- gen_random_uuid() é nativo do PostgreSQL 13+ (sem extensão necessária).

-- ---------------------------------------------------------------------------
-- Função utilitária: mantém updated_at atualizado
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- services — serviços oferecidos (editáveis no painel admin)
-- price_cents: preço cheio do serviço, em centavos (ex.: R$ 100,00 = 10000)
-- duration_minutes: duração do atendimento
-- ---------------------------------------------------------------------------
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price_cents int not null check (price_cents > 0),
  duration_minutes int not null check (duration_minutes > 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists services_updated_at on public.services;
create trigger services_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- business_hours — dias e horários de atendimento (editáveis no painel admin)
-- weekday: 0 = Domingo ... 6 = Sábado (mesmo padrão do EXTRACT(DOW))
-- ---------------------------------------------------------------------------
create table if not exists public.business_hours (
  id uuid primary key default gen_random_uuid(),
  weekday int not null unique check (weekday between 0 and 6),
  is_open boolean not null default true,
  start_time time not null default '09:00',
  end_time time not null default '18:00',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists business_hours_updated_at on public.business_hours;
create trigger business_hours_updated_at
  before update on public.business_hours
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- bookings — agendamentos
-- status: pending (aguardando o sinal de 50%) | confirmed | cancelled
--         | expired (reserva expirou sem pagamento) | no_show (faltou)
-- deposit_amount_cents: sinal de 50% do preço do serviço, em centavos
-- deposit_status: pending | paid | refunded
-- payment_method: pix | card
-- NUNCA salvar aqui: número de cartão, CVV, validade. Só o que o MP devolve
-- (id do pagamento, bandeira e últimos 4 dígitos vão para a tabela payments).
-- expires_at: prazo da reserva pendente (padrão 30 min, configurável na
--   API via PENDING_HOLD_MINUTES). Sem pagamento até lá, o horário é
--   liberado de novo.
-- ---------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id),
  booking_date date not null,
  start_time time not null,
  end_time time not null,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'cancelled', 'expired', 'no_show')),
  payment_method text not null check (payment_method in ('pix', 'card')),
  deposit_amount_cents int not null check (deposit_amount_cents > 0),
  deposit_status text not null default 'pending'
    check (deposit_status in ('pending', 'paid', 'refunded')),
  mp_payment_id text,
  mp_preference_id text,
  pix_qr_code text,
  pix_qr_code_base64 text,
  pix_copy_paste text,
  expires_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists bookings_updated_at on public.bookings;
create trigger bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- Segunda camada contra corrida no mesmo horário (a primeira é a trava de
-- advisory lock dentro de create_booking). Horários cancelados/expirados
-- não contam: o índice é parcial e o horário fica livre de novo.
create unique index if not exists bookings_unique_active_slot
  on public.bookings (booking_date, start_time)
  where status in ('pending', 'confirmed');
create index if not exists bookings_date_idx on public.bookings (booking_date, start_time);
create index if not exists bookings_phone_idx on public.bookings (customer_phone);

-- ---------------------------------------------------------------------------
-- payments — pagamentos do sinal (um por agendamento)
-- amount_cents: valor cobrado (50% do serviço), em centavos
-- status: pending | approved | rejected | cancelled | refunded | underpaid
-- card_brand / card_last4: SÓ o que o Mercado Pago devolve (ex.: 'visa',
-- '0000'). Nunca número completo, CVV ou validade.
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  mp_payment_id text,
  mp_preference_id text,
  method text not null check (method in ('pix', 'card')),
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'refunded', 'underpaid')),
  card_brand text,
  card_last4 text,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists payments_updated_at on public.payments;
create trigger payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();
-- Um pagamento por agendamento (o sinal de 50%): a unicidade permite o
-- upsert idempotente na criação do pagamento.
create unique index if not exists payments_booking_unique on public.payments (booking_id);
create index if not exists payments_mp_idx on public.payments (mp_payment_id);

-- ---------------------------------------------------------------------------
-- webhook_logs — registro de TODAS as notificações recebidas do Mercado Pago
-- (auditoria: o que chegou, quando, com qual valor e o que foi feito)
-- ---------------------------------------------------------------------------
create table if not exists public.webhook_logs (
  id uuid primary key default gen_random_uuid(),
  payment_id text,
  booking_id uuid references public.bookings(id),
  event_type text,
  payment_status text,
  amount_cents int,
  payer_email text,
  is_sandbox boolean,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists webhook_logs_booking_idx on public.webhook_logs (booking_id);
create index if not exists webhook_logs_payment_idx on public.webhook_logs (payment_id);

-- ============================================================================
-- Funções
-- ============================================================================

-- Libera reservas pendentes cujo prazo expirou (status -> 'expired').
-- Chamada oportunista dentro de get_day_slots() e create_booking().
-- Para rodar sozinha, agende uma chamada periódica a /api/cron/release-expired
-- (Vercel Cron ou qualquer agendador HTTP) — ver README.
create or replace function public.release_expired_bookings()
returns int
language sql
as $$
  with released as (
    update public.bookings
    set status = 'expired', updated_at = now()
    where status = 'pending'
      and expires_at is not null
      and expires_at < now()
    returning 1
  )
  select count(*)::int from released;
$$;

-- Horários de um dia: livres ou ocupados, SEM nomes.
-- p_duration_minutes: duração do serviço escolhido (o horário só aparece
-- livre se o serviço inteiro couber até o fechamento e sem sobreposição).
-- Intervalo entre inícios: 30 min. Horários no passado (hoje) saem como busy.
create or replace function public.get_day_slots(p_date date, p_duration_minutes int)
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

-- Status seguro de um agendamento (o que a cliente vê na tela de pagamento
-- e na página de retorno). Não devolve nome, telefone ou e-mail.
create or replace function public.get_booking_status(p_booking_id uuid)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'status', b.status,
    'deposit_status', b.deposit_status,
    'payment_method', b.payment_method,
    'service_name', s.name,
    'service_price_cents', s.price_cents,
    'deposit_amount_cents', b.deposit_amount_cents,
    'booking_date', to_char(b.booking_date, 'YYYY-MM-DD'),
    'start_time', to_char(b.start_time, 'HH24:MI'),
    'end_time', to_char(b.end_time, 'HH24:MI'),
    'expires_at', b.expires_at,
    'mp_payment_id', b.mp_payment_id,
    -- QR/copia-e-cola só enquanto a reserva está pendente: permite a cliente
    -- voltar ao site (depois de sair para pagar no banco) e retomar a tela
    -- do Pix sem gerar outra reserva. Depois de confirmado/expirado, some.
    'pix_qr_code_base64', case when b.status = 'pending' then b.pix_qr_code_base64 end,
    'pix_copy_paste', case when b.status = 'pending' then b.pix_copy_paste end
  )
  from public.bookings b
  join public.services s on s.id = b.service_id
  where b.id = p_booking_id;
$$;

-- Cria a reserva com trava de concorrência.
-- Trava de advisory lock por dia: duas clientes criando no mesmo dia passam
-- em fila dentro da transação, então a checagem de sobreposição + insert é
-- atômica. Sem isso, duas reservas no mesmo horário poderiam passar juntas.
-- O sinal é sempre 50% do preço do serviço, calculado AQUI no servidor
-- (nunca confie no valor que vem do frontend).
-- Retorna o agendamento criado (id, valores, expiração) ou levanta exceção.
create or replace function public.create_booking(
  p_service_id uuid,
  p_booking_date date,
  p_start_time time,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_payment_method text,
  p_hold_minutes int default 30
)
returns jsonb
language plpgsql
as $$
declare
  v_service record;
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
  perform pg_advisory_xact_lock(hashtext('agenda-rafinha-' || p_booking_date::text));

  select * into v_service
    from public.services
    where id = p_service_id and is_active = true;
  if not found then
    raise exception 'Serviço indisponível';
  end if;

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
    service_id, booking_date, start_time, end_time,
    customer_name, customer_phone, customer_email,
    status, payment_method, deposit_amount_cents, deposit_status, expires_at
  ) values (
    p_service_id, p_booking_date, p_start_time, v_end_time,
    btrim(p_customer_name), p_customer_phone, nullif(btrim(p_customer_email), ''),
    'pending', p_payment_method, v_deposit_cents, 'pending', v_expires_at
  ) returning id into v_booking_id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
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
