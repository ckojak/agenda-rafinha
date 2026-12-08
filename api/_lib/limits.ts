// Limites de agendamento — aplicados no servidor na criação da reserva
// (create-booking-pix / create-booking-card-checkout). Os valores são os
// mesmos de src/config/booking-limits.ts (espelho para o frontend); o
// servidor é a autoridade. O tsconfig da API só inclui api/, por isso os
// valores vivem aqui e não são importados de src/.
import { sql } from './db.js';
import { tableExists } from './features.js';

export const BOOKING_LIMITS = {
  // Antecedência mínima para agendar: 2 horas.
  minAdvanceMinutes: 120,
  // Máximo de agendamentos futuros por cliente (mesmo WhatsApp).
  maxFutureBookings: 3,
  // Cancelamento pela cliente (sem falar com o estúdio): até 4h antes.
  cancelDeadlineHours: 4,
} as const;

/** Lança Error com a mensagem para a cliente quando um limite é violado. */
export async function enforceBookingLimits(
  bookingDate: string,
  startTime: string,
  customerPhone: string,
): Promise<void> {
  // 0. Cliente bloqueada para agendamento online (só vale no fluxo público;
  // a admin ainda pode agendar para ela). Sem o SQL, a tabela não existe
  // e o bloqueio é ignorado.
  if (await tableExists('blocked_clients')) {
    const blocked = await sql(
      `SELECT 1 FROM public.blocked_clients WHERE customer_phone = $1::text LIMIT 1`,
      [customerPhone],
    );
    if (blocked[0]) {
      throw new Error(
        'Este WhatsApp está bloqueado para agendamentos online — fale com o estúdio pelo WhatsApp',
      );
    }
  }

  // 1. Antecedência mínima de 2h (fuso America/Sao_Paulo, no servidor).
  const advance = await sql(
    `SELECT ((($1::date + $2::time) AT TIME ZONE 'America/Sao_Paulo')
             > now() + ($3 || ' minutes')::interval) AS ok`,
    [bookingDate, startTime, String(BOOKING_LIMITS.minAdvanceMinutes)],
  );
  if (!advance[0]?.ok) {
    throw new Error('Agende com pelo menos 2 horas de antecedência');
  }

  // 2. Máximo de 3 agendamentos futuros por cliente (mesmo WhatsApp).
  // Conta confirmados + pendentes ainda dentro do prazo (pendente expirado
  // não conta: o horário já foi liberado).
  const counted = await sql(
    `SELECT COUNT(*)::int AS n
       FROM public.bookings
      WHERE customer_phone = $1::text
        AND booking_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
        AND (status = 'confirmed'
             OR (status = 'pending' AND expires_at > now()))`,
    [customerPhone],
  );
  if (Number(counted[0]?.n ?? 0) >= BOOKING_LIMITS.maxFutureBookings) {
    throw new Error(
      'Você já tem 3 agendamentos futuros — cancele ou conclua um deles antes de agendar outro',
    );
  }
}

/** Verifica se um agendamento pode ser cancelado pela própria cliente. */
export async function assertCancellableByClient(bookingId: string): Promise<void> {
  const rows = await sql(
    `SELECT id, status,
            ((booking_date + start_time) AT TIME ZONE 'America/Sao_Paulo') AS starts_at
       FROM public.bookings
      WHERE id = $1::uuid`,
    [bookingId],
  );
  const booking = rows[0];
  if (!booking) throw new Error('Agendamento não encontrado');
  if (booking.status !== 'pending' && booking.status !== 'confirmed') {
    throw new Error('Este agendamento não pode mais ser cancelado');
  }
  const startsAt = new Date(String(booking.starts_at)).getTime();
  const deadline = Date.now() + BOOKING_LIMITS.cancelDeadlineHours * 3600 * 1000;
  if (startsAt <= deadline) {
    throw new Error(
      'Cancelamento pelo site só até 4 horas antes do horário — fale com o estúdio no WhatsApp',
    );
  }
}
