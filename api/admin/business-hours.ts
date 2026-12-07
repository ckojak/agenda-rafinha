// /api/admin/business-hours — grade de atendimento (exige login).
// GET -> os 7 dias (0 = Domingo ... 6 = Sábado)
// PUT { hours: [{ weekday, is_open, start_time, end_time }] } — salva a grade
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { badRequest, json, methodNotAllowed, readBody } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT weekday, is_open,
               to_char(start_time, 'HH24:MI') AS start_time,
               to_char(end_time, 'HH24:MI') AS end_time
        FROM public.business_hours
        ORDER BY weekday ASC
      `;
      return json(res, 200, { success: true, business_hours: rows });
    }

    if (req.method === 'PUT') {
      const { hours } = readBody(req);
      if (!Array.isArray(hours) || hours.length === 0) {
        return badRequest(res, 'Envie a grade de horários');
      }
      for (const h of hours) {
        const weekday = Number(h.weekday);
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
          return badRequest(res, 'Dia da semana inválido');
        }
        if (!/^\d{2}:\d{2}$/.test(String(h.start_time || '')) ||
            !/^\d{2}:\d{2}$/.test(String(h.end_time || ''))) {
          return badRequest(res, 'Horário inválido (use HH:MM)');
        }
        if (h.start_time >= h.end_time) {
          return badRequest(res, 'O fechamento precisa ser depois da abertura');
        }
        await sql(
          `INSERT INTO public.business_hours (weekday, is_open, start_time, end_time)
           VALUES ($1::int, $2, $3::time, $4::time)
           ON CONFLICT (weekday) DO UPDATE
             SET is_open = EXCLUDED.is_open,
                 start_time = EXCLUDED.start_time,
                 end_time = EXCLUDED.end_time`,
          [weekday, h.is_open !== false, h.start_time, h.end_time],
        );
      }
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nos horários' });
  }
}
