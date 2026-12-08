-- ============================================================================
-- Pagamento e WhatsApp POR PROFISSIONAL — agenda-rafinha
-- NÃO APLICAR sem a confirmação do Carlos (regra dele).
-- 1. WhatsApp no cadastro da profissional.
-- 2. Conexão Mercado Pago vinculada à profissional (uma por profissional).
--    A conexão atual (conta KOJAKSOLUCOES) é backfillada para a Rafinha.
-- Idempotente (IF NOT EXISTS / ON CONFLICT): pode rodar de novo se parar.
-- ============================================================================

-- 1. WhatsApp da profissional (só dígitos, DDD + número; ex.: 21999998888).
--    A validação de formato é feita na aplicação; aqui é só texto, aceita nulo
--    (profissional sem número cadastrado usa o WhatsApp do estúdio).
ALTER TABLE public.professionals
  ADD COLUMN IF NOT EXISTS whatsapp text;

-- 2. Conexão MP por profissional.
ALTER TABLE public.mp_seller_connections
  ADD COLUMN IF NOT EXISTS professional_id uuid REFERENCES public.professionals(id);

-- Backfill: só a conexão MAIS RECENTE (a que o código usa — ORDER BY
-- updated_at DESC LIMIT 1) é a da Rafinha. Linhas antigas (ex.: conta de
-- teste sandbox) ficam com professional_id NULL e não conflitam com a
-- UNIQUE abaixo (NULLs não conflitam entre si no Postgres).
UPDATE public.mp_seller_connections
  SET professional_id = '11111111-1111-1111-1111-111111111111'
  WHERE professional_id IS NULL
    AND id = (SELECT id FROM public.mp_seller_connections ORDER BY updated_at DESC LIMIT 1);

-- Uma conexão por profissional (NULLs não conflitam entre si no Postgres,
-- então profissionais sem conexão continuam podendo existir).
ALTER TABLE public.mp_seller_connections
  ADD CONSTRAINT mp_seller_connections_professional_unique UNIQUE (professional_id);

CREATE INDEX IF NOT EXISTS mp_seller_connections_professional_idx
  ON public.mp_seller_connections (professional_id);
