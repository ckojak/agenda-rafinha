// GET /api/booking-status?booking_id=<uuid>
// Status seguro de um agendamento (o que a cliente vê na tela de pagamento
// e na página de retorno). Não devolve nome, telefone ou e-mail.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, ok } from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const bookingId = String(req.query.booking_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(bookingId)) {
      return badRequest(res, 'Agendamento inválido');
    }
    const rows = await sql(
      'SELECT public.get_booking_status($1::uuid) AS result',
      [bookingId],
    );
    const result = rows[0]?.result ?? null;
    if (!result) return json(res, 404, { success: false, error: 'Agendamento não encontrado' });
    ok(res, result);
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao verificar agendamento' });
  }
}
