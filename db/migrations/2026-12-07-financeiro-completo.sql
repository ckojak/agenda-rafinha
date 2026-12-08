-- Financeiro completo (função 4 do Agenda Ágil): caixa (entradas/saídas),
-- comissões por profissional e fechamento de caixa (conciliação).
--
-- NÃO APLICADO — aguardar a confirmação do Carlos antes de rodar no banco.
-- O código degrada com graça sem este SQL: a aba Caixa avisa que falta
-- aplicar a migração e nada quebra.

-- Taxa de comissão por profissional (ex.: 10 = 10% do valor do serviço).
-- A comissão é gerada sozinha quando um agendamento é marcado como Concluído.
alter table public.professionals
  add column if not exists commission_rate_percent numeric(5,2) not null default 0;

-- Movimentações de caixa do estúdio (entradas e saídas manuais).
-- Ex.: venda de produto, compra de material, pagamento de comissão, retirada.
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('in', 'out')),
  category text not null,
  description text,
  amount_cents int not null check (amount_cents > 0),
  movement_date date not null default current_date,
  payment_method text not null default 'cash' check (payment_method in ('pix', 'card', 'cash')),
  professional_id uuid references public.professionals(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_cash_movements_date on public.cash_movements (movement_date);

-- Comissões: 1 por agendamento concluído (só quando a profissional tem
-- taxa > 0). status 'pending' até a admin marcar como paga.
create table if not exists public.commissions (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  rate_percent numeric(5,2) not null,
  amount_cents int not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (booking_id)
);
create index if not exists idx_commissions_professional on public.commissions (professional_id);

-- Fechamento de caixa (conciliação): o que o caixa manual deveria ter
-- (expected) vs o que foi contado (counted). difference = counted - expected.
create table if not exists public.cash_closures (
  id uuid primary key default gen_random_uuid(),
  start_date date not null,
  end_date date not null,
  expected_cents int not null,
  counted_cents int not null,
  difference_cents int not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_cash_closures_date on public.cash_closures (start_date);
