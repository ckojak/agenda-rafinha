-- ============================================================================
-- NÃO APLICAR sem a confirmação do Carlos (pedido dele em 07/12/2026).
-- Melhorias no painel (faturamento e lembretes):
--  1. Status 'completed' ("Concluído") nos agendamentos — sem ele, a aba
--     Agenda não consegue marcar um atendimento como concluído e o
--     faturamento (soma dos serviços concluídos) fica zerado.
--  2. Tabela booking_reminders: registra quais lembretes de WhatsApp já
--     foram enviados (por agendamento e por tipo), para não repetir.
--     Tipos: 'confirmacao' (pagamento recém-aprovado), 'amanha' (dia
--     seguinte) e 'hoje' (3h antes do horário).
--
-- Como aplicar: rodar este arquivo no Neon (SQL Editor) ou via psql.
-- Até aplicar, o botão "Concluído" devolve erro explicando que falta o
-- SQL e o "Enviado" dos lembretes não grava (o link do WhatsApp abre
-- do mesmo jeito).
-- ============================================================================

-- 1. Novo status de agendamento: 'completed'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass
      AND conname = 'bookings_status_check'
  ) THEN
    ALTER TABLE public.bookings DROP CONSTRAINT bookings_status_check;
  END IF;
END $$;
ALTER TABLE public.bookings ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired', 'no_show', 'completed'));

-- 2. Lembretes enviados (1 por agendamento e por tipo)
CREATE TABLE IF NOT EXISTS public.booking_reminders (
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('confirmacao', 'amanha', 'hoje')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, kind)
);
