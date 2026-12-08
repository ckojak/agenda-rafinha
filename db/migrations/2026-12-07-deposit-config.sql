-- ============================================================================
-- Depósito configurável por serviço + opção de pagar 100% (ideia da Brenda)
-- 07/12/2026 — NÃO APLICADO, aguardando confirmação do Carlos (regra dele).
-- Rode o arquivo inteiro de uma vez no SQL Editor do Neon. As instruções
-- são idempotentes (IF NOT EXISTS / add column if not exists): se parar no
-- meio, pode rodar de novo.
--
-- O que faz:
--  1. services ganha a configuração do sinal:
--       deposit_type ('percent' | 'fixed'), deposit_percent (padrão 50),
--       deposit_fixed_cents (valor fixo, quando o tipo for 'fixed') e
--       allow_full_payment (toggle: a cliente pode pagar 100% no site).
--  2. bookings ganha payment_kind ('deposit' | 'full'): registra se o
--     pagamento foi só o sinal ou o valor integral.
--  3. create_booking() passa a receber p_payment_kind (10º parâmetro,
--     default 'deposit') e calcula o valor a pagar agora no servidor:
--       full    -> preço cheio (só se allow_full_payment; senão, erro)
--       fixed   -> deposit_fixed_cents (nunca maior que o preço)
--       percent -> preço × deposit_percent% (arredondado para cima)
--     Sem o SQL aplicado, o código (API + frontend) continua se comportando
--     exatamente como hoje (sinal de 50%, sem opção de 100%): as APIs
--     detectam as colunas e só usam o novo caminho quando elas existem.
--  4. get_booking_status() devolve também payment_kind.
--
-- A matemática da taxa 50/50 (split) continua valendo sobre o valor pago
-- (sinal ou integral): a taxa é calculada em cima de deposit_amount_cents,
-- que passa a ser "o valor a pagar agora" (sinal ou preço cheio).
-- ============================================================================

-- 1. Configuração do sinal em services
alter table public.services
  add column if not exists deposit_type text not null default 'percent'
    check (deposit_type in ('percent', 'fixed'));
alter table public.services
  add column if not exists deposit_percent int not null default 50
    check (deposit_percent > 0 and deposit_percent <= 100);
alter table public.services
  add column if not exists deposit_fixed_cents int
    check (deposit_fixed_cents is null or deposit_fixed_cents > 0);
alter table public.services
  add column if not exists allow_full_payment boolean not null default false;

-- 2. Tipo de pagamento em bookings
alter table public.bookings
  add column if not exists payment_kind text not null default 'deposit'
    check (payment_kind in ('deposit', 'full'));

-- 3. create_booking(..., p_professional_id uuid default null,
--                    p_payment_kind text default 'deposit')
drop function if exists public.create_booking(uuid, date, time, text, text, text, text, int, uuid);
create or replace function public.create_booking(
  p_service_id uuid,
  p_booking_date date,
  p_start_time time,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_payment_method text,
  p_hold_minutes int default 30,
  p_professional_id uuid default null,
  p_payment_kind text default 'deposit'
)
returns jsonb
language plpgsql
as $$
declare
  v_service record;
  v_professional_id uuid;
  v_professional_name text;
  v_end_time time;
  v_amount_cents int;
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
  if p_payment_kind not in ('deposit', 'full') then
    raise exception 'Tipo de pagamento inválido';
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

  -- Valor a pagar agora (sinal ou integral), calculado NO SERVIDOR.
  if p_payment_kind = 'full' then
    if not coalesce(v_service.allow_full_payment, false) then
      raise exception 'Este serviço não permite pagamento integral';
    end if;
    v_amount_cents := v_service.price_cents;
  elsif v_service.deposit_type = 'fixed' and v_service.deposit_fixed_cents is not null then
    v_amount_cents := least(v_service.deposit_fixed_cents, v_service.price_cents);
  else
    -- Percentual sobre o preço, arredondado para cima (divisão inteira).
    v_amount_cents := (v_service.price_cents * coalesce(v_service.deposit_percent, 50) + 99) / 100;
  end if;
  v_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  insert into public.bookings (
    professional_id, service_id, booking_date, start_time, end_time,
    customer_name, customer_phone, customer_email,
    status, payment_method, payment_kind, deposit_amount_cents, deposit_status, expires_at
  ) values (
    v_professional_id, p_service_id, p_booking_date, p_start_time, v_end_time,
    btrim(p_customer_name), p_customer_phone, nullif(btrim(p_customer_email), ''),
    'pending', p_payment_method, p_payment_kind, v_amount_cents, 'pending', v_expires_at
  ) returning id into v_booking_id;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'professional_id', v_professional_id,
    'professional_name', v_professional_name,
    'service_id', p_service_id,
    'service_name', v_service.name,
    'service_price_cents', v_service.price_cents,
    'payment_kind', p_payment_kind,
    'deposit_amount_cents', v_amount_cents,
    'booking_date', p_booking_date,
    'start_time', to_char(p_start_time, 'HH24:MI'),
    'end_time', to_char(v_end_time, 'HH24:MI'),
    'expires_at', v_expires_at,
    'status', 'pending'
  );
end;
$$;

-- 4. get_booking_status devolve também payment_kind
create or replace function public.get_booking_status(p_booking_id uuid)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'status', b.status,
    'deposit_status', b.deposit_status,
    'payment_method', b.payment_method,
    'payment_kind', b.payment_kind,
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
