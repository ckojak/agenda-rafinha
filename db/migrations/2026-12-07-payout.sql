-- ============================================================================
-- NÃO APLICAR sem a confirmação do Carlos (pedido dele em 07/12/2026).
-- Controle de repasse (Parte 6): marca quais sinais já foram repassados
-- à Rafinha. O dinheiro entra na conta do administrador e o sinal precisa
-- ser repassado a ela.
--
-- payout_status: 'a_repassar' (padrão) ou 'repassado'.
-- payout_date:   data em que o repasse foi marcado.
-- "Estornado" NÃO precisa de coluna: é derivado de deposit_status =
-- 'refunded' (pagamento devolvido ao cliente).
--
-- Como aplicar: rodar este arquivo no Neon (SQL Editor) ou via psql.
-- Depois de aplicar, o botão "Marcar como repassado" do painel passa a
-- funcionar (hoje ele devolve erro explicando que falta o SQL).
-- ============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payout_status text NOT NULL DEFAULT 'a_repassar'
  CHECK (payout_status IN ('a_repassar', 'repassado'));
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS payout_date timestamptz;
