-- ============================================================================
-- NÃO APLICAR sem a confirmação do Carlos (pedido dele em 07/12/2026).
-- Split 1:1 do Mercado Pago: guarda os tokens OAuth da conta da vendedora
-- (Rafinha) para criar os pagamentos direto na conta dela.
--
-- SEGURANÇA: a tabela guarda segredos (access_token, refresh_token).
-- NENHUMA rota do frontend a lê: só as funções do servidor
-- (/api/mp/* e /api/_lib/mp-seller.ts) acessam. O painel só recebe status
-- (conectado/não, apelido e validade) pela rota /api/admin/payments.
--
-- Uma única vendedora (1:1): seller_id é UNIQUE — reconectar só atualiza
-- a linha existente.
--
-- Como aplicar: rodar este arquivo no Neon (SQL Editor) ou via psql.
-- Também é preciso aplicar db/migrations/2026-12-07-policy-fee.sql
-- (coluna fee_amount_cents), usada para gravar a taxa do pagamento.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mp_seller_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id text NOT NULL UNIQUE,
  seller_nickname text,
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
