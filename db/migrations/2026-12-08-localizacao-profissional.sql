-- ============================================================================
-- Localização exata do estúdio por profissional — 08/12/2026 — NÃO APLICADO,
-- aguardando confirmação do Carlos (regra dele para mudança de schema).
-- Rode o arquivo inteiro de uma vez no SQL Editor do Neon. As instruções
-- são idempotentes (IF NOT EXISTS): se parar no meio, pode rodar de novo.
--
-- O que faz:
--  1. professionals ganha address (texto do endereço), maps_url (link do
--     Google Maps), latitude e longitude (ponto exato capturado no celular).
--  2. Sem o SQL aplicado, o código (API + admin + site público) continua
--     funcionando exatamente como hoje: o admin mostra os campos de
--     localização com um aviso de que falta aplicar o SQL, e o site público
--     continua usando o endereço fixo de src/config/brand.ts. Depois de
--     aplicado, o endereço salvo no banco passa a ser o exibido no site
--     (entrada e rodapé) e nos lembretes de WhatsApp ({endereco}).
-- ============================================================================

alter table public.professionals
  add column if not exists address text,
  add column if not exists maps_url text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;
