-- ============================================================================
-- Lash Rhafinha Morais — dados iniciais (SEED)
-- Rode depois do schema: psql "$DATABASE_URL" -f db/seed.sql
-- PREÇOS REAIS da tabela dela (imagem enviada por Carlos em 07/12/2026).
-- Durações são estimativas — confirmar com ela, edite no painel admin.
-- ============================================================================

-- Profissional inicial: a Rafinha. O id é fixo e é o mesmo usado na
-- migração db/migrations/2026-12-07-professionals.sql — os serviços abaixo
-- pertencem a ela. Novas profissionais são cadastradas no painel admin.
insert into public.professionals (id, name, title, active, sort_order)
values ('11111111-1111-1111-1111-111111111111', 'Rafinha Moraes', 'Lash designer', true, 1)
on conflict (id) do nothing;

-- Serviços (preços reais da tabela dela)
insert into public.services (name, description, price_cents, duration_minutes, is_active, sort_order, professional_id)
values
  ('Volume Brasileiro', 'Extensão de cílios com efeito volumoso e natural.', 14000, 120, true, 1, '11111111-1111-1111-1111-111111111111'),
  ('Manutenção — Volume Brasileiro', 'Manutenção da extensão volume brasileiro.', 10000, 90, true, 2, '11111111-1111-1111-1111-111111111111'),
  ('Volume Egípcio', 'Volume intenso e marcante para um olhar poderoso.', 16000, 150, true, 3, '11111111-1111-1111-1111-111111111111'),
  ('Manutenção — Volume Egípcio', 'Manutenção da extensão volume egípcio.', 11500, 90, true, 4, '11111111-1111-1111-1111-111111111111'),
  ('Mega Volume (Mega Egípcio)', 'Mega volume, sem manutenção.', 22000, 180, true, 5, '11111111-1111-1111-1111-111111111111'),
  ('Design com Henna', 'Design de sobrancelha com henna para realçar o olhar.', 4000, 45, true, 6, '11111111-1111-1111-1111-111111111111')
on conflict do nothing;

-- Horários de atendimento (placeholders — editar no painel admin)
-- weekday: 0 = Domingo ... 6 = Sábado
insert into public.business_hours (weekday, is_open, start_time, end_time)
values
  (0, false, '09:00', '18:00'), -- Domingo: fechado
  (1, true,  '09:00', '18:00'), -- Segunda
  (2, true,  '09:00', '18:00'), -- Terça
  (3, true,  '09:00', '18:00'), -- Quarta
  (4, true,  '09:00', '18:00'), -- Quinta
  (5, true,  '09:00', '18:00'), -- Sexta
  (6, true,  '09:00', '18:00')  -- Sábado
on conflict (weekday) do nothing;
