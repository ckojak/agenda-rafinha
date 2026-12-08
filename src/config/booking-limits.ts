// Limites de agendamento (espelho das Configurações da Agenda Ágil).
// O SERVIDOR é a autoridade (api/_lib/limits.ts) — estes valores são só
// para exibição/cálculo no frontend e precisam ser iguais aos de lá.
// Aplicados no servidor na criação da reserva e refletidos nos horários
// exibidos (api/slots.ts). A política do site (src/config/policy.ts)
// descreve as mesmas regras para a cliente.
export const BOOKING_LIMITS = {
  // Antecedência mínima para agendar: 2 horas.
  minAdvanceMinutes: 120,
  // Máximo de agendamentos futuros por cliente (mesmo WhatsApp).
  maxFutureBookings: 3,
  // Cancelamento pela cliente (sem falar com o estúdio): até 4h antes.
  cancelDeadlineHours: 4,
} as const;
