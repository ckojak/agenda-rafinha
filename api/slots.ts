// GET /api/slots?date=YYYY-MM-DD&duration=120
// Horários do dia (livres/ocupados), SEM nomes de quem agendou.
// Usa a função get_day_slots do banco (que já libera reservas expiradas).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, ok } from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const date = String(req.query.date || '');
    const duration = Number(req.query.duration || 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return badRequest(res, 'Informe a data (AAAA-MM-DD)');
    }
    if (!Number.isInteger(duration) || duration <= 0) {
      return badRequest(res, 'Informe a duração do serviço em minutos');
    }
    const rows = await sql(
      'SELECT public.get_day_slots($1::date, $2::int) AS result',
      [date, duration],
    );
    const result = rows[0]?.result ?? { date, open: false, slots: [] };
    ok(res, result);
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar horários do dia' });
  }
}
