// GET /api/services — catálogo público de serviços ativos.
// Não expõe nada sensível: só nome, descrição, preço, duração e ordem.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const rows = await sql`
      SELECT id, name, description, price_cents, duration_minutes, sort_order
      FROM public.services
      WHERE is_active = true
      ORDER BY sort_order ASC, name ASC
    `;
    ok(res, { services: rows });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar serviços' });
  }
}
