// /api/admin/[resource] — roteador único do painel admin.
// Motivo: o plano Hobby da Vercel aceita no máximo 12 Serverless Functions
// por deploy. Os endpoints admin (login, logout, session, bookings,
// services, business-hours, payments, professionals, reminders, packages,
// stock, anamnese, recurrences, finance, clients) viraram 1 só função;
// as rotas continuam as mesmas para o frontend (ex.: POST /api/admin/login).
// Recursos: login | logout | session | bookings | services | business-hours
//           | payments | professionals | reminders | packages | stock
//           | anamnese | recurrences | finance | clients
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { calcAmountNowCents, depositConfigAvailable, depositConfigOf, paymentKindAvailable } from '../_lib/deposit.js';
import { columnExists, needsMigrationMessage, tableExists } from '../_lib/features.js';
import {
  createSessionCookie,
  clearSessionCookie,
  isAuthenticated,
  requireAdmin,
  verifyAdminPassword,
} from '../_lib/auth.js';
import { badRequest, json, methodNotAllowed, readBody } from '../_lib/http.js';
import { getAllSellerConnections } from '../_lib/mp-seller.js';

// ---------------------------------------------------------------------------
// POST /api/admin/login — { password }
// Confere a senha com o hash bcrypt (ADMIN_PASSWORD_HASH) e cria o cookie
// de sessão assinado (7 dias). Sem e-mail, sem serviço externo.
// ---------------------------------------------------------------------------
async function handleLogin(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const { password } = readBody(req);
    const valid = await verifyAdminPassword(String(password || ''));
    if (!valid) {
      return json(res, 401, { success: false, error: 'Senha incorreta' });
    }
    res.setHeader('Set-Cookie', createSessionCookie());
    return json(res, 200, { success: true, authenticated: true });
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro no login' });
  }
}

// ---------------------------------------------------------------------------
// POST /api/admin/logout — limpa o cookie de sessão.
// ---------------------------------------------------------------------------
async function handleLogout(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  res.setHeader('Set-Cookie', clearSessionCookie());
  return json(res, 200, { success: true, authenticated: false });
}

// ---------------------------------------------------------------------------
// GET /api/admin/session — diz se há sessão válida (o frontend usa para
// decidir entre mostrar o login ou o painel).
// ---------------------------------------------------------------------------
async function handleSession(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  return json(res, 200, { success: true, authenticated: isAuthenticated(req) });
}

// ---------------------------------------------------------------------------
// /api/admin/bookings — agenda da administradora (exige login).
// GET  ?date=YYYY-MM-DD        -> agendamentos do dia (com nome e contato)
// GET  ?month=YYYY-MM          -> agendamentos do mês (resumo financeiro)
// GET  ?from=AAAA-MM-DD&to=AAAA-MM-DD -> agendamentos do período (faturamento)
// PATCH { id, status?, deposit_status?, admin_notes?, cancel_reason?,
//         payout_status?, payout_date? }
//   status permitidos: confirmed | cancelled | no_show | completed
//   ('completed' existe no check do banco desde
//   db/migrations/2026-12-07-finance-reminders.sql e na main; sem ele o
//   botão "Concluído" do admin caía em "Status inválido para alteração manual")
//   (o status 'pending' só muda via pagamento/webhook ou expiração)
//   payout_status: 'a_repassar' | 'repassado' — controle de repasse do sinal
//   para a Rafinha (Parte 6). payout_date é preenchida com now() quando o
//   repasse é marcado e limpa quando volta para 'a_repassar'.
//   Exige as colunas de db/migrations/2026-12-07-payout.sql.
// ---------------------------------------------------------------------------
function serializeBookings(rows: any[]) {
  return rows.map((b) => ({
    ...b,
    // O frontend tipa a linha como BookingRow, que carrega o id em
    // `booking_id` (mesmo alias de public.get_booking_status). A tabela
    // bookings tem a PK como `id`; sem este alias, b.booking_id era
    // undefined e o PATCH perdia o id -> "Agendamento inválido" em TODAS
    // as ações do admin (Cancelar, Concluído, Não compareceu, repasse).
    booking_id: b.id,
    // booking_date pode vir como timestamp (2026-12-09T00:00:00.000Z) e o
    // frontend formata com split('-') — sem normalizar, vira
    // "09T00:00:00.000Z/12/2026" no Financeiro.
    booking_date: String(b.booking_date).slice(0, 10),
    start_time: String(b.start_time).slice(0, 5),
    end_time: String(b.end_time).slice(0, 5),
    service_name: b.service_name ?? 'Serviço',
    professional_name: b.professional_name ?? null,
    professional_id: b.professional_id ?? null,
  }));
}

async function handleBookings(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const date = String(req.query.date || '');
      const month = String(req.query.month || '');
      const from = String(req.query.from || '');
      const to = String(req.query.to || '');
      // Filtro opcional por profissional (aba Agenda / Financeiro).
      const professionalId = /^[0-9a-f-]{36}$/i.test(String(req.query.professional_id || ''))
        ? String(req.query.professional_id)
        : null;
      const profSql = (n: number) => (professionalId ? ` AND b.professional_id = $${n}::uuid` : '');
      let rows: any[];
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        rows = await sql(
          `SELECT b.*, s.name AS service_name, s.price_cents AS service_price_cents, pr.name AS professional_name
           FROM public.bookings b
           JOIN public.services s ON s.id = b.service_id
           LEFT JOIN public.professionals pr ON pr.id = b.professional_id
           WHERE b.booking_date = $1::date${profSql(2)}
           ORDER BY b.start_time ASC`,
          professionalId ? [date, professionalId] : [date],
        );
      } else if (/^\d{4}-\d{2}$/.test(month)) {
        rows = await sql(
          `SELECT b.*, s.name AS service_name, s.price_cents AS service_price_cents, pr.name AS professional_name
           FROM public.bookings b
           JOIN public.services s ON s.id = b.service_id
           LEFT JOIN public.professionals pr ON pr.id = b.professional_id
           WHERE to_char(b.booking_date, 'YYYY-MM') = $1${profSql(2)}
           ORDER BY b.booking_date ASC, b.start_time ASC`,
          professionalId ? [month, professionalId] : [month],
        );
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
        rows = await sql(
          `SELECT b.*, s.name AS service_name, s.price_cents AS service_price_cents, pr.name AS professional_name
           FROM public.bookings b
           JOIN public.services s ON s.id = b.service_id
           LEFT JOIN public.professionals pr ON pr.id = b.professional_id
           WHERE b.booking_date >= $1::date AND b.booking_date <= $2::date${profSql(3)}
           ORDER BY b.booking_date ASC, b.start_time ASC`,
          professionalId ? [from, to, professionalId] : [from, to],
        );
      } else {
        return badRequest(res, 'Informe ?date=AAAA-MM-DD, ?month=AAAA-MM ou ?from=AAAA-MM-DD&to=AAAA-MM-DD');
      }
      return json(res, 200, { success: true, bookings: serializeBookings(rows) });
    }

    if (req.method === 'PATCH') {
      const body = readBody(req);
      const { id, status, deposit_status, admin_notes, cancel_reason, payout_status, payout_date } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Agendamento inválido');
      }
      const allowedStatus = ['confirmed', 'cancelled', 'no_show', 'completed'];
      if (status !== undefined && !allowedStatus.includes(status)) {
        return badRequest(res, 'Status inválido para alteração manual');
      }
      const allowedDeposit = ['pending', 'paid', 'refunded'];
      if (deposit_status !== undefined && !allowedDeposit.includes(deposit_status)) {
        return badRequest(res, 'Status de pagamento inválido');
      }
      const allowedPayout = ['a_repassar', 'repassado'];
      if (payout_status !== undefined && !allowedPayout.includes(payout_status)) {
        return badRequest(res, 'Status de repasse inválido');
      }
      const sets: string[] = [];
      const params: any[] = [id];
      const addSet = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (status !== undefined) {
        addSet('status', status);
        if (status === 'cancelled') {
          sets.push('cancelled_at = now()');
        }
        if (cancel_reason !== undefined) addSet('cancel_reason', cancel_reason);
      }
      if (deposit_status !== undefined) addSet('deposit_status', deposit_status);
      if (admin_notes !== undefined) addSet('admin_notes', admin_notes);
      if (payout_status !== undefined) {
        addSet('payout_status', payout_status);
        if (payout_status === 'repassado') {
          addSet('payout_date', payout_date || new Date().toISOString());
        } else {
          sets.push('payout_date = NULL');
        }
      }
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      // RETURNING: sem ele, um UUID válido mas inexistente devolvia
      // { success: true } sem alterar nada (falso sucesso).
      const updated = await sql(
        `UPDATE public.bookings SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid RETURNING id`,
        params,
      );
      if (!updated[0]?.id) {
        return json(res, 404, { success: false, error: 'Agendamento não encontrado' });
      }
      // Baixa automática de pacote/estoque quando o atendimento é concluído
      // (best-effort: nunca falha a ação do admin).
      if (status === 'completed') {
        await autoDeductOnCompleted(String(id)).catch(() => {});
        await recordCommission(String(id)).catch(() => {});
      }
      return json(res, 200, { success: true });
    }

    // POST — agendamento criado pela admin (drawer "+ Novo agendamento").
    // O sinal é recebido direto pela profissional (Pix/cartão na hora), então
    // o agendamento já nasce confirmado e pago; nada passa pelo site nem pelo
    // Mercado Pago, e não há nada a repassar (payout_status 'repassado').
    // Validações espelham o create_booking do site (serviço/profissional
    // ativos, estúdio aberto, sem conflito de horário), sem a regra de 2h de
    // antecedência — a admin agenda para a cliente como no Agenda Ágil.
    if (req.method === 'POST') {
      const body = readBody(req);
      const serviceId = String(body.service_id || '');
      const professionalId = String(body.professional_id || '');
      const date = String(body.booking_date || '');
      const start = String(body.start_time || '');
      const name = String(body.customer_name || '').trim();
      let phone = String(body.customer_phone || '').replace(/\D/g, '');
      const cpf = String(body.customer_cpf || '').replace(/\D/g, '');
      const email = String(body.customer_email || '').trim();
      const paymentMethod = body.payment_method === 'card' ? 'card' : 'pix';
      const notes = String(body.admin_notes || '').trim();
      if (!/^[0-9a-f-]{36}$/i.test(serviceId)) return badRequest(res, 'Serviço inválido');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return badRequest(res, 'Data inválida');
      if (!/^\d{2}:\d{2}$/.test(start)) return badRequest(res, 'Horário inválido');
      if (name.length < 2) return badRequest(res, 'Informe o nome da cliente');
      if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);
      if (phone.length < 10 || phone.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use só números com DDD');
      }
      if (cpf && cpf.length !== 11) return badRequest(res, 'CPF inválido');
      const svc = (await sql`
        SELECT id, professional_id, price_cents, duration_minutes, is_active,
               deposit_type, deposit_percent, deposit_fixed_cents, allow_full_payment
        FROM public.services WHERE id = ${serviceId}::uuid
      `) as any[];
      if (!svc[0] || svc[0].is_active === false) return badRequest(res, 'Serviço indisponível');
      const profId = /^[0-9a-f-]{36}$/i.test(professionalId) ? professionalId : String(svc[0].professional_id);
      if (profId !== String(svc[0].professional_id)) return badRequest(res, 'Serviço não é desta profissional');
      const prof = (await sql`
        SELECT id FROM public.professionals WHERE id = ${profId}::uuid AND active = true
      `) as any[];
      if (!prof[0]) return badRequest(res, 'Profissional indisponível');
      const todayRows = (await sql`
        SELECT (now() at time zone 'America/Sao_Paulo')::date AS today
      `) as any[];
      if (date < String(todayRows[0]?.today || '').slice(0, 10)) {
        return badRequest(res, 'Não é possível agendar em data passada');
      }
      const duration = Number(svc[0].duration_minutes) || 60;
      const [sh, sm] = start.split(':').map(Number);
      const endTotal = sh * 60 + sm + duration;
      const end = `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
      const hours = (await sql`
        SELECT is_open, start_time, end_time FROM public.business_hours WHERE weekday = ${weekday}
      `) as any[];
      if (!hours[0] || hours[0].is_open === false) return badRequest(res, 'Estúdio fechado neste dia');
      if (start < String(hours[0].start_time).slice(0, 5) || end > String(hours[0].end_time).slice(0, 5)) {
        return badRequest(res, 'Horário fora do atendimento');
      }
      const conflict = (await sql`
        SELECT 1 FROM public.bookings
        WHERE professional_id = ${profId}::uuid AND booking_date = ${date}::date
          AND status IN ('pending', 'confirmed')
          AND (status = 'confirmed' OR expires_at > now())
          AND start_time < ${end}::time AND end_time > ${start}::time
        LIMIT 1
      `) as any[];
      if (conflict[0]) return json(res, 409, { success: false, error: 'Horário indisponível' });
      const depositCents = calcAmountNowCents(Number(svc[0].price_cents), depositConfigOf(svc[0]), 'deposit');
      const hasPaymentKind = await paymentKindAvailable();
      const kindCol = hasPaymentKind ? ', payment_kind' : '';
      const kindVal = hasPaymentKind ? `, 'deposit'` : '';
      const inserted = (await sql(
        `INSERT INTO public.bookings
           (professional_id, service_id, booking_date, start_time, end_time,
            customer_name, customer_phone, customer_cpf, customer_email,
            status, payment_method, deposit_amount_cents, deposit_status,
            fee_amount_cents, payout_status, payout_date, admin_notes${kindCol})
         VALUES ($1::uuid, $2::uuid, $3::date, $4::time, $5::time,
            $6, $7, $8, $9,
            'confirmed', $10, $11, 'paid',
            0, 'repassado', now(), $12${kindVal})
         RETURNING id`,
        [
          profId, serviceId, date, start, end, name, phone,
          cpf || null, email || null, paymentMethod, depositCents, notes || null,
        ],
      )) as any[];
      if (!inserted[0]?.id) return json(res, 500, { success: false, error: 'Não foi possível criar o agendamento' });
      return json(res, 200, { success: true, booking_id: inserted[0].id });
    }

    return methodNotAllowed(res, ['GET', 'PATCH', 'POST']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro na agenda' });
  }
}

// Validação da configuração do sinal (ideia da Brenda).
// deposit_fixed_cents vem em centavos (ou null). Devolve os valores
// normalizados ou a mensagem de erro.
function validateDepositFields(body: any):
  | { deposit_type: 'percent' | 'fixed'; deposit_percent: number; deposit_fixed_cents: number | null; allow_full_payment: boolean }
  | string {
  const type = body.deposit_type === 'fixed' ? 'fixed' : 'percent';
  const percent = body.deposit_percent === undefined ? 50 : Number(body.deposit_percent);
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
    return 'Percentual do sinal inválido (1 a 100)';
  }
  const fixedRaw = body.deposit_fixed_cents;
  const fixed =
    fixedRaw === undefined || fixedRaw === null || fixedRaw === ''
      ? null
      : Number(fixedRaw);
  if (fixed !== null && (!Number.isInteger(fixed) || fixed <= 0)) {
    return 'Valor fixo do sinal inválido';
  }
  return {
    deposit_type: type,
    deposit_percent: percent,
    deposit_fixed_cents: fixed,
    allow_full_payment: body.allow_full_payment === true,
  };
}

function hasDepositFields(body: any): boolean {
  return (
    body.deposit_type !== undefined ||
    body.deposit_percent !== undefined ||
    body.deposit_fixed_cents !== undefined ||
    body.allow_full_payment !== undefined
  );
}

// Foto do serviço (igual à Agenda Ágil: cada serviço mostra a foto do
// modelo/trabalho no cartão do site público). photo_url é data:image/...
// (base64, reduzida no navegador antes de enviar) ou https://... (link de
// uma foto que já está na internet). Devolve { value } ou a mensagem de erro
// (mesmo padrão de validateDepositFields). Quem chama verifica se o campo
// veio no corpo (photo_url !== undefined) antes de validar.
const MAX_PHOTO_URL_CHARS = 300_000; // ~300 KB de base64 (~220 KB de imagem)
function validatePhotoUrl(raw: unknown): { value: string | null } | string {
  if (raw === null || raw === '') return { value: null }; // remover a foto
  const value = String(raw).trim();
  if (!/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(value) && !/^https:\/\//i.test(value)) {
    return 'Foto inválida — envie uma imagem ou cole um link https://';
  }
  if (value.length > MAX_PHOTO_URL_CHARS) {
    return 'Foto muito grande — envie uma imagem menor (a foto é reduzida para no máximo 800px antes de enviar).';
  }
  return { value };
}

// ---------------------------------------------------------------------------
// /api/admin/services — CRUD de serviços (exige login).
// GET  -> todos os serviços (ativos e inativos), ordenados
// POST { name, description?, price_cents, duration_minutes, is_active?, sort_order?, professional_id?, photo_url? }
// PUT  { id, name?, description?, price_cents?, duration_minutes?, is_active?, sort_order?, professional_id?, photo_url? }
// price_cents: preço cheio em centavos (ex.: R$ 100,00 = 10000).
// professional_id: a profissional que atende o serviço. Sem ele, o serviço
// fica com a primeira profissional ativa (hoje, a Rafinha).
// Depósito (só quando o SQL de db/migrations/2026-12-07-deposit-config.sql
// foi aplicado): deposit_type ('percent' | 'fixed'), deposit_percent (1-100),
// deposit_fixed_cents (valor fixo em centavos, ou null) e allow_full_payment
// (a cliente pode pagar o valor integral no site).
// Foto (só quando o SQL de db/migrations/2026-12-08-foto-servico.sql foi
// aplicado): photo_url (data:image/... base64 ou https://...). Sem ele, o
// cartão do serviço continua com o monograma de iniciais.
// ---------------------------------------------------------------------------
async function handleServices(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      // Configuração do sinal (deposit_type etc.) só existe depois do SQL
      // de db/migrations/2026-12-07-deposit-config.sql. O flag avisa o
      // frontend se a seção de sinal pode ser editada.
      const withDeposit = await depositConfigAvailable();
      // Foto do serviço — só existe depois do SQL de
      // db/migrations/2026-12-08-foto-servico.sql. O flag avisa o frontend
      // se o campo de foto pode ser editado.
      const withPhoto = await columnExists('services', 'photo_url');
      // Colunas dinâmicas montadas como string (não como template do
      // driver: interpolação no template viraria parâmetro, não SQL).
      const depositCols = withDeposit
        ? ', s.deposit_type, s.deposit_percent, s.deposit_fixed_cents, s.allow_full_payment'
        : '';
      const photoCols = withPhoto ? ', s.photo_url' : '';
      const rows = await sql(
        `SELECT s.id, s.name, s.description, s.price_cents, s.duration_minutes,
                s.is_active, s.sort_order, s.professional_id,
                p.name AS professional_name${depositCols}${photoCols}
         FROM public.services s
         LEFT JOIN public.professionals p ON p.id = s.professional_id
         ORDER BY s.sort_order ASC, s.name ASC`,
      );
      return json(res, 200, { success: true, services: rows, deposit_config_available: withDeposit, photo_available: withPhoto });
    }

    const body = readBody(req);

    // Valida a profissional informada (ou usa a primeira ativa).
    async function resolveProfessionalId(raw: unknown, required: boolean): Promise<string> {
      const id = String(raw || '');
      if (/^[0-9a-f-]{36}$/i.test(id)) {
        const found = await sql('SELECT id FROM public.professionals WHERE id = $1::uuid', [id]);
        if (found[0]?.id) return id;
        throw new Error('Profissional não encontrada');
      }
      if (required) {
        const first = await sql`
          SELECT id FROM public.professionals
          WHERE active = true ORDER BY sort_order ASC, name ASC LIMIT 1
        `;
        if (first[0]?.id) return first[0].id;
        throw new Error('Cadastre uma profissional primeiro');
      }
      throw new Error('Profissional inválida');
    }

    if (req.method === 'POST') {
      const { name, description, price_cents, duration_minutes, is_active, sort_order, professional_id } = body;
      if (!String(name || '').trim()) return badRequest(res, 'Informe o nome do serviço');
      if (!Number.isInteger(price_cents) || price_cents <= 0) {
        return badRequest(res, 'Preço inválido (em centavos)');
      }
      if (!Number.isInteger(duration_minutes) || duration_minutes <= 0) {
        return badRequest(res, 'Duração inválida (em minutos)');
      }
      const withDeposit = await depositConfigAvailable();
      if (hasDepositFields(body) && !withDeposit) {
        return badRequest(res, 'Configuração de sinal ainda não liberada — aplique o SQL de db/migrations/2026-12-07-deposit-config.sql primeiro.');
      }
      let deposit: ReturnType<typeof validateDepositFields> | null = null;
      if (withDeposit && hasDepositFields(body)) {
        deposit = validateDepositFields(body);
        if (typeof deposit === 'string') return badRequest(res, deposit);
      }
      // Foto do serviço — valida antes de inserir e exige a coluna, igual
      // ao sinal. O valor só é gravado depois do INSERT (a foto não faz
      // parte das colunas fixas do INSERT).
      const withPhoto = await columnExists('services', 'photo_url');
      let photo: { value: string | null } | null = null;
      if (body.photo_url !== undefined) {
        if (!withPhoto) {
          return badRequest(res, 'Foto ainda não liberada — aplique o SQL de db/migrations/2026-12-08-foto-servico.sql primeiro.');
        }
        const validated = validatePhotoUrl(body.photo_url);
        if (typeof validated === 'string') return badRequest(res, validated);
        photo = validated;
      }
      let resolvedProfessionalId: string;
      try {
        resolvedProfessionalId = await resolveProfessionalId(professional_id, true);
      } catch (err: any) {
        return badRequest(res, err?.message || 'Profissional inválida');
      }
      const rows = withDeposit && deposit && typeof deposit !== 'string'
        ? await sql(
            `INSERT INTO public.services (name, description, price_cents, duration_minutes, is_active, sort_order, professional_id, deposit_type, deposit_percent, deposit_fixed_cents, allow_full_payment)
             VALUES ($1, $2, $3::int, $4::int, $5, $6::int, $7::uuid, $8, $9::int, $10::int, $11)
             RETURNING id`,
            [
              String(name).trim(),
              description ? String(description).trim() : null,
              price_cents,
              duration_minutes,
              is_active !== false,
              Number.isInteger(sort_order) ? sort_order : 99,
              resolvedProfessionalId,
              deposit.deposit_type,
              deposit.deposit_percent,
              deposit.deposit_fixed_cents,
              deposit.allow_full_payment,
            ],
          )
        : await sql(
            `INSERT INTO public.services (name, description, price_cents, duration_minutes, is_active, sort_order, professional_id)
             VALUES ($1, $2, $3::int, $4::int, $5, $6::int, $7::uuid)
             RETURNING id`,
            [
              String(name).trim(),
              description ? String(description).trim() : null,
              price_cents,
              duration_minutes,
              is_active !== false,
              Number.isInteger(sort_order) ? sort_order : 99,
              resolvedProfessionalId,
            ],
          );
      if (photo !== null) {
        await sql('UPDATE public.services SET photo_url = $2 WHERE id = $1::uuid', [rows[0]?.id, photo.value]);
      }
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      const withDeposit = await depositConfigAvailable();
      if (hasDepositFields(body) && !withDeposit) {
        return badRequest(res, 'Configuração de sinal ainda não liberada — aplique o SQL de db/migrations/2026-12-07-deposit-config.sql primeiro.');
      }
      // Foto do serviço — valida antes de atualizar e exige a coluna.
      const withPhoto = await columnExists('services', 'photo_url');
      let photo: { value: string | null } | null = null;
      if (body.photo_url !== undefined) {
        if (!withPhoto) {
          return badRequest(res, 'Foto ainda não liberada — aplique o SQL de db/migrations/2026-12-08-foto-servico.sql primeiro.');
        }
        const validated = validatePhotoUrl(body.photo_url);
        if (typeof validated === 'string') return badRequest(res, validated);
        photo = validated;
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
      if (body.professional_id !== undefined) {
        try {
          addSet('professional_id', await resolveProfessionalId(body.professional_id, false));
        } catch (err: any) {
          return badRequest(res, err?.message || 'Profissional inválida');
        }
      }
      if (withDeposit && hasDepositFields(body)) {
        const deposit = validateDepositFields(body);
        if (typeof deposit === 'string') return badRequest(res, deposit);
        addSet('deposit_type', deposit.deposit_type);
        addSet('deposit_percent', deposit.deposit_percent);
        addSet('deposit_fixed_cents', deposit.deposit_fixed_cents);
        addSet('allow_full_payment', deposit.allow_full_payment);
      }
      if (photo !== null) addSet('photo_url', photo.value);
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

// ---------------------------------------------------------------------------
// /api/admin/professionals — CRUD de profissionais do estúdio (exige login).
// GET  -> todas as profissionais (ativas e inativas), ordenadas
// POST { name, title?, active?, sort_order? }
// PUT  { id, name?, title?, active?, sort_order? }
// Desativar (active=false) tira a profissional do site — os serviços dela
// somem do catálogo público até ela voltar.
// ---------------------------------------------------------------------------
async function handleProfessionals(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    const hasRate = await columnExists('professionals', 'commission_rate_percent');
    const hasWhatsapp = await columnExists('professionals', 'whatsapp');
    // Localização exata do estúdio (endereço + link do Maps + coordenadas).
    // Só existe depois do SQL de db/migrations/2026-12-08-localizacao-profissional.sql.
    const hasLocation = await columnExists('professionals', 'address');
    if (req.method === 'GET') {
      const cols = ['id', 'name', 'title', 'active', 'sort_order'];
      if (hasRate) cols.push('commission_rate_percent');
      if (hasWhatsapp) cols.push('whatsapp');
      if (hasLocation) cols.push('address', 'maps_url', 'latitude', 'longitude');
      const rows = await sql(
        `SELECT ${cols.join(', ')} FROM public.professionals ORDER BY sort_order ASC, name ASC`,
      );
      return json(res, 200, { success: true, professionals: rows, location_available: hasLocation });
    }

    const body = readBody(req);
    const rate = body.commission_rate_percent;
    // WhatsApp da profissional (só dígitos, DDD + número) — é para onde vai
    // a mensagem de confirmação dos agendamentos dela. Opcional: sem ele,
    // o botão de confirmar aponta para o WhatsApp do estúdio.
    const whatsapp =
      body.whatsapp !== undefined ? String(body.whatsapp || '').replace(/\D/g, '') : undefined;
    if (whatsapp !== undefined && whatsapp !== '') {
      if (!hasWhatsapp) {
        return badRequest(
          res,
          'WhatsApp ainda não liberado — aplique o SQL de db/migrations/2026-12-08-pagamento-whatsapp-por-profissional.sql primeiro.',
        );
      }
      if (whatsapp.length < 10 || whatsapp.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use DDD + número');
      }
    }
    if (rate !== undefined) {
      if (!hasRate) {
        return badRequest(
          res,
          'Taxa de comissão ainda não liberada — aplique o SQL de db/migrations/2026-12-07-financeiro-completo.sql primeiro.',
        );
      }
      if (!Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 100) {
        return badRequest(res, 'Taxa de comissão inválida (0 a 100%)');
      }
    }
    // Localização exata do estúdio — endereço, link do Maps e coordenadas
    // (capturadas no celular pelo botão "Usar minha localização atual").
    const address = body.address !== undefined ? String(body.address || '').trim() : undefined;
    const mapsUrl = body.maps_url !== undefined ? String(body.maps_url || '').trim() : undefined;
    const latitude = body.latitude !== undefined && body.latitude !== null && body.latitude !== ''
      ? Number(body.latitude)
      : undefined;
    const longitude = body.longitude !== undefined && body.longitude !== null && body.longitude !== ''
      ? Number(body.longitude)
      : undefined;
    const hasLocationInput =
      address !== undefined || mapsUrl !== undefined || latitude !== undefined || longitude !== undefined;
    if (hasLocationInput && !hasLocation) {
      return badRequest(
        res,
        'Localização ainda não liberada — aplique o SQL de db/migrations/2026-12-08-localizacao-profissional.sql primeiro.',
      );
    }
    if (address !== undefined && address.length > 200) {
      return badRequest(res, 'Endereço muito longo (máximo 200 caracteres)');
    }
    if (mapsUrl !== undefined && mapsUrl !== '' && !/^https?:\/\//i.test(mapsUrl)) {
      return badRequest(res, 'Link do Google Maps inválido — tem que começar com http:// ou https://');
    }
    if (mapsUrl !== undefined && mapsUrl.length > 500) {
      return badRequest(res, 'Link do Google Maps muito longo (máximo 500 caracteres)');
    }
    if (latitude !== undefined && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      return badRequest(res, 'Latitude inválida (-90 a 90)');
    }
    if (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return badRequest(res, 'Longitude inválida (-180 a 180)');
    }

    if (req.method === 'POST') {
      const { name, title, active, sort_order } = body;
      if (!String(name || '').trim()) return badRequest(res, 'Informe o nome da profissional');
      const cols = ['name', 'title', 'active', 'sort_order'];
      const vals: any[] = [
        String(name).trim(),
        title ? String(title).trim() : null,
        active !== false,
        Number.isInteger(sort_order) ? sort_order : 99,
      ];
      if (hasRate) {
        cols.push('commission_rate_percent');
        vals.push(rate === undefined ? 0 : Number(rate));
      }
      if (hasWhatsapp) {
        cols.push('whatsapp');
        vals.push(whatsapp || null);
      }
      if (hasLocation) {
        cols.push('address', 'maps_url', 'latitude', 'longitude');
        vals.push(address || null, mapsUrl || null, latitude ?? null, longitude ?? null);
      }
      const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
      const rows = await sql(
        `INSERT INTO public.professionals (${cols.join(', ')}) VALUES (${placeholders}) RETURNING id`,
        vals,
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Profissional inválida');
      }
      const sets: string[] = [];
      const params: any[] = [id];
      const addSet = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (body.name !== undefined) {
        if (!String(body.name || '').trim()) return badRequest(res, 'Informe o nome da profissional');
        addSet('name', String(body.name).trim());
      }
      if (body.title !== undefined) {
        addSet('title', body.title ? String(body.title).trim() : null);
      }
      if (body.active !== undefined) addSet('active', !!body.active);
      if (body.sort_order !== undefined) addSet('sort_order', body.sort_order);
      if (rate !== undefined) addSet('commission_rate_percent', Number(rate));
      if (whatsapp !== undefined) addSet('whatsapp', whatsapp || null);
      if (address !== undefined) addSet('address', address || null);
      if (mapsUrl !== undefined) addSet('maps_url', mapsUrl || null);
      if (latitude !== undefined) addSet('latitude', latitude);
      if (longitude !== undefined) addSet('longitude', longitude);
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      await sql(
        `UPDATE public.professionals SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nas profissionais' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/business-hours — grade de atendimento (exige login).
// GET -> os 7 dias (0 = Domingo ... 6 = Sábado)
// PUT { hours: [{ weekday, is_open, start_time, end_time }] } — salva a grade
// ---------------------------------------------------------------------------
async function handleBusinessHours(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT weekday, is_open,
               to_char(start_time, 'HH24:MI') AS start_time,
               to_char(end_time, 'HH24:MI') AS end_time
        FROM public.business_hours
        ORDER BY weekday ASC
      `;
      return json(res, 200, { success: true, business_hours: rows });
    }

    if (req.method === 'PUT') {
      const { hours } = readBody(req);
      if (!Array.isArray(hours) || hours.length === 0) {
        return badRequest(res, 'Envie a grade de horários');
      }
      for (const h of hours) {
        const weekday = Number(h.weekday);
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
          return badRequest(res, 'Dia da semana inválido');
        }
        if (!/^\d{2}:\d{2}$/.test(String(h.start_time || '')) ||
            !/^\d{2}:\d{2}$/.test(String(h.end_time || ''))) {
          return badRequest(res, 'Horário inválido (use HH:MM)');
        }
        if (h.start_time >= h.end_time) {
          return badRequest(res, 'O fechamento precisa ser depois da abertura');
        }
        await sql(
          `INSERT INTO public.business_hours (weekday, is_open, start_time, end_time)
           VALUES ($1::int, $2, $3::time, $4::time)
           ON CONFLICT (weekday) DO UPDATE
             SET is_open = EXCLUDED.is_open,
                 start_time = EXCLUDED.start_time,
                 end_time = EXCLUDED.end_time`,
          [weekday, h.is_open !== false, h.start_time, h.end_time],
        );
      }
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nos horários' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/reminders — lembretes de WhatsApp (envio manual, 1 toque).
// O envio NÃO é automático: o painel abre o wa.me com a mensagem pronta.
// GET -> as três listas (fuso America/Sao_Paulo, calculado no servidor):
//   confirmacao: pagamento aprovado nos últimos 7 dias, agendamento futuro
//   amanha: agendamentos confirmados de amanhã
//   hoje: agendamentos confirmados de hoje, até 3h antes do horário
//   Cada item traz sent_at (quando o lembrete foi marcado como enviado).
// POST { booking_id, kind } -> registra o envio (tabela booking_reminders).
//   Exige db/migrations/2026-12-07-finance-reminders.sql para gravar; sem
//   ela, o GET funciona e o POST devolve erro explicando que falta o SQL.
// ---------------------------------------------------------------------------
function serializeReminderRows(rows: any[]) {
  return rows.map((b) => ({
    booking_id: b.id,
    customer_name: b.customer_name,
    customer_phone: b.customer_phone,
    service_name: b.service_name ?? 'Serviço',
    professional_name: b.professional_name ?? null,
    professional_id: b.professional_id ?? null,
    booking_date: String(b.booking_date).slice(0, 10),
    start_time: String(b.start_time).slice(0, 5),
    // Consentimento de lembretes — só existe depois do SQL da Parte 2
    // (db/migrations/2026-12-07-policy-fee.sql). Sem ele, undefined.
    reminders_consent: b.reminders_consent ?? undefined,
  }));
}

async function handleReminders(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const base = `
        SELECT b.*, s.name AS service_name, pr.name AS professional_name
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        LEFT JOIN public.professionals pr ON pr.id = b.professional_id
        CROSS JOIN (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS today,
                           (now() AT TIME ZONE 'America/Sao_Paulo')::time AS now_time) sp
      `;
      const confirmacao = await sql(
        `${base}
         WHERE b.status = 'confirmed' AND b.deposit_status = 'paid'
           AND b.booking_date >= sp.today
           AND COALESCE(b.paid_at, b.created_at) >= now() - interval '7 days'
         ORDER BY COALESCE(b.paid_at, b.created_at) DESC`,
      );
      const amanha = await sql(
        `${base}
         WHERE b.status = 'confirmed' AND b.deposit_status = 'paid'
           AND b.booking_date = sp.today + 1
         ORDER BY b.start_time ASC`,
      );
      const hoje = await sql(
        `${base}
         WHERE b.status = 'confirmed' AND b.deposit_status = 'paid'
           AND b.booking_date = sp.today
           AND b.start_time > sp.now_time
           AND b.start_time <= sp.now_time + interval '3 hours'
         ORDER BY b.start_time ASC`,
      );

      // Mapa de envios já registrados (se a tabela existir).
      const sent: Record<string, Record<string, string>> = {};
      try {
        const sentRows = await sql(
          `SELECT booking_id, kind, to_char(sent_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS sent_at
           FROM public.booking_reminders`,
        );
        for (const r of sentRows) {
          (sent[r.booking_id] ??= {})[r.kind] = r.sent_at;
        }
      } catch {
        /* tabela ainda não criada — ninguém marcado como enviado */
      }

      const attach = (rows: any[], kind: string) =>
        serializeReminderRows(rows).map((item: any) => ({
          ...item,
          kind,
          sent_at: sent[item.booking_id]?.[kind] ?? null,
        }));

      return json(res, 200, {
        success: true,
        confirmacao: attach(confirmacao, 'confirmacao'),
        amanha: attach(amanha, 'amanha'),
        hoje: attach(hoje, 'hoje'),
      });
    }

    if (req.method === 'POST') {
      const body = readBody(req);
      const { booking_id, kind } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(booking_id || ''))) {
        return badRequest(res, 'Agendamento inválido');
      }
      if (!['confirmacao', 'amanha', 'hoje'].includes(kind)) {
        return badRequest(res, 'Tipo de lembrete inválido');
      }
      const rows = await sql(
        `INSERT INTO public.booking_reminders (booking_id, kind)
         VALUES ($1::uuid, $2)
         ON CONFLICT (booking_id, kind) DO NOTHING
         RETURNING to_char(sent_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS sent_at`,
        [booking_id, kind],
      );
      return json(res, 200, { success: true, sent_at: rows[0]?.sent_at ?? null });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (error: any) {
    return json(res, 500, {
      success: false,
      error: error?.message || 'Erro nos lembretes',
    });
  }
}

// ---------------------------------------------------------------------------
// GET /api/admin/payments — status da conexão Mercado Pago da vendedora
// (Split 1:1). Devolve SÓ status — nunca tokens.
//   connected: há uma conexão e o token ainda é válido.
//   expiringSoon: expira em menos de 24h (a renovação é automática, mas o
//     painel avisa para reconectar se ela falhar).
//   hasAdminToken: o fluxo antigo (token do administrador) está configurado
//     e serve de fallback enquanto a vendedora não conecta.
// Sem a tabela mp_seller_connections, devolve connected: false.
// ---------------------------------------------------------------------------
async function handlePayments(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    // Uma linha por profissional: cada uma conecta a PRÓPRIA conta Mercado
    // Pago (split por profissional). Sem conexão, os pagamentos dela caem
    // no fluxo antigo (conta do administrador) e o repasse é manual.
    const pros = await sql`
      SELECT id, name, title FROM public.professionals ORDER BY sort_order ASC, name ASC
    `;
    let connections: any[] = [];
    let tableMissing = false;
    try {
      connections = await getAllSellerConnections();
    } catch {
      tableMissing = true;
    }
    const now = Date.now();
    const byPro = new Map<string, any>(connections.map((c: any) => [c.professional_id, c]));
    const list = (pros as any[]).map((p) => {
      const conn = byPro.get(p.id);
      const expiresAt = conn ? new Date(conn.expires_at).getTime() : 0;
      const connected = !!conn && Number.isFinite(expiresAt) && expiresAt > now;
      return {
        professional_id: p.id,
        professional_name: p.name,
        professional_title: p.title ?? null,
        connected,
        expiringSoon: connected && expiresAt - now < 24 * 3600 * 1000,
        sellerNickname: conn?.seller_nickname ?? null,
        sellerId: conn?.seller_id ?? null,
        expiresAt: conn?.expires_at ?? null,
      };
    });
    // Compat: campos do formato antigo (primeira profissional) para não
    // quebrar telas que ainda leem o status direto.
    const first = list[0];
    return json(res, 200, {
      success: true,
      connections: list,
      tableMissing,
      hasAdminToken: !!process.env.RAFINHA_MERCADOPAGO_ACCESS_TOKEN,
      connected: first?.connected ?? false,
      expiringSoon: first?.expiringSoon ?? false,
      sellerNickname: first?.sellerNickname ?? null,
      sellerId: first?.sellerId ?? null,
      expiresAt: first?.expiresAt ?? null,
    });
  } catch {
    return json(res, 200, {
      success: true,
      connections: [],
      connected: false,
      tableMissing: true,
      hasAdminToken: !!process.env.RAFINHA_MERCADOPAGO_ACCESS_TOKEN,
    });
  }
}

// Baixa automática quando um agendamento é marcado como Concluído:
//  - pacote: se a cliente tem um pacote ativo para aquele serviço, usa 1 sessão;
//  - estoque: desconta o material que o serviço consome (service_stock_usage).
// Best-effort: qualquer erro aqui não falha a ação do admin. Só roda quando
// as tabelas existem (SQL de db/migrations/2026-12-07-pacotes-estoque-anamnese.sql).
async function autoDeductOnCompleted(bookingId: string): Promise<void> {
  try {
    const bookingRows = await sql(
      'SELECT service_id, customer_phone FROM public.bookings WHERE id = $1::uuid',
      [bookingId],
    );
    const booking = bookingRows[0];
    if (!booking) return;

    if (await tableExists('package_purchases')) {
      const purchases = await sql(
        `SELECT pp.id
           FROM public.package_purchases pp
           JOIN public.package_models pm ON pm.id = pp.package_model_id
          WHERE pp.customer_phone = $1::text
            AND pp.status = 'active'
            AND pp.sessions_remaining > 0
            AND pm.service_id = $2::uuid
          ORDER BY pp.purchased_at ASC
          LIMIT 1`,
        [booking.customer_phone, booking.service_id],
      );
      const purchase = purchases[0];
      if (purchase?.id) {
        const inserted = await sql(
          `INSERT INTO public.package_usages (purchase_id, booking_id)
           VALUES ($1::uuid, $2::uuid)
           ON CONFLICT (booking_id) DO NOTHING
           RETURNING id`,
          [purchase.id, bookingId],
        );
        if (inserted[0]?.id) {
          await sql(
            `UPDATE public.package_purchases
                SET sessions_remaining = sessions_remaining - 1,
                    status = CASE WHEN sessions_remaining - 1 <= 0 THEN 'used' ELSE status END
              WHERE id = $1::uuid AND sessions_remaining > 0`,
            [purchase.id],
          );
        }
      }
    }

    if (await tableExists('service_stock_usage')) {
      const usages = await sql(
        `SELECT product_id, quantity_per_service
           FROM public.service_stock_usage
          WHERE service_id = $1::uuid`,
        [booking.service_id],
      );
      for (const u of usages) {
        await sql(
          `INSERT INTO public.stock_movements (product_id, kind, quantity, reason, booking_id)
           VALUES ($1::uuid, 'out', $2::numeric, 'Atendimento concluído', $3::uuid)`,
          [u.product_id, u.quantity_per_service, bookingId],
        );
        await sql(
          'UPDATE public.stock_products SET quantity = quantity - $2::numeric WHERE id = $1::uuid',
          [u.product_id, u.quantity_per_service],
        );
      }
    }
  } catch {
    /* best-effort */
  }
}

// ---------------------------------------------------------------------------
// /api/admin/packages — pacotes de sessões (exige login).
// GET  ?view=models    -> modelos de pacote (com nome do serviço)
// GET  ?view=purchases -> pacotes vendidos (com sessões restantes)
// POST { action: 'model', name, service_id, sessions_total, price_cents, description?, is_active? }
// PUT  { action: 'model', id, name?, sessions_total?, price_cents?, description?, is_active? }
// POST { action: 'purchase', package_model_id, customer_name, customer_phone, price_paid_cents? }
// POST { action: 'use', purchase_id, booking_id } — baixa manual de 1 sessão.
// Exige db/migrations/2026-12-07-pacotes-estoque-anamnese.sql.
// ---------------------------------------------------------------------------
async function handlePackages(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-pacotes-estoque-anamnese.sql';

  try {
    const available = await tableExists('package_models');
    if (req.method === 'GET') {
      const view = String(req.query.view || 'models');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          models: [],
          purchases: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      if (view === 'purchases') {
        const rows = await sql`
          SELECT pp.*, pm.name AS model_name, s.name AS service_name
          FROM public.package_purchases pp
          JOIN public.package_models pm ON pm.id = pp.package_model_id
          JOIN public.services s ON s.id = pm.service_id
          ORDER BY pp.purchased_at DESC
          LIMIT 200
        `;
        return json(res, 200, { success: true, available: true, purchases: rows });
      }
      const rows = await sql`
        SELECT pm.*, s.name AS service_name
        FROM public.package_models pm
        JOIN public.services s ON s.id = pm.service_id
        ORDER BY pm.sort_order ASC, pm.name ASC
      `;
      return json(res, 200, { success: true, available: true, models: rows });
    }

    if (!available) {
      return badRequest(res, needsMigrationMessage(MIGRATION));
    }
    const body = readBody(req);

    if (req.method === 'POST' && body.action === 'model') {
      const { name, service_id, sessions_total, price_cents, description, is_active } = body;
      if (!String(name || '').trim()) return badRequest(res, 'Informe o nome do pacote');
      if (!/^[0-9a-f-]{36}$/i.test(String(service_id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      if (!Number.isInteger(sessions_total) || sessions_total <= 0) {
        return badRequest(res, 'Número de sessões inválido');
      }
      if (!Number.isInteger(price_cents) || price_cents <= 0) {
        return badRequest(res, 'Preço inválido (em centavos)');
      }
      const rows = await sql(
        `INSERT INTO public.package_models (name, description, service_id, sessions_total, price_cents, is_active)
         VALUES ($1, $2, $3::uuid, $4::int, $5::int, $6)
         RETURNING id`,
        [
          String(name).trim(),
          description ? String(description).trim() : null,
          service_id,
          sessions_total,
          price_cents,
          is_active !== false,
        ],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT' && body.action === 'model') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Pacote inválido');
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
      if (body.sessions_total !== undefined) {
        if (!Number.isInteger(body.sessions_total) || body.sessions_total <= 0) {
          return badRequest(res, 'Número de sessões inválido');
        }
        addSet('sessions_total', body.sessions_total);
      }
      if (body.price_cents !== undefined) {
        if (!Number.isInteger(body.price_cents) || body.price_cents <= 0) {
          return badRequest(res, 'Preço inválido (em centavos)');
        }
        addSet('price_cents', body.price_cents);
      }
      if (body.is_active !== undefined) addSet('is_active', !!body.is_active);
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      await sql(
        `UPDATE public.package_models SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'purchase') {
      const { package_model_id, customer_name, customer_phone, price_paid_cents } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(package_model_id || ''))) {
        return badRequest(res, 'Modelo de pacote inválido');
      }
      if (!String(customer_name || '').trim()) return badRequest(res, 'Informe o nome da cliente');
      const phone = String(customer_phone || '').replace(/\D/g, '');
      if (phone.length < 10 || phone.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use DDD + número');
      }
      const models = await sql(
        'SELECT sessions_total, price_cents FROM public.package_models WHERE id = $1::uuid AND is_active = true',
        [package_model_id],
      );
      const model = models[0];
      if (!model) return badRequest(res, 'Modelo de pacote não encontrado ou inativo');
      const paid =
        price_paid_cents === undefined || price_paid_cents === null
          ? model.price_cents
          : Number(price_paid_cents);
      if (!Number.isInteger(paid) || paid < 0) {
        return badRequest(res, 'Valor pago inválido');
      }
      const rows = await sql(
        `INSERT INTO public.package_purchases
           (package_model_id, customer_name, customer_phone, sessions_total, sessions_remaining, price_paid_cents)
         VALUES ($1::uuid, $2, $3, $4::int, $4::int, $5::int)
         RETURNING id`,
        [package_model_id, String(customer_name).trim(), phone, model.sessions_total, paid],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'POST' && body.action === 'use') {
      const { purchase_id, booking_id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(purchase_id || ''))) {
        return badRequest(res, 'Pacote inválido');
      }
      if (!/^[0-9a-f-]{36}$/i.test(String(booking_id || ''))) {
        return badRequest(res, 'Agendamento inválido');
      }
      const purchases = await sql(
        `SELECT id, sessions_remaining, status FROM public.package_purchases WHERE id = $1::uuid`,
        [purchase_id],
      );
      const purchase = purchases[0];
      if (!purchase) return badRequest(res, 'Pacote não encontrado');
      if (purchase.status !== 'active' || Number(purchase.sessions_remaining) <= 0) {
        return badRequest(res, 'Este pacote não tem mais sessões');
      }
      const inserted = await sql(
        `INSERT INTO public.package_usages (purchase_id, booking_id)
         VALUES ($1::uuid, $2::uuid)
         ON CONFLICT (booking_id) DO NOTHING
         RETURNING id`,
        [purchase_id, booking_id],
      );
      if (!inserted[0]?.id) {
        return badRequest(res, 'Este agendamento já usou uma sessão de pacote');
      }
      await sql(
        `UPDATE public.package_purchases
            SET sessions_remaining = sessions_remaining - 1,
                status = CASE WHEN sessions_remaining - 1 <= 0 THEN 'used' ELSE status END
          WHERE id = $1::uuid AND sessions_remaining > 0`,
        [purchase_id],
      );
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nos pacotes' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/stock — controle de estoque (exige login).
// GET  ?view=products  -> produtos (com quantidade e mínimo)
// GET  ?view=movements -> últimas movimentações (com nome do produto)
// GET  ?view=usage     -> consumo por serviço (service_stock_usage)
// POST { action: 'product', name, unit?, quantity?, min_quantity?, cost_cents?, is_active? }
// PUT  { action: 'product', id, name?, unit?, quantity?, min_quantity?, cost_cents?, is_active? }
// POST { action: 'movement', product_id, kind: 'in'|'out'|'adjust', quantity, reason? }
// POST { action: 'usage', service_id, product_id, quantity_per_service }
// POST { action: 'usage-delete', service_id, product_id }
// kind: 'in' soma, 'out' subtrai (não deixa ficar negativo), 'adjust'
// define a quantidade absoluta. A baixa automática por atendimento concluído
// usa service_stock_usage (ver autoDeductOnCompleted).
// Exige db/migrations/2026-12-07-pacotes-estoque-anamnese.sql.
// ---------------------------------------------------------------------------
async function handleStock(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-pacotes-estoque-anamnese.sql';

  try {
    const available = await tableExists('stock_products');
    if (req.method === 'GET') {
      const view = String(req.query.view || 'products');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          products: [],
          movements: [],
          usage: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      if (view === 'movements') {
        const rows = await sql`
          SELECT m.*, p.name AS product_name, p.unit AS product_unit
          FROM public.stock_movements m
          JOIN public.stock_products p ON p.id = m.product_id
          ORDER BY m.created_at DESC
          LIMIT 200
        `;
        return json(res, 200, { success: true, available: true, movements: rows });
      }
      if (view === 'usage') {
        const rows = await sql`
          SELECT u.*, s.name AS service_name, p.name AS product_name, p.unit AS product_unit
          FROM public.service_stock_usage u
          JOIN public.services s ON s.id = u.service_id
          JOIN public.stock_products p ON p.id = u.product_id
          ORDER BY s.name ASC, p.name ASC
        `;
        return json(res, 200, { success: true, available: true, usage: rows });
      }
      const rows = await sql`
        SELECT * FROM public.stock_products ORDER BY name ASC
      `;
      return json(res, 200, { success: true, available: true, products: rows });
    }

    if (!available) {
      return badRequest(res, needsMigrationMessage(MIGRATION));
    }
    const body = readBody(req);

    if (req.method === 'POST' && body.action === 'product') {
      const { name, unit, quantity, min_quantity, cost_cents, is_active } = body;
      if (!String(name || '').trim()) return badRequest(res, 'Informe o nome do produto');
      const qty = quantity === undefined || quantity === null ? 0 : Number(quantity);
      const minQty = min_quantity === undefined || min_quantity === null ? 0 : Number(min_quantity);
      if (!Number.isFinite(qty) || qty < 0) return badRequest(res, 'Quantidade inválida');
      if (!Number.isFinite(minQty) || minQty < 0) return badRequest(res, 'Quantidade mínima inválida');
      const cost =
        cost_cents === undefined || cost_cents === null || cost_cents === ''
          ? null
          : Number(cost_cents);
      if (cost !== null && (!Number.isInteger(cost) || cost < 0)) {
        return badRequest(res, 'Custo inválido (em centavos)');
      }
      const rows = await sql(
        `INSERT INTO public.stock_products (name, unit, quantity, min_quantity, cost_cents, is_active)
         VALUES ($1, $2, $3::numeric, $4::numeric, $5::int, $6)
         RETURNING id`,
        [
          String(name).trim(),
          String(unit || 'un').trim() || 'un',
          qty,
          minQty,
          cost,
          is_active !== false,
        ],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT' && body.action === 'product') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Produto inválido');
      }
      const sets: string[] = [];
      const params: any[] = [id];
      const addSet = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (body.name !== undefined) addSet('name', String(body.name).trim());
      if (body.unit !== undefined) addSet('unit', String(body.unit).trim() || 'un');
      if (body.quantity !== undefined) {
        if (!Number.isFinite(Number(body.quantity)) || Number(body.quantity) < 0) {
          return badRequest(res, 'Quantidade inválida');
        }
        addSet('quantity', Number(body.quantity));
      }
      if (body.min_quantity !== undefined) {
        if (!Number.isFinite(Number(body.min_quantity)) || Number(body.min_quantity) < 0) {
          return badRequest(res, 'Quantidade mínima inválida');
        }
        addSet('min_quantity', Number(body.min_quantity));
      }
      if (body.cost_cents !== undefined) {
        const cost = body.cost_cents === null || body.cost_cents === '' ? null : Number(body.cost_cents);
        if (cost !== null && (!Number.isInteger(cost) || cost < 0)) {
          return badRequest(res, 'Custo inválido (em centavos)');
        }
        addSet('cost_cents', cost);
      }
      if (body.is_active !== undefined) addSet('is_active', !!body.is_active);
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      await sql(
        `UPDATE public.stock_products SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'movement') {
      const { product_id, kind, quantity, reason } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(product_id || ''))) {
        return badRequest(res, 'Produto inválido');
      }
      if (!['in', 'out', 'adjust'].includes(kind)) {
        return badRequest(res, 'Tipo de movimentação inválido');
      }
      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        return badRequest(res, 'Quantidade inválida');
      }
      const products = await sql(
        'SELECT quantity FROM public.stock_products WHERE id = $1::uuid',
        [product_id],
      );
      const product = products[0];
      if (!product) return badRequest(res, 'Produto não encontrado');
      const current = Number(product.quantity);
      let next = current;
      if (kind === 'in') next = current + qty;
      else if (kind === 'out') next = current - qty;
      else next = qty;
      if (next < 0) {
        return badRequest(res, `Estoque insuficiente (tem ${current}, tentou tirar ${qty})`);
      }
      await sql(
        `INSERT INTO public.stock_movements (product_id, kind, quantity, reason)
         VALUES ($1::uuid, $2, $3::numeric, $4)`,
        [product_id, kind, qty, reason ? String(reason).trim() : null],
      );
      await sql(
        'UPDATE public.stock_products SET quantity = $2::numeric WHERE id = $1::uuid',
        [product_id, next],
      );
      return json(res, 200, { success: true, quantity: next });
    }

    if (req.method === 'POST' && body.action === 'usage') {
      const { service_id, product_id, quantity_per_service } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(service_id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      if (!/^[0-9a-f-]{36}$/i.test(String(product_id || ''))) {
        return badRequest(res, 'Produto inválido');
      }
      const qty = Number(quantity_per_service);
      if (!Number.isFinite(qty) || qty <= 0) {
        return badRequest(res, 'Quantidade por atendimento inválida');
      }
      await sql(
        `INSERT INTO public.service_stock_usage (service_id, product_id, quantity_per_service)
         VALUES ($1::uuid, $2::uuid, $3::numeric)
         ON CONFLICT (service_id, product_id) DO UPDATE
           SET quantity_per_service = EXCLUDED.quantity_per_service`,
        [service_id, product_id, qty],
      );
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'usage-delete') {
      const { service_id, product_id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(service_id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      if (!/^[0-9a-f-]{36}$/i.test(String(product_id || ''))) {
        return badRequest(res, 'Produto inválido');
      }
      await sql(
        'DELETE FROM public.service_stock_usage WHERE service_id = $1::uuid AND product_id = $2::uuid',
        [service_id, product_id],
      );
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro no estoque' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/anamnese — anamnese digital (exige login).
// GET  ?view=templates -> modelos de questionário
// GET  ?view=responses -> anamneses enviadas (com cliente e serviço)
// GET  ?view=bookings  -> próximos agendamentos com status da anamnese
// POST { action: 'template', name, questions, is_default? }
// PUT  { action: 'template', id, name?, questions?, is_default? }
// POST { action: 'template-delete', id }
// POST { action: 'link', booking_id, template_id? } -> cria (ou devolve) o
//      link único da anamnese daquele agendamento.
// Exige db/migrations/2026-12-07-pacotes-estoque-anamnese.sql.
// ---------------------------------------------------------------------------
const ANAMNESE_QUESTION_TYPES = ['text', 'textarea', 'yes_no', 'options'] as const;

function normalizeQuestions(input: unknown): { id: string; label: string; type: string; required: boolean; options?: string[] }[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out: { id: string; label: string; type: string; required: boolean; options?: string[] }[] = [];
  for (let i = 0; i < input.length; i++) {
    const q: any = input[i];
    if (!q || typeof q !== 'object') return null;
    const label = String(q.label || '').trim();
    const type = String(q.type || 'text');
    if (!label || !ANAMNESE_QUESTION_TYPES.includes(type as any)) return null;
    const question: { id: string; label: string; type: string; required: boolean; options?: string[] } = {
      id: String(q.id || `q${i + 1}`).trim() || `q${i + 1}`,
      label,
      type,
      required: !!q.required,
    };
    if (type === 'options') {
      const options = Array.isArray(q.options)
        ? q.options.map((o: any) => String(o).trim()).filter(Boolean)
        : [];
      if (options.length < 2) return null;
      question.options = options;
    }
    out.push(question);
  }
  return out;
}

async function handleAnamnese(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-pacotes-estoque-anamnese.sql';

  try {
    const available = await tableExists('anamnese_templates');
    if (req.method === 'GET') {
      const view = String(req.query.view || 'templates');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          templates: [],
          responses: [],
          bookings: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      if (view === 'responses') {
        const rows = await sql`
          SELECT r.*, t.name AS template_name, t.questions AS template_questions,
                 b.customer_name, b.customer_phone, b.booking_date, b.start_time,
                 s.name AS service_name
          FROM public.anamnese_responses r
          JOIN public.anamnese_templates t ON t.id = r.template_id
          JOIN public.bookings b ON b.id = r.booking_id
          JOIN public.services s ON s.id = b.service_id
          WHERE r.submitted_at IS NOT NULL
          ORDER BY r.submitted_at DESC
          LIMIT 100
        `;
        return json(res, 200, { success: true, available: true, responses: rows });
      }
      if (view === 'bookings') {
        const rows = await sql`
          SELECT b.id, b.customer_name, b.customer_phone, b.booking_date, b.start_time,
                 b.status, s.name AS service_name,
                 r.token, r.submitted_at
          FROM public.bookings b
          JOIN public.services s ON s.id = b.service_id
          LEFT JOIN public.anamnese_responses r ON r.booking_id = b.id
          WHERE b.booking_date >= CURRENT_DATE
            AND b.status IN ('pending', 'confirmed')
          ORDER BY b.booking_date ASC, b.start_time ASC
          LIMIT 50
        `;
        return json(res, 200, { success: true, available: true, bookings: rows });
      }
      const rows = await sql`
        SELECT * FROM public.anamnese_templates ORDER BY is_default DESC, name ASC
      `;
      return json(res, 200, { success: true, available: true, templates: rows });
    }

    if (!available) {
      return badRequest(res, needsMigrationMessage(MIGRATION));
    }
    const body = readBody(req);

    if (req.method === 'POST' && body.action === 'template') {
      const name = String(body.name || '').trim();
      const questions = normalizeQuestions(body.questions);
      if (!name) return badRequest(res, 'Informe o nome do modelo');
      if (!questions) {
        return badRequest(res, 'Perguntas inválidas — cada pergunta precisa de texto e tipo');
      }
      if (body.is_default) {
        await sql('UPDATE public.anamnese_templates SET is_default = false');
      }
      const rows = await sql(
        `INSERT INTO public.anamnese_templates (name, questions, is_default)
         VALUES ($1, $2::jsonb, $3)
         RETURNING id`,
        [name, JSON.stringify(questions), !!body.is_default],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'PUT' && body.action === 'template') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Modelo inválido');
      }
      if (body.is_default) {
        await sql('UPDATE public.anamnese_templates SET is_default = false WHERE id <> $1::uuid', [id]);
      }
      const sets: string[] = [];
      const params: any[] = [id];
      const addSet = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return badRequest(res, 'Informe o nome do modelo');
        addSet('name', name);
      }
      if (body.questions !== undefined) {
        const questions = normalizeQuestions(body.questions);
        if (!questions) {
          return badRequest(res, 'Perguntas inválidas — cada pergunta precisa de texto e tipo');
        }
        addSet('questions', JSON.stringify(questions));
      }
      if (body.is_default !== undefined) addSet('is_default', !!body.is_default);
      if (sets.length === 0) return badRequest(res, 'Nada para atualizar');
      await sql(
        `UPDATE public.anamnese_templates SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'template-delete') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Modelo inválido');
      }
      const used = await sql(
        'SELECT 1 FROM public.anamnese_responses WHERE template_id = $1::uuid LIMIT 1',
        [id],
      );
      if (used[0]) {
        return badRequest(res, 'Este modelo já foi usado em anamneses e não pode ser apagado');
      }
      await sql('DELETE FROM public.anamnese_templates WHERE id = $1::uuid', [id]);
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'link') {
      const { booking_id, template_id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(booking_id || ''))) {
        return badRequest(res, 'Agendamento inválido');
      }
      const bookings = await sql(
        `SELECT id FROM public.bookings
          WHERE id = $1::uuid AND status IN ('pending', 'confirmed')`,
        [booking_id],
      );
      if (!bookings[0]) {
        return badRequest(res, 'Agendamento não encontrado ou já cancelado/concluído');
      }
      let templateId = template_id;
      if (templateId && !/^[0-9a-f-]{36}$/i.test(String(templateId))) {
        return badRequest(res, 'Modelo inválido');
      }
      if (!templateId) {
        const defaults = await sql(
          'SELECT id FROM public.anamnese_templates WHERE is_default = true ORDER BY created_at ASC LIMIT 1',
        );
        templateId = defaults[0]?.id;
      }
      if (!templateId) {
        return badRequest(res, 'Crie um modelo de anamnese primeiro');
      }
      const existing = await sql(
        'SELECT token FROM public.anamnese_responses WHERE booking_id = $1::uuid',
        [booking_id],
      );
      const host = String(req.headers.host || 'agenda-rafinha.vercel.app');
      const token = existing[0]?.token
        ? existing[0].token
        : (await sql(
            `INSERT INTO public.anamnese_responses (booking_id, template_id)
             VALUES ($1::uuid, $2::uuid)
             RETURNING token`,
            [booking_id, templateId],
          ))[0]?.token;
      return json(res, 200, {
        success: true,
        token,
        url: `https://${host}/anamnese?token=${token}`,
      });
    }

    return methodNotAllowed(res, ['GET', 'POST', 'PUT']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro na anamnese' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/recurrences — recorrências (exige login).
// GET  ?view=list -> séries (com contagem de ocorrências por status)
// GET  ?view=occurrences&recurrence_id=... -> agendamentos da série
// POST { action: 'create', service_id, professional_id?, customer_name,
//        customer_phone, frequency: 'weekly'|'biweekly'|'monthly',
//        occurrences (2..52), start_date, start_time, payment_method }
// POST { action: 'cancel', recurrence_id }
// A série cria 1 agendamento pendente por ocorrência, com expires_at =
// horário do atendimento − 24h (a reserva só libera na véspera). Cada
// ocorrência é paga pela cliente em "Ver meus agendamentos" (fluxo de Pix
// existente). Ocorrências com conflito/dia fechado são puladas e listadas.
// A criação pela admin NÃO passa pelo limite de máx. 3 futuros por cliente
// (a série é combinada com a cliente) — decisão documentada.
// O sinal de cada ocorrência é o configurado do serviço (50% padrão);
// create_booking calcula.
// Exige db/migrations/2026-12-07-pacotes-estoque-anamnese.sql.
// ---------------------------------------------------------------------------
function addMonthsClamped(date: Date, months: number): Date {
  const day = date.getDate();
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}

function toISODateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function handleRecurrences(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-pacotes-estoque-anamnese.sql';

  try {
    const available = await tableExists('recurrences');
    if (req.method === 'GET') {
      const view = String(req.query.view || 'list');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          recurrences: [],
          occurrences: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      if (view === 'occurrences') {
        const recurrenceId = String(req.query.recurrence_id || '');
        if (!/^[0-9a-f-]{36}$/i.test(recurrenceId)) {
          return badRequest(res, 'Série inválida');
        }
        const rows = await sql`
          SELECT b.*, s.name AS service_name
          FROM public.bookings b
          JOIN public.services s ON s.id = b.service_id
          WHERE b.recurrence_id = ${recurrenceId}::uuid
          ORDER BY b.booking_date ASC, b.start_time ASC
        `;
        return json(res, 200, { success: true, available: true, occurrences: rows });
      }
      const rows = await sql`
        SELECT r.*, s.name AS service_name, p.name AS professional_name,
               (SELECT COUNT(*) FROM public.bookings b WHERE b.recurrence_id = r.id) AS total,
               (SELECT COUNT(*) FROM public.bookings b WHERE b.recurrence_id = r.id AND b.status = 'confirmed') AS confirmed,
               (SELECT COUNT(*) FROM public.bookings b WHERE b.recurrence_id = r.id AND b.status = 'pending') AS pending
        FROM public.recurrences r
        JOIN public.services s ON s.id = r.service_id
        LEFT JOIN public.professionals p ON p.id = r.professional_id
        ORDER BY r.created_at DESC
        LIMIT 100
      `;
      return json(res, 200, { success: true, available: true, recurrences: rows });
    }

    if (!available) {
      return badRequest(res, needsMigrationMessage(MIGRATION));
    }
    const body = readBody(req);

    if (req.method === 'POST' && body.action === 'create') {
      const {
        service_id, professional_id, customer_name, customer_phone,
        frequency, occurrences, start_date, start_time, payment_method,
      } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(service_id || ''))) {
        return badRequest(res, 'Serviço inválido');
      }
      if (professional_id && !/^[0-9a-f-]{36}$/i.test(String(professional_id))) {
        return badRequest(res, 'Profissional inválida');
      }
      const name = String(customer_name || '').trim();
      if (name.length < 2) return badRequest(res, 'Informe o nome da cliente');
      const phone = String(customer_phone || '').replace(/\D/g, '');
      if (phone.length < 10 || phone.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use DDD + número');
      }
      if (!['weekly', 'biweekly', 'monthly'].includes(frequency)) {
        return badRequest(res, 'Frequência inválida');
      }
      const total = Number(occurrences);
      if (!Number.isInteger(total) || total < 2 || total > 52) {
        return badRequest(res, 'Número de ocorrências inválido (2 a 52)');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start_date || ''))) {
        return badRequest(res, 'Data inicial inválida');
      }
      if (!/^\d{2}:\d{2}$/.test(String(start_time || ''))) {
        return badRequest(res, 'Horário inválido');
      }
      if (!['pix', 'card'].includes(payment_method)) {
        return badRequest(res, 'Forma de pagamento inválida');
      }
      // Antecedência mínima de 2h para a primeira sessão (mesma regra do
      // fluxo público, validada no fuso de Brasília).
      const tooSoon = await sql(
        `SELECT CASE WHEN $1::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date
                      AND $2::time <= ((now() AT TIME ZONE 'America/Sao_Paulo')::time + interval '2 hours')
                     THEN true ELSE false END AS too_soon`,
        [start_date, start_time],
      );
      if (tooSoon[0]?.too_soon) {
        return badRequest(res, 'A primeira sessão precisa de pelo menos 2h de antecedência');
      }

      const start = new Date(`${start_date}T12:00:00`);
      if (Number.isNaN(start.getTime())) return badRequest(res, 'Data inicial inválida');
      const dates: string[] = [];
      for (let i = 0; i < total; i++) {
        const d =
          frequency === 'weekly'
            ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 7)
            : frequency === 'biweekly'
              ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 14)
              : addMonthsClamped(start, i);
        dates.push(toISODateLocal(d));
      }

      const recurrenceRows = await sql(
        `INSERT INTO public.recurrences
           (service_id, professional_id, customer_name, customer_phone,
            payment_method, frequency, occurrences, start_date, start_time)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::int, $8::date, $9::time)
         RETURNING id`,
        [
          service_id,
          professional_id || null,
          name,
          phone,
          payment_method,
          frequency,
          total,
          start_date,
          start_time,
        ],
      );
      const recurrenceId = recurrenceRows[0]?.id;
      if (!recurrenceId) throw new Error('Não foi possível criar a série');

      const holdMinutes = Number(process.env.PENDING_HOLD_MINUTES || 30) || 30;
      const withDeposit = await depositConfigAvailable();
      const created: { booking_id: string; date: string; time: string }[] = [];
      const skipped: { date: string; reason: string }[] = [];
      for (const date of dates) {
        try {
          const rows = withDeposit
            ? await sql(
                'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid, $10::text) AS result',
                [service_id, date, start_time, name, phone, '', payment_method, holdMinutes, professional_id || null, 'deposit'],
              )
            : await sql(
                'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid) AS result',
                [service_id, date, start_time, name, phone, '', payment_method, holdMinutes, professional_id || null],
              );
          const booking = rows[0]?.result;
          if (!booking?.booking_id) throw new Error('Não foi possível reservar o horário');
          // A reserva da ocorrência só libera 24h antes do atendimento
          // (não em 30 min como no fluxo avulso).
          await sql(
            `UPDATE public.bookings
                SET recurrence_id = $1::uuid,
                    expires_at = (booking_date::date + start_time::time - interval '24 hours')
              WHERE id = $2::uuid`,
            [recurrenceId, booking.booking_id],
          );
          created.push({ booking_id: booking.booking_id, date, time: start_time });
        } catch (err: any) {
          skipped.push({ date, reason: err?.message || 'Horário indisponível' });
        }
      }
      if (created.length === 0) {
        await sql('DELETE FROM public.recurrences WHERE id = $1::uuid', [recurrenceId]);
        return badRequest(
          res,
          `Nenhuma ocorrência pôde ser criada. ${skipped[0]?.date || ''}: ${skipped[0]?.reason || ''}`,
        );
      }
      return json(res, 200, {
        success: true,
        recurrence_id: recurrenceId,
        created,
        skipped,
      });
    }

    if (req.method === 'POST' && body.action === 'cancel') {
      const { recurrence_id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(recurrence_id || ''))) {
        return badRequest(res, 'Série inválida');
      }
      const updated = await sql(
        `UPDATE public.recurrences SET status = 'cancelled', updated_at = now()
          WHERE id = $1::uuid AND status = 'active' RETURNING id`,
        [recurrence_id],
      );
      if (!updated[0]?.id) {
        return badRequest(res, 'Série não encontrada ou já cancelada');
      }
      // Cancela só as ocorrências pendentes futuras; as confirmadas (sinal
      // pago) ficam — a admin cancela uma a uma na aba Agenda se precisar.
      const cancelled = await sql(
        `UPDATE public.bookings
            SET status = 'cancelled', cancelled_at = now(),
                cancel_reason = 'recorrencia_cancelada'
          WHERE recurrence_id = $1::uuid
            AND status = 'pending'
            AND booking_date >= CURRENT_DATE
          RETURNING id`,
        [recurrence_id],
      );
      return json(res, 200, { success: true, cancelled: cancelled.length });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nas recorrências' });
  }
}

// Comissão da profissional quando um agendamento é concluído: % do valor
// cheio do serviço (não do sinal), conforme commission_rate_percent da
// profissional. Só gera quando a taxa é > 0. Best-effort, nunca falha a
// ação do admin. Exige db/migrations/2026-12-07-financeiro-completo.sql.
async function recordCommission(bookingId: string): Promise<void> {
  try {
    if (!(await tableExists('commissions'))) return;
    if (!(await columnExists('professionals', 'commission_rate_percent'))) return;
    const rows = await sql(
      `SELECT b.professional_id, s.price_cents, p.commission_rate_percent
         FROM public.bookings b
         JOIN public.services s ON s.id = b.service_id
         JOIN public.professionals p ON p.id = b.professional_id
        WHERE b.id = $1::uuid AND b.status = 'completed'`,
      [bookingId],
    );
    const row = rows[0];
    if (!row) return;
    const rate = Number(row.commission_rate_percent);
    if (!Number.isFinite(rate) || rate <= 0) return;
    const amount = Math.round((Number(row.price_cents) * rate) / 100);
    await sql(
      `INSERT INTO public.commissions (professional_id, booking_id, rate_percent, amount_cents)
       VALUES ($1::uuid, $2::uuid, $3::numeric, $4::int)
       ON CONFLICT (booking_id) DO NOTHING`,
      [row.professional_id, bookingId, rate, amount],
    );
  } catch {
    /* best-effort */
  }
}

// ---------------------------------------------------------------------------
// /api/admin/finance — financeiro completo: caixa, comissões, fechamento.
// GET  ?view=summary&from=YYYY-MM-DD&to=YYYY-MM-DD
// GET  ?view=movements&from=...&to=... -> movimentações de caixa
// GET  ?view=commissions&from=...&to=... -> comissões (por data do agendamento)
// GET  ?view=closures -> fechamentos de caixa
// POST { action: 'movement', kind, category, description?, amount_cents,
//        movement_date?, payment_method?, professional_id?, booking_id? }
// POST { action: 'movement-delete', id }
// POST { action: 'commission-pay', id } / { action: 'commission-unpay', id }
// POST { action: 'closure', start_date, end_date, counted_cents, note? }
// Exige db/migrations/2026-12-07-financeiro-completo.sql.
// ---------------------------------------------------------------------------
async function handleFinance(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-financeiro-completo.sql';

  try {
    const available = await tableExists('cash_movements');
    if (req.method === 'GET') {
      const view = String(req.query.view || 'summary');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          summary: null,
          movements: [],
          commissions: [],
          closures: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      const from = String(req.query.from || '');
      const to = String(req.query.to || '');
      const validRange =
        /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;

      if (view === 'movements') {
        if (!validRange) return badRequest(res, 'Período inválido');
        const rows = await sql`
          SELECT m.*, p.name AS professional_name
          FROM public.cash_movements m
          LEFT JOIN public.professionals p ON p.id = m.professional_id
          WHERE m.movement_date >= ${from}::date AND m.movement_date <= ${to}::date
          ORDER BY m.movement_date DESC, m.created_at DESC
          LIMIT 500
        `;
        return json(res, 200, { success: true, available: true, movements: rows });
      }
      if (view === 'commissions') {
        if (!validRange) return badRequest(res, 'Período inválido');
        const rows = await sql`
          SELECT c.*, p.name AS professional_name,
                 b.booking_date, b.customer_name, s.name AS service_name
          FROM public.commissions c
          JOIN public.professionals p ON p.id = c.professional_id
          JOIN public.bookings b ON b.id = c.booking_id
          JOIN public.services s ON s.id = b.service_id
          WHERE b.booking_date >= ${from}::date AND b.booking_date <= ${to}::date
          ORDER BY b.booking_date DESC
          LIMIT 500
        `;
        return json(res, 200, { success: true, available: true, commissions: rows });
      }
      if (view === 'closures') {
        const rows = await sql`
          SELECT * FROM public.cash_closures ORDER BY created_at DESC LIMIT 50
        `;
        return json(res, 200, { success: true, available: true, closures: rows });
      }
      // summary (padrão)
      if (!validRange) return badRequest(res, 'Período inválido');
      const totals = await sql`
        SELECT
          COALESCE(SUM(CASE WHEN kind = 'in' THEN amount_cents ELSE 0 END), 0)::int AS total_in,
          COALESCE(SUM(CASE WHEN kind = 'out' THEN amount_cents ELSE 0 END), 0)::int AS total_out
        FROM public.cash_movements
        WHERE movement_date >= ${from}::date AND movement_date <= ${to}::date
      `;
      const byCategory = await sql`
        SELECT kind, category, COALESCE(SUM(amount_cents), 0)::int AS total
        FROM public.cash_movements
        WHERE movement_date >= ${from}::date AND movement_date <= ${to}::date
        GROUP BY kind, category
        ORDER BY total DESC
      `;
      const byMethod = await sql`
        SELECT payment_method, COALESCE(SUM(amount_cents), 0)::int AS total
        FROM public.cash_movements
        WHERE movement_date >= ${from}::date AND movement_date <= ${to}::date
        GROUP BY payment_method
      `;
      const signals = await sql`
        SELECT COALESCE(SUM(deposit_amount_cents), 0)::int AS total
        FROM public.bookings
        WHERE deposit_status = 'paid'
          AND booking_date >= ${from}::date AND booking_date <= ${to}::date
      `;
      const toReceive = await sql`
        SELECT COALESCE(SUM(s.price_cents - b.deposit_amount_cents), 0)::int AS total
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        WHERE b.status = 'confirmed' AND b.deposit_status = 'paid'
          AND b.booking_date >= ${from}::date AND b.booking_date <= ${to}::date
      `;
      const pendingCommissions = await sql`
        SELECT COALESCE(SUM(c.amount_cents), 0)::int AS total
        FROM public.commissions c
        JOIN public.bookings b ON b.id = c.booking_id
        WHERE c.status = 'pending'
          AND b.booking_date >= ${from}::date AND b.booking_date <= ${to}::date
      `;
      return json(res, 200, {
        success: true,
        available: true,
        summary: {
          total_in: totals[0]?.total_in ?? 0,
          total_out: totals[0]?.total_out ?? 0,
          balance: (totals[0]?.total_in ?? 0) - (totals[0]?.total_out ?? 0),
          by_category: byCategory,
          by_method: byMethod,
          signals_received: signals[0]?.total ?? 0,
          to_receive_at_studio: toReceive[0]?.total ?? 0,
          pending_commissions: pendingCommissions[0]?.total ?? 0,
        },
      });
    }

    if (!available) {
      return badRequest(res, needsMigrationMessage(MIGRATION));
    }
    const body = readBody(req);

    if (req.method === 'POST' && body.action === 'movement') {
      const { kind, category, description, amount_cents, movement_date, payment_method, professional_id, booking_id } = body;
      if (!['in', 'out'].includes(kind)) return badRequest(res, 'Tipo inválido (entrada ou saída)');
      if (!String(category || '').trim()) return badRequest(res, 'Informe a categoria');
      if (!Number.isInteger(amount_cents) || amount_cents <= 0) {
        return badRequest(res, 'Valor inválido (em centavos)');
      }
      if (movement_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(movement_date))) {
        return badRequest(res, 'Data inválida');
      }
      if (payment_method && !['pix', 'card', 'cash'].includes(payment_method)) {
        return badRequest(res, 'Forma de pagamento inválida');
      }
      if (professional_id && !/^[0-9a-f-]{36}$/i.test(String(professional_id))) {
        return badRequest(res, 'Profissional inválida');
      }
      if (booking_id && !/^[0-9a-f-]{36}$/i.test(String(booking_id))) {
        return badRequest(res, 'Agendamento inválido');
      }
      const rows = await sql(
        `INSERT INTO public.cash_movements
           (kind, category, description, amount_cents, movement_date, payment_method, professional_id, booking_id)
         VALUES ($1, $2, $3, $4::int, $5::date, $6, $7::uuid, $8::uuid)
         RETURNING id`,
        [
          kind,
          String(category).trim(),
          description ? String(description).trim() : null,
          amount_cents,
          movement_date || new Date().toISOString().slice(0, 10),
          payment_method || 'cash',
          professional_id || null,
          booking_id || null,
        ],
      );
      return json(res, 200, { success: true, id: rows[0]?.id });
    }

    if (req.method === 'POST' && body.action === 'movement-delete') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Movimentação inválida');
      }
      await sql('DELETE FROM public.cash_movements WHERE id = $1::uuid', [id]);
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && (body.action === 'commission-pay' || body.action === 'commission-unpay')) {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Comissão inválida');
      }
      if (body.action === 'commission-pay') {
        await sql(
          `UPDATE public.commissions SET status = 'paid', paid_at = now() WHERE id = $1::uuid`,
          [id],
        );
      } else {
        await sql(
          `UPDATE public.commissions SET status = 'pending', paid_at = NULL WHERE id = $1::uuid`,
          [id],
        );
      }
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'closure') {
      const { start_date, end_date, counted_cents, note } = body;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start_date || ''))) {
        return badRequest(res, 'Data inicial inválida');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(end_date || ''))) {
        return badRequest(res, 'Data final inválida');
      }
      if (start_date > end_date) return badRequest(res, 'Data inicial maior que a final');
      if (!Number.isInteger(counted_cents) || counted_cents < 0) {
        return badRequest(res, 'Valor contado inválido');
      }
      const totals = await sql`
        SELECT
          COALESCE(SUM(CASE WHEN kind = 'in' THEN amount_cents ELSE 0 END), 0)::int AS total_in,
          COALESCE(SUM(CASE WHEN kind = 'out' THEN amount_cents ELSE 0 END), 0)::int AS total_out
        FROM public.cash_movements
        WHERE movement_date >= ${start_date}::date AND movement_date <= ${end_date}::date
      `;
      const expected = (totals[0]?.total_in ?? 0) - (totals[0]?.total_out ?? 0);
      const rows = await sql(
        `INSERT INTO public.cash_closures
           (start_date, end_date, expected_cents, counted_cents, difference_cents, note)
         VALUES ($1::date, $2::date, $3::int, $4::int, $5::int, $6)
         RETURNING id`,
        [start_date, end_date, expected, counted_cents, counted_cents - expected, note ? String(note).trim() : null],
      );
      return json(res, 200, {
        success: true,
        id: rows[0]?.id,
        expected_cents: expected,
        difference_cents: counted_cents - expected,
      });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro no financeiro' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/clients — bloqueio de cliente, faltosos e perdidos (exige login).
// GET  ?view=blocked -> clientes bloqueados
// GET  ?view=noshow&days=30 -> faltas (status 'no_show') nos últimos N dias,
//      agrupadas por cliente
// GET  ?view=lost&days=60 -> clientes sem agendamento há mais de N dias e
//      sem agendamento futuro (para reengajar no WhatsApp)
// GET  ?view=list -> clientes cadastradas (tabela clients, via importação CSV)
// POST { action: 'block', customer_phone, customer_name, reason? }
// POST { action: 'unblock', id }
// POST { action: 'import', clients: [{ name, phone, email, birthday,
//      status, total_bookings, registered_at }] } -> importa em lote,
//      pulando telefones já cadastrados
// O bloqueio só trava o fluxo público (create-booking-*); a admin continua
// podendo agendar para a cliente.
// Exige db/migrations/2026-12-07-clientes-bloqueio-qr.sql (só o bloqueio;
// faltosos e perdidos são calculados de bookings e funcionam sem o SQL).
// ---------------------------------------------------------------------------
async function handleClients(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;
  const MIGRATION = 'db/migrations/2026-12-07-clientes-bloqueio-qr.sql';

  try {
    if (req.method === 'GET') {
      const view = String(req.query.view || 'blocked');
      const days = Math.min(
        Math.max(Number(req.query.days) || 60, 7),
        365,
      );
      if (view === 'noshow') {
        const rows = await sql`
          SELECT b.customer_phone, MAX(b.customer_name) AS customer_name,
                 COUNT(*)::int AS total, MAX(b.booking_date) AS last_date,
                 MAX(s.name) AS last_service
          FROM public.bookings b
          JOIN public.services s ON s.id = b.service_id
          WHERE b.status = 'no_show'
            AND b.booking_date >= CURRENT_DATE - ${days}::int * interval '1 day'
          GROUP BY b.customer_phone
          ORDER BY total DESC, last_date DESC
          LIMIT 100
        `;
        return json(res, 200, { success: true, available: true, noshow: rows });
      }
      if (view === 'lost') {
        const rows = await sql`
          WITH last_booking AS (
            SELECT DISTINCT ON (customer_phone)
                   customer_phone, customer_name, booking_date AS last_date, service_id
            FROM public.bookings
            ORDER BY customer_phone, booking_date DESC, created_at DESC
          )
          SELECT lb.customer_phone, lb.customer_name, lb.last_date,
                 s.name AS last_service,
                 (SELECT COUNT(*)::int FROM public.bookings b WHERE b.customer_phone = lb.customer_phone) AS total_bookings
          FROM last_booking lb
          JOIN public.services s ON s.id = lb.service_id
          WHERE lb.last_date < CURRENT_DATE - ${days}::int * interval '1 day'
            AND NOT EXISTS (
              SELECT 1 FROM public.bookings b2
              WHERE b2.customer_phone = lb.customer_phone
                AND b2.booking_date >= CURRENT_DATE
                AND b2.status IN ('pending', 'confirmed')
            )
          ORDER BY lb.last_date ASC
          LIMIT 100
        `;
        return json(res, 200, { success: true, available: true, lost: rows });
      }
      if (view === 'list') {
        // Clientes cadastradas (tabela clients, via importação CSV).
        const available = await tableExists('clients');
        if (!available) {
          return json(res, 200, {
            success: true,
            available: false,
            clients: [],
            error: needsMigrationMessage('db/migrations/2026-12-08-clients.sql'),
          });
        }
        const rows = await sql`
          SELECT id, name, phone, email, birthday, status, total_bookings,
                 source, created_at
          FROM public.clients
          ORDER BY name ASC
          LIMIT 500
        `;
        return json(res, 200, { success: true, available: true, clients: rows });
      }
      // blocked (padrão)
      const available = await tableExists('blocked_clients');
      if (!available) {
        return json(res, 200, {
          success: true,
          available: false,
          blocked: [],
          error: needsMigrationMessage(MIGRATION),
        });
      }
      const rows = await sql`
        SELECT * FROM public.blocked_clients ORDER BY blocked_at DESC LIMIT 200
      `;
      return json(res, 200, { success: true, available: true, blocked: rows });
    }

    const body = readBody(req);
    // POST action=create — cadastro manual de cliente (aba Clientes ›
    // Adicionar cliente). A tabela clients não tem CPF, endereço nem
    // observações — esses campos não existem no formulário.
    if (req.method === 'POST' && body.action === 'create') {
      if (!(await tableExists('clients'))) {
        return badRequest(res, needsMigrationMessage('db/migrations/2026-12-08-clients.sql'));
      }
      const name = String(body.name || '').trim();
      let phone = String(body.phone || '').replace(/\D/g, '');
      if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);
      if (phone.length > 11 && phone.startsWith('0')) phone = phone.slice(1);
      const email = String(body.email || '').trim() || null;
      const birthday = /^\d{4}-\d{2}-\d{2}$/.test(String(body.birthday || '')) ? String(body.birthday) : null;
      if (name.length < 2) return badRequest(res, 'Informe o nome da cliente');
      if (phone.length < 10 || phone.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use só números com DDD');
      }
      const rows = (await sql(
        `INSERT INTO public.clients (name, phone, email, birthday, status, total_bookings, source)
         VALUES ($1, $2, $3, $4::date, 'Ativo', 0, 'manual')
         ON CONFLICT DO NOTHING RETURNING id`,
        [name, phone, email, birthday],
      )) as any[];
      if (!rows[0]?.id) return json(res, 200, { success: true, duplicate: true });
      return json(res, 200, { success: true, id: rows[0].id });
    }

    if (req.method === 'POST' && body.action === 'block') {
      const phone = String(body.customer_phone || '').replace(/\D/g, '');
      const name = String(body.customer_name || '').trim();
      if (phone.length < 10 || phone.length > 11) {
        return badRequest(res, 'WhatsApp inválido — use DDD + número');
      }
      if (name.length < 2) return badRequest(res, 'Informe o nome da cliente');
      if (!(await tableExists('blocked_clients'))) {
        return badRequest(res, needsMigrationMessage(MIGRATION));
      }
      await sql(
        `INSERT INTO public.blocked_clients (customer_phone, customer_name, reason)
         VALUES ($1, $2, $3)
         ON CONFLICT (customer_phone) DO UPDATE
           SET customer_name = EXCLUDED.customer_name, reason = EXCLUDED.reason`,
        [phone, name, body.reason ? String(body.reason).trim() : null],
      );
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'unblock') {
      const { id } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Bloqueio inválido');
      }
      await sql('DELETE FROM public.blocked_clients WHERE id = $1::uuid', [id]);
      return json(res, 200, { success: true });
    }

    if (req.method === 'POST' && body.action === 'import') {
      // Importação em lote de clientes (CSV do Agenda Ágil, já parseado no
      // frontend). Telefones duplicados são pulados; inválidos são listados.
      // Exige db/migrations/2026-12-08-clients.sql.
      const MIGRATION_CLIENTS = 'db/migrations/2026-12-08-clients.sql';
      if (!(await tableExists('clients'))) {
        return badRequest(res, needsMigrationMessage(MIGRATION_CLIENTS));
      }
      const input = Array.isArray(body.clients) ? body.clients : [];
      if (input.length === 0) return badRequest(res, 'Nenhuma cliente para importar');
      if (input.length > 2000) {
        return badRequest(res, 'Arquivo muito grande — no máximo 2000 clientes por vez');
      }
      const invalid: { line: number; reason: string }[] = [];
      const valid: {
        name: string;
        phone: string;
        email: string | null;
        birthday: string | null;
        status: string;
        total_bookings: number;
        created_at: string;
      }[] = [];
      input.forEach((c: any, idx: number) => {
        // Linha no arquivo (1 = cabeçalho).
        const line = idx + 2;
        const name = String(c?.name || '').trim();
        let digits = String(c?.phone || '').replace(/\D/g, '');
        if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
        if (digits.length > 11 && digits.startsWith('0')) digits = digits.slice(1);
        if (name.length < 2) {
          invalid.push({ line, reason: 'sem nome' });
          return;
        }
        if (digits.length < 10 || digits.length > 11) {
          invalid.push({ line, reason: 'telefone inválido' });
          return;
        }
        const birthday = /^\d{4}-\d{2}-\d{2}$/.test(String(c?.birthday || '')) ? String(c.birthday) : null;
        const registered = /^\d{4}-\d{2}-\d{2}$/.test(String(c?.registered_at || ''))
          ? String(c.registered_at)
          : null;
        const total = Number.parseInt(String(c?.total_bookings ?? '0'), 10);
        valid.push({
          name,
          phone: digits,
          email: String(c?.email || '').trim() || null,
          birthday,
          status: String(c?.status || '').trim() || 'Ativo',
          total_bookings: Number.isFinite(total) && total > 0 ? total : 0,
          created_at: registered ?? new Date().toISOString(),
        });
      });

      // Telefones já cadastrados são pulados (e duplicados dentro do arquivo).
      const existing = (await sql`SELECT phone FROM public.clients`) as { phone: string }[];
      const seen = new Set<string>(existing.map((r) => String(r.phone)));
      const toInsert: typeof valid = [];
      let skipped = 0;
      for (const c of valid) {
        if (seen.has(c.phone)) {
          skipped++;
          continue;
        }
        seen.add(c.phone);
        toInsert.push(c);
      }

      let inserted = 0;
      const CHUNK = 100;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const chunk = toInsert.slice(i, i + CHUNK);
        const values: unknown[] = [];
        const tuples = chunk.map((c, j) => {
          const base = j * 8;
          values.push(
            c.name,
            c.phone,
            c.email,
            c.birthday,
            c.status,
            c.total_bookings,
            'importacao_csv',
            c.created_at,
          );
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`;
        });
        // professional_id fica nulo: cliente do estúdio, não de uma profissional.
        const rows = (await sql(
          `INSERT INTO public.clients (name, phone, email, birthday, status, total_bookings, source, created_at)
           VALUES ${tuples.join(', ')}
           ON CONFLICT DO NOTHING
           RETURNING id`,
          values,
        )) as { id: string }[];
        inserted += rows.length;
      }
      return json(res, 200, { success: true, inserted, skipped, invalid });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro nos clientes' });
  }
}

// ---------------------------------------------------------------------------
// Roteador — 1 função para todos os endpoints admin.
// ---------------------------------------------------------------------------
const HANDLERS: Record<string, (req: VercelRequest, res: VercelResponse) => Promise<unknown>> = {
  login: handleLogin,
  logout: handleLogout,
  session: handleSession,
  bookings: handleBookings,
  services: handleServices,
  professionals: handleProfessionals,
  'business-hours': handleBusinessHours,
  reminders: handleReminders,
  packages: handlePackages,
  stock: handleStock,
  anamnese: handleAnamnese,
  recurrences: handleRecurrences,
  finance: handleFinance,
  clients: handleClients,
  payments: handlePayments,
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const resource = String(req.query.resource || '');
  const fn = HANDLERS[resource];
  if (!fn) {
    return json(res, 404, { success: false, error: 'Recurso admin desconhecido' });
  }
  return fn(req, res);
}
