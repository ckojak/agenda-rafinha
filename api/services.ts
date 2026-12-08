// GET /api/services — catálogo público de serviços ativos.
// Não expõe nada sensível: só nome, descrição, preço, duração, ordem e a
// profissional do serviço. Serviços cuja profissional está inativa não
// aparecem (não dá para agendar com ela).
// Inclui a configuração do sinal (deposit_type, deposit_percent,
// deposit_fixed_cents, allow_full_payment) quando as colunas existem
// (SQL de db/migrations/2026-12-07-deposit-config.sql aplicado); sem elas,
// os campos vêm ausentes e o frontend usa o padrão (sinal de 50%).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';
import { depositConfigAvailable } from './_lib/deposit.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const withDeposit = await depositConfigAvailable();
    const rows = withDeposit
      ? await sql`
          SELECT s.id, s.name, s.description, s.price_cents, s.duration_minutes,
                 s.sort_order, s.professional_id, p.name AS professional_name,
                 s.deposit_type, s.deposit_percent, s.deposit_fixed_cents,
                 s.allow_full_payment
          FROM public.services s
          JOIN public.professionals p ON p.id = s.professional_id
          WHERE s.is_active = true AND p.active = true
          ORDER BY s.sort_order ASC, s.name ASC
        `
      : await sql`
          SELECT s.id, s.name, s.description, s.price_cents, s.duration_minutes,
                 s.sort_order, s.professional_id, p.name AS professional_name
          FROM public.services s
          JOIN public.professionals p ON p.id = s.professional_id
          WHERE s.is_active = true AND p.active = true
          ORDER BY s.sort_order ASC, s.name ASC
        `;
    // Grade pública de atendimento (ex-/api/business-hours): ?with_hours=1.
    // Dobrado aqui para caber no limite de 12 funções do plano Hobby da
    // Vercel — a grade é pequena (7 linhas) e só vem quando pedida.
    if (req.query.with_hours !== '1') return ok(res, { services: rows });
    const hours = await sql`
      SELECT weekday, is_open,
             to_char(start_time, 'HH24:MI') AS start_time,
             to_char(end_time, 'HH24:MI') AS end_time
      FROM public.business_hours
      ORDER BY weekday ASC
    `;
    return ok(res, { services: rows, business_hours: hours });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar serviços' });
  }
}
