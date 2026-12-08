-- Bloqueio de cliente (função 5 do Agenda Ágil).
--
-- NÃO APLICADO — aguardar a confirmação do Carlos antes de rodar no banco.
-- O código degrada com graça sem este SQL: o bloqueio é ignorado no fluxo
-- público e a aba Clientes avisa que falta aplicar a migração.
--
-- Listas de faltosos e perdidos não precisam de tabela nova: são calculadas
-- a partir de bookings (status 'no_show' e última data de agendamento).
-- O QR da página pública também não precisa de tabela: é gerado no admin
-- a partir da URL do site.

-- Clientes bloqueados para agendamento online (o bloqueio vale para o
-- fluxo público; a admin ainda pode criar agendamento/recorrência para ela).
create table if not exists public.blocked_clients (
  id uuid primary key default gen_random_uuid(),
  customer_phone text not null unique,
  customer_name text not null,
  reason text,
  blocked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists idx_blocked_clients_phone on public.blocked_clients (customer_phone);
