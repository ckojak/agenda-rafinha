// GET /api/slots?date=YYYY-MM-DD&duration=120&professional_id=<uuid>
// Horários do dia (livres/ocupados), SEM nomes de quem agendou.
// Usa a função get_day_slots do banco (que já libera reservas expiradas).
// professional_id é opcional: quando informado, os horários são os daquela
// profissional (só os agendamentos dela bloqueiam); sem ele, vale o
// comportamento antigo (qualquer agendamento bloqueia).
// Antecedência mínima de 2h: no dia de hoje, horários a menos de 2h do
// agora (fuso America/Sao_Paulo) voltam como ocupados.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, ok } from './_lib/http.js';
import { BOOKING_LIMITS } from './_lib/limits.js';

const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const date = String(req.query.date || '');
    const duration = Number(req.query.duration || 0);
    const professionalId = String(req.query.professional_id || '') || null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return badRequest(res, 'Informe a data (AAAA-MM-DD)');
    }
    if (!Number.isInteger(duration) || duration <= 0) {
      return badRequest(res, 'Informe a duração do serviço em minutos');
    }
    if (professionalId && !UUID_RE.test(professionalId)) {
      return badRequest(res, 'Profissional inválida');
    }
    const rows = await sql(
      'SELECT public.get_day_slots($1::date, $2::int, $3::uuid) AS result',
      [date, duration, professionalId],
    );
    const result = rows[0]?.result ?? { date, open: false, slots: [] };

    // Antecedência mínima: hoje, esconde os horários a menos de 2h.
    if (result.open && Array.isArray(result.slots) && result.slots.length > 0) {
      const nowRows = await sql`
        SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS today,
               (now() AT TIME ZONE 'America/Sao_Paulo')::time AS now_time
      `;
      const today = String(nowRows[0]?.today ?? '').slice(0, 10);
      if (today === date) {
        const [nh, nm] = String(nowRows[0]?.now_time ?? '00:00').slice(0, 5).split(':').map(Number);
        const cutoff = nh * 60 + nm + BOOKING_LIMITS.minAdvanceMinutes;
        for (const slot of result.slots) {
          const [sh, sm] = String(slot.start_time).slice(0, 5).split(':').map(Number);
          if (sh * 60 + sm < cutoff) slot.status = 'busy';
        }
      }
    }

    ok(res, result);
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar horários do dia' });
  }
}
