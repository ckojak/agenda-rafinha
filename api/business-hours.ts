// GET /api/business-hours — grade pública de atendimento (0 = Domingo ... 6).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const rows = await sql`
      SELECT weekday, is_open,
             to_char(start_time, 'HH24:MI') AS start_time,
             to_char(end_time, 'HH24:MI') AS end_time
      FROM public.business_hours
      ORDER BY weekday ASC
    `;
    ok(res, { business_hours: rows });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar horários' });
  }
}
