// GET /api/services — catálogo público de serviços ativos.
// Não expõe nada sensível: só nome, descrição, preço, duração, ordem e a
// profissional do serviço. Serviços cuja profissional está inativa não
// aparecem (não dá para agendar com ela).
// Inclui a configuração do sinal (deposit_type, deposit_percent,
// deposit_fixed_cents, allow_full_payment) quando as colunas existem
// (SQL de db/migrations/2026-12-07-deposit-config.sql aplicado); sem elas,
// os campos vêm ausentes e o frontend usa o padrão (sinal de 50%).
// Inclui também a foto do serviço (photo_url) quando a coluna existe (SQL
// de db/migrations/2026-12-08-foto-servico.sql); sem ela, o cartão usa o
// monograma de iniciais.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';
import { depositConfigAvailable } from './_lib/deposit.js';
import { columnExists } from './_lib/features.js';
import { getConnectedProfessionalIds } from './_lib/mp-seller.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const withDeposit = await depositConfigAvailable();
    // Foto do serviço — só existe depois do SQL de
    // db/migrations/2026-12-08-foto-servico.sql. Sem ele, a foto nem vem
    // no JSON e o cartão continua com o monograma de iniciais.
    const withPhoto = await columnExists('services', 'photo_url');
    const photoCols = withPhoto ? ', s.photo_url' : '';
    const depositCols = withDeposit
      ? ', s.deposit_type, s.deposit_percent, s.deposit_fixed_cents, s.allow_full_payment'
      : '';
    // Colunas dinâmicas montadas como string (não como template do driver:
    // interpolação no template viraria parâmetro, não SQL).
    const rows = await sql(
      `SELECT s.id, s.name, s.description, s.price_cents, s.duration_minutes,
              s.sort_order, s.professional_id, p.name AS professional_name${depositCols}${photoCols}
       FROM public.services s
       JOIN public.professionals p ON p.id = s.professional_id
       WHERE s.is_active = true AND p.active = true
       ORDER BY s.sort_order ASC, s.name ASC`,
    );
    // Flag de conexão MP por profissional — o frontend usa para exibir a
    // taxa do modo que o servidor vai aplicar (split = metade; fallback =
    // cheia). Sem a tabela, ninguém tem conexão (fallback, igual ao servidor).
    const connected = await getConnectedProfessionalIds();
    const services = (rows ?? []).map((s: any) => ({
      ...s,
      mp_connected: connected.has(String(s.professional_id)),
    }));
    // Grade pública de atendimento (ex-/api/business-hours): ?with_hours=1.
    // Dobrado aqui para caber no limite de 12 funções do plano Hobby da
    // Vercel — a grade é pequena (7 linhas) e só vem quando pedida.
    if (req.query.with_hours !== '1') return ok(res, { services });
    const hours = await sql`
      SELECT weekday, is_open,
             to_char(start_time, 'HH24:MI') AS start_time,
             to_char(end_time, 'HH24:MI') AS end_time
      FROM public.business_hours
      ORDER BY weekday ASC
    `;
    return ok(res, { services, business_hours: hours });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar serviços' });
  }
}
