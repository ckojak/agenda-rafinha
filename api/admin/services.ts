// /api/admin/services — CRUD de serviços (exige login).
// GET  -> todos os serviços (ativos e inativos), ordenados
// POST { name, description?, price_cents, duration_minutes, is_active?, sort_order? }
// PUT  { id, name?, description?, price_cents?, duration_minutes?, is_active?, sort_order? }
// price_cents: preço cheio em centavos (ex.: R$ 100,00 = 10000).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { badRequest, json, methodNotAllowed, readBody } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT id, name, description, price_cents, duration_minutes, is_active, sort_order
        FROM public.services
        ORDER BY sort_order ASC, name ASC
      `;
      return json(res, 200, { success: true, services: rows });
    }

    const body = readBody(req);

    if (req.method === 'POST') {
      const { name, description, price_cents, duration_minutes, is_active, sort_order } = body;
      if (!String(name || '').trim()) return badRequest(res, 'Informe o nome do serviço');
      if (!Number.isInteger(price_cents) || price_cents <= 0) {
        return badRequest(res, 'Preço inválido (em centavos)');
      }
      if (!Number.isInteger(duration_minutes) || duration_minutes <= 0) {
        return badRequest(res, 'Duração inválida (em minutos)');
      }
      const rows = await sql(
        `INSERT INTO public.services (name, description, price_cents, duration_minutes, is_active, sort_order)
         VALUES ($1, $2, $3::int, $4::int, $5, $6::int)
         RETURNING id`,
        [
          String(name).trim(),
          description ? String(description).trim() : null,
          price_cents,
          duration_minutes,
          is_active !== false,
          Number.isInteger(sort_order) ? sort_order : 99,
        ],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      const sets: string[] = [];
      const params: any[] = [id];
      const addSet = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (body.name !== undefined) addSet('name', String(body.name).trim());
      if (body.description !== undefined) {
        addSet('description', body.description ? String(body.description).trim() : null);
      }
      if (body.price_cents !== undefined) {
        if (!Number.isInteger(body.price_cents) || body.price_cents <= 0) {
          return badRequest(res, 'Preço inválido (em centavos)');
        }
        addSet('price_cents', body.price_cents);
      }
      if (body.duration_minutes !== undefined) {
        if (!Number.isInteger(body.duration_minutes) || body.duration_minutes <= 0) {
          return badRequest(res, 'Duração inválida (em minutos)');
        }
        addSet('duration_minutes', body.duration_minutes);
      }
      if (body.is_active !== undefined) addSet('is_active', !!body.is_active);
      if (body.sort_order !== undefined) addSet('sort_order', body.sort_order);
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      await sql(
        `UPDATE public.services SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nos serviços' });
  }
}
