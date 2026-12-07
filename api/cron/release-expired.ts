// GET /api/cron/release-expired
// Libera reservas pendentes expiradas (status -> 'expired').
// Uso: agende uma chamada periódica (Vercel Cron ou qualquer agendador HTTP)
// a cada 5 minutos. A limpeza também acontece de forma oportunista dentro
// de get_day_slots() e create_booking(), então este cron é um reforço —
// sem ele, nada fica travado para sempre, mas com ele a liberação é mais
// rápida e previsível.
//
// Proteção: se CRON_SECRET estiver configurado, exige
//   Authorization: Bearer <CRON_SECRET>
// Se não estiver configurado, aceita a chamada (a operação é idempotente e
// só afeta reservas pendentes já expiradas — não há dado sensível em jogo).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { json, methodNotAllowed, ok } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${cronSecret}`) {
        return json(res, 401, { success: false, error: 'Não autorizado' });
      }
    }
    const rows = await sql('SELECT public.release_expired_bookings() AS released');
    const released = Number(rows[0]?.released ?? 0);
    ok(res, { released });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao liberar reservas' });
  }
}
