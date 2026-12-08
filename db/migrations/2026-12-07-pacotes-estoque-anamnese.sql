-- ============================================================================
-- Pacotes, estoque, anamnese digital e recorrência (espelho da Agenda Ágil)
-- 07/12/2026 — NÃO APLICADO, aguardando confirmação do Carlos (regra dele).
-- Rode o arquivo inteiro de uma vez no SQL Editor do Neon. As instruções
-- são idempotentes (IF NOT EXISTS / ON CONFLICT): se parar no meio, pode
-- rodar de novo.
--
-- O que faz:
--  1. Pacotes: package_models (modelos: serviço, nº de sessões, preço) e
--     package_purchases (compra da cliente, com sessões restantes) e
--     package_usages (baixa de sessão por atendimento concluído).
--  2. Estoque: stock_products (produtos e quantidades), stock_movements
--     (entradas/saídas/ajustes) e service_stock_usage (quanto de cada
--     produto um serviço consome por atendimento).
--  3. Anamnese: anamnese_templates (modelos de ficha, perguntas em JSON) e
--     anamnese_responses (respostas da cliente, com assinatura e token de
--     link único por agendamento).
--  4. Recorrência: recurrences (série: serviço, cliente, frequência
--     semanal/quinzenal/mensal, nº de ocorrências) e bookings.recurrence_id
--     (liga cada agendamento da série).
--
-- Sem o SQL aplicado, o código (API + admin) detecta as tabelas e mostra
-- aviso "aplique o SQL" em vez de quebrar: nada muda no fluxo atual.
-- A baixa automática (pacote/estoque) só acontece quando o admin marca um
-- agendamento como Concluído — e só se as tabelas existirem.
-- ============================================================================

-- 1. Pacotes ---------------------------------------------------------------
create table if not exists public.package_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  service_id uuid not null references public.services(id),
  sessions_total int not null check (sessions_total > 0),
  price_cents int not null check (price_cents > 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists package_models_updated_at on public.package_models;
create trigger package_models_updated_at
  before update on public.package_models
  for each row execute function public.set_updated_at();

create table if not exists public.package_purchases (
  id uuid primary key default gen_random_uuid(),
  package_model_id uuid not null references public.package_models(id),
  customer_name text not null,
  customer_phone text not null,
  sessions_total int not null check (sessions_total > 0),
  sessions_remaining int not null check (sessions_remaining >= 0),
  price_paid_cents int not null check (price_paid_cents >= 0),
  status text not null default 'active'
    check (status in ('active', 'used', 'cancelled')),
  purchased_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists package_purchases_phone_idx
  on public.package_purchases (customer_phone);
drop trigger if exists package_purchases_updated_at on public.package_purchases;
create trigger package_purchases_updated_at
  before update on public.package_purchases
  for each row execute function public.set_updated_at();

create table if not exists public.package_usages (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.package_purchases(id),
  booking_id uuid not null references public.bookings(id),
  used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists package_usages_booking_unique
  on public.package_usages (booking_id);

-- 2. Estoque ----------------------------------------------------------------
create table if not exists public.stock_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null default 'un',
  quantity numeric not null default 0,
  min_quantity numeric not null default 0,
  cost_cents int,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists stock_products_updated_at on public.stock_products;
create trigger stock_products_updated_at
  before update on public.stock_products
  for each row execute function public.set_updated_at();

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.stock_products(id),
  kind text not null check (kind in ('in', 'out', 'adjust')),
  quantity numeric not null check (quantity > 0),
  reason text,
  booking_id uuid references public.bookings(id),
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id);

-- Quanto de cada produto um serviço consome por atendimento (baixa
-- automática quando o agendamento é marcado como Concluído).
create table if not exists public.service_stock_usage (
  service_id uuid not null references public.services(id),
  product_id uuid not null references public.stock_products(id),
  quantity_per_service numeric not null check (quantity_per_service > 0),
  primary key (service_id, product_id)
);

-- 3. Anamnese digital -------------------------------------------------------
create table if not exists public.anamnese_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- questions: [{ "id": "alergia", "label": "Você tem alergia a algum produto?",
  --               "type": "yesno" | "text" | "choice", "options": ["..."] }]
  questions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists anamnese_templates_updated_at on public.anamnese_templates;
create trigger anamnese_templates_updated_at
  before update on public.anamnese_templates
  for each row execute function public.set_updated_at();

create table if not exists public.anamnese_responses (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  template_id uuid references public.anamnese_templates(id),
  answers jsonb not null default '{}'::jsonb,
  signature_name text,
  filled_at timestamptz,
  -- Token do link enviado à cliente (/anamnese?token=<uuid>): sem login.
  token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists anamnese_responses_booking_idx
  on public.anamnese_responses (booking_id);
drop trigger if exists anamnese_responses_updated_at on public.anamnese_responses;
create trigger anamnese_responses_updated_at
  before update on public.anamnese_responses
  for each row execute function public.set_updated_at();

-- 4. Recorrência ------------------------------------------------------------
create table if not exists public.recurrences (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id),
  professional_id uuid references public.professionals(id),
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  payment_method text not null check (payment_method in ('pix', 'card')),
  frequency text not null check (frequency in ('weekly', 'biweekly', 'monthly')),
  occurrences int not null check (occurrences > 1),
  start_date date not null,
  start_time time not null,
  status text not null default 'active'
    check (status in ('active', 'finished', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists recurrences_updated_at on public.recurrences;
create trigger recurrences_updated_at
  before update on public.recurrences
  for each row execute function public.set_updated_at();

alter table public.bookings
  add column if not exists recurrence_id uuid references public.recurrences(id);
create index if not exists bookings_recurrence_idx
  on public.bookings (recurrence_id);
