// GET /api/my-bookings?phone=<somente dígitos, 10 ou 11>
// Consulta os agendamentos da cliente pelo WhatsApp dela (sem login).
// Devolve só os dados do próprio agendamento (serviço, dia, hora, status,
// sinal) — nunca e-mail nem dados de outras clientes. O número é a chave:
// quem sabe o número vê os agendamentos daquele número, como quem tem o
// link da reserva. Limitado aos próximos agendamentos + hoje.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, ok } from './_lib/http.js';
import { paymentKindAvailable } from './_lib/deposit.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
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
                  pr.name AS professional_name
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
                  pr.name AS professional_name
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
