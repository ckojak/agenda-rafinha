// GET /api/my-bookings?phone=<somente dígitos, 10 ou 11>
// Consulta os agendamentos da cliente pelo WhatsApp dela (sem login).
// Devolve só os dados do próprio agendamento (serviço, dia, hora, status,
// sinal) — nunca e-mail nem dados de outras clientes. O número é a chave:
// quem sabe o número vê os agendamentos daquele número, como quem tem o
// link da reserva. Limitado aos próximos agendamentos + hoje.
//
// POST /api/my-bookings/cancel — { booking_id, phone }
// Cancela o próprio agendamento (sem login: o telefone é a chave). Só até
// 4 horas antes do horário (BOOKING_LIMITS.cancelDeadlineHours); depois
// disso, só falando com o estúdio. O cancelamento NÃO estorna o sinal
// automaticamente — só registra o estado (reembolso, se houver, é manual).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, ok, readBody } from './_lib/http.js';
import { paymentKindAvailable } from './_lib/deposit.js';
import { assertCancellableByClient } from './_lib/limits.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'POST') return handleCancel(req, res);
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET', 'POST']);
  try {
    // Status de um agendamento (ex-/api/booking-status): ?booking_id=<uuid>.
    // Dobrado aqui para caber no limite de 12 funções do plano Hobby da
    // Vercel — é a mesma consulta segura (nada de nome/telefone/e-mail).
    const bookingIdParam = String(req.query.booking_id || '');
    if (bookingIdParam) {
      if (!/^[0-9a-f-]{36}$/i.test(bookingIdParam)) {
        return badRequest(res, 'Agendamento inválido');
      }
      // A taxa (fee_amount_cents) fica na linha do agendamento; o
      // get_booking_status() não a devolve. Sem ela, a tela do Pix
      // restaurada mostrava só o sinal (R$ 12,00) em vez do total
      // (R$ 13,07). Se a coluna não existir, segue sem a taxa.
      let result: any = null;
      try {
        const statusRows = await sql(
          `SELECT public.get_booking_status($1::uuid) AS result,
                  b.fee_amount_cents AS fee_amount_cents
             FROM public.bookings b WHERE b.id = $1::uuid`,
          [bookingIdParam],
        );
        result = statusRows[0]?.result ?? null;
        if (result && statusRows[0]?.fee_amount_cents != null) {
          result.fee_amount_cents = Number(statusRows[0].fee_amount_cents);
        }
      } catch {
        const statusRows = await sql(
          'SELECT public.get_booking_status($1::uuid) AS result',
          [bookingIdParam],
        );
        result = statusRows[0]?.result ?? null;
      }
      if (!result) return json(res, 404, { success: false, error: 'Agendamento não encontrado' });
      return ok(res, result);
    }
    const phone = String(req.query.phone || '').replace(/\D/g, '');
    if (!/^\d{10,11}$/.test(phone)) {
      return badRequest(res, 'Informe um WhatsApp válido com DDD');
    }
    // payment_kind só existe depois do SQL de depósito
    // (db/migrations/2026-12-07-deposit-config.sql); sem ele, os
    // agendamentos são todos "sinal" e o campo fica ausente.
    const withKind = await paymentKindAvailable();
    const rows = withKind
      ? await sql(
          `SELECT b.id AS booking_id,
                  to_char(b.booking_date, 'YYYY-MM-DD') AS booking_date,
                  to_char(b.start_time, 'HH24:MI') AS start_time,
                  to_char(b.end_time, 'HH24:MI') AS end_time,
                  b.status,
                  b.deposit_status,
                  b.deposit_amount_cents,
                  b.payment_kind,
                  b.payment_method,
                  b.customer_name,
                  s.name AS service_name,
                  s.price_cents AS service_price_cents,
                  pr.name AS professional_name,
                  pr.whatsapp AS professional_whatsapp
             FROM public.bookings b
             JOIN public.services s ON s.id = b.service_id
             LEFT JOIN public.professionals pr ON pr.id = b.professional_id
            WHERE b.customer_phone = $1::text
              AND b.booking_date >= CURRENT_DATE - INTERVAL '1 day'
            ORDER BY b.booking_date ASC, b.start_time ASC
            LIMIT 10`,
          [phone],
        )
      : await sql(
          `SELECT b.id AS booking_id,
                  to_char(b.booking_date, 'YYYY-MM-DD') AS booking_date,
                  to_char(b.start_time, 'HH24:MI') AS start_time,
                  to_char(b.end_time, 'HH24:MI') AS end_time,
                  b.status,
                  b.deposit_status,
                  b.deposit_amount_cents,
                  b.payment_method,
                  b.customer_name,
                  s.name AS service_name,
                  s.price_cents AS service_price_cents,
                  pr.name AS professional_name,
                  pr.whatsapp AS professional_whatsapp
             FROM public.bookings b
             JOIN public.services s ON s.id = b.service_id
             LEFT JOIN public.professionals pr ON pr.id = b.professional_id
            WHERE b.customer_phone = $1::text
              AND b.booking_date >= CURRENT_DATE - INTERVAL '1 day'
            ORDER BY b.booking_date ASC, b.start_time ASC
            LIMIT 10`,
          [phone],
        );
    ok(res, { bookings: rows ?? [] });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao consultar agendamentos' });
  }
}

async function handleCancel(req: VercelRequest, res: VercelResponse) {
  try {
    const body = readBody(req);
    const bookingId = String(body.booking_id || '');
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (!/^[0-9a-f-]{36}$/i.test(bookingId)) {
      return badRequest(res, 'Agendamento inválido');
    }
    if (!/^\d{10,11}$/.test(phone)) {
      return badRequest(res, 'Informe um WhatsApp válido com DDD');
    }
    // O agendamento precisa ser desse telefone.
    const owned = await sql(
      `SELECT id FROM public.bookings WHERE id = $1::uuid AND customer_phone = $2::text`,
      [bookingId, phone],
    );
    if (!owned[0]?.id) {
      return badRequest(res, 'Agendamento não encontrado para esse número');
    }
    // Regra de cancelamento: até 4h antes, e só se ainda estiver
    // aguardando ou confirmado.
    await assertCancellableByClient(bookingId);
    const updated = await sql(
      `UPDATE public.bookings
          SET status = 'cancelled', cancelled_at = now(),
              cancel_reason = 'cancelado_pela_cliente', updated_at = now()
        WHERE id = $1::uuid
      RETURNING id`,
      [bookingId],
    );
    if (!updated[0]?.id) {
      return badRequest(res, 'Não foi possível cancelar o agendamento');
    }
    return json(res, 200, { success: true });
  } catch (error: any) {
    return json(res, 400, { success: false, error: error?.message || 'Erro ao cancelar' });
  }
}
