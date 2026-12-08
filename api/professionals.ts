// GET /api/professionals — profissionais ativas do estúdio.
// Lista pública: só id, nome e cargo (nada sensível).
// ?service_id=<uuid> — devolve só a profissional daquele serviço (útil
// para o passo "Profissional" do fluxo de agendamento).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';

const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const serviceId = String(req.query.service_id || '');
    if (serviceId && !UUID_RE.test(serviceId)) {
      return json(res, 400, { success: false, error: 'Serviço inválido' });
    }
    const rows = serviceId
      ? await sql(
          `SELECT p.id, p.name, p.title
           FROM public.professionals p
           JOIN public.services s ON s.professional_id = p.id
           WHERE p.active = true AND s.id = $1::uuid
           ORDER BY p.sort_order ASC, p.name ASC`,
          [serviceId],
        )
      : await sql`
          SELECT id, name, title
          FROM public.professionals
          WHERE active = true
          ORDER BY sort_order ASC, name ASC
        `;
    ok(res, { professionals: rows ?? [] });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar profissionais' });
  }
}
