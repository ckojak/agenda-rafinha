-- ============================================================================
-- NÃO APLICAR sem a confirmação do Carlos (pedido dele em 07/12/2026).
-- Novas colunas em public.bookings para a 2ª etapa do site da Rafinha:
--   fee_amount_cents   — taxa de serviço cobrada junto com o sinal (centavos)
--   policy_accepted_at — data/hora em que a cliente aceitou a política
--   policy_version     — versão da política aceita (ex.: 2026-12-07-v1)
--   reminders_consent  — a cliente aceitou receber lembretes por WhatsApp
--
-- Como aplicar: rodar este arquivo no Neon (SQL Editor) ou via psql.
-- Depois de aplicar, ainda falta ligar a gravação destes campos nas APIs
-- de criação de agendamento (create-booking-pix / create-booking-card-checkout),
-- o SELECT da consulta (/api/my-bookings) e do status (get_booking_status),
-- para a taxa aparecer no comprovante/consulta e no Financeiro do painel.
-- O webhook já espera o total (sinal + taxa) quando a coluna existir.
-- ============================================================================

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS fee_amount_cents integer NOT NULL DEFAULT 0;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS policy_accepted_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS policy_version text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS reminders_consent boolean NOT NULL DEFAULT false;
