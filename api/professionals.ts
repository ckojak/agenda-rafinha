// GET /api/professionals — profissionais ativas do estúdio.
// Lista pública: só id, nome e cargo (nada sensível).
// ?service_id=<uuid> — devolve só a profissional daquele serviço (útil
// para o passo "Profissional" do fluxo de agendamento).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, ok } from './_lib/http.js';
import { columnExists } from './_lib/features.js';
import { getConnectedProfessionalIds } from './_lib/mp-seller.js';

const UUID_RE = /^[0-9a-f-]{36}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const serviceId = String(req.query.service_id || '');
    if (serviceId && !UUID_RE.test(serviceId)) {
      return json(res, 400, { success: false, error: 'Serviço inválido' });
    }
    // Localização do estúdio — só existe depois do SQL de
    // db/migrations/2026-12-08-localizacao-profissional.sql. Sem ele, o
    // site público continua usando o endereço fixo de src/config/brand.ts.
    const hasLocation = await columnExists('professionals', 'address');
    const locationCols = hasLocation ? ', p.address, p.maps_url' : '';
    const rows = serviceId
      ? await sql(
          `SELECT p.id, p.name, p.title${locationCols}
           FROM public.professionals p
           JOIN public.services s ON s.professional_id = p.id
           WHERE p.active = true AND s.id = $1::uuid
           ORDER BY p.sort_order ASC, p.name ASC`,
          [serviceId],
        )
      : await sql(
          `SELECT p.id, p.name, p.title${locationCols}
           FROM public.professionals p
           WHERE p.active = true
           ORDER BY p.sort_order ASC, p.name ASC`,
        );
    // Flag de conexão MP — o frontend usa para exibir a taxa do modo que o
    // servidor vai aplicar (split = metade; fallback = cheia).
    const connected = await getConnectedProfessionalIds();
    const professionals = (rows ?? []).map((p: any) => ({
      ...p,
      mp_connected: connected.has(String(p.id)),
    }));
    ok(res, { professionals });
  } catch (error: any) {
    json(res, 500, { success: false, error: error?.message || 'Erro ao carregar profissionais' });
  }
}
