-- Clientes cadastradas (importação/exportação CSV no formato do Agenda Ágil).
--
-- NÃO APLICADO — aguardar a confirmação do Carlos antes de rodar no banco.
-- O código degrada com graça sem este SQL: a aba Clientes avisa que falta
-- aplicar a migração e a importação fica indisponível; bloqueio, faltosos,
-- perdidos e QR continuam funcionando como hoje.
--
-- A lista importada serve para a profissional trazer a base de clientes que
-- ela já tem no Agenda Ágil (ou em planilha) sem digitar uma por uma, e para
-- exportar a base atual no mesmo formato.
-- NUNCA importar a lista de outra profissional: cada uma importa a própria.

-- Clientes do estúdio. O telefone é a identidade da cliente (a mesma pessoa
-- pode ser atendida por qualquer profissional do estúdio).
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid references public.professionals(id) on delete set null,
  name text not null,
  phone text not null, -- só dígitos, DDD + número (10 ou 11 dígitos)
  email text,
  birthday date, -- "Data de aniversário" do CSV (DD/MM/YYYY)
  status text not null default 'Ativo',
  total_bookings int not null default 0, -- "Total de Agendamentos" do CSV
  source text not null default 'importacao_csv',
  imported_at timestamptz not null default now(),
  created_at timestamptz not null default now() -- "Registrado em" do CSV
);
-- Unicidade por (profissional, telefone); professional_id nulo = do estúdio.
-- O coalesce é necessário porque NULL não conflita num unique comum.
create unique index if not exists idx_clients_professional_phone
  on public.clients (coalesce(professional_id, '00000000-0000-0000-0000-000000000000'::uuid), phone);
create index if not exists idx_clients_phone on public.clients (phone);
create index if not exists idx_clients_name on public.clients (name);
