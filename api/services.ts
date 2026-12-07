// GET /api/services — catálogo público de serviços ativos.
// Não expõe nada sensível: só nome, descrição, preço, duração, ordem e a
// profissional do serviço. Serviços cuja profissional está inativa não
// aparecem (não dá para agendar com ela).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const rows = await sql`
      SELECT s.id, s.name, s.description, s.price_cents, s.duration_minutes,
             s.sort_order, s.professional_id, p.name AS professional_name
      FROM public.services s
      JOIN public.professionals p ON p.id = s.professional_id
      WHERE s.is_active = true AND p.active = true
      ORDER BY s.sort_order ASC, s.name ASC
    `;
    ok(res, { services: rows });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar serviços' });
  }
}
