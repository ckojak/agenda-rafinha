// /api/admin/[resource] — roteador único do painel admin.
// Motivo: o plano Hobby da Vercel aceita no máximo 12 Serverless Functions
// por deploy. Os endpoints admin (login, logout, session, bookings,
// services, business-hours, payments) viraram 1 só função; as rotas
// continuam as mesmas para o frontend (ex.: POST /api/admin/login).
// Recursos: login | logout | session | bookings | services | business-hours | payments
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import {
  createSessionCookie,
  clearSessionCookie,
  isAuthenticated,
  requireAdmin,
  verifyAdminPassword,
} from '../_lib/auth.js';
import { badRequest, json, methodNotAllowed, readBody } from '../_lib/http.js';
import { getSellerConnection } from '../_lib/mp-seller.js';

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
    start_time: String(b.start_time).slice(0, 5),
    end_time: String(b.end_time).slice(0, 5),
    service_name: b.service_name ?? 'Serviço',
  }));
}

async function handleBookings(req: VercelRequest, res: VercelResponse) {
  if (!requireAdmin(req, res)) return;

  try {
    if (req.method === 'GET') {
      const date = String(req.query.date || '');
      const month = String(req.query.month || '');
      let rows: any[];
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        rows = await sql(
          `SELECT b.*, s.name AS service_name
           FROM public.bookings b
           JOIN public.services s ON s.id = b.service_id
           WHERE b.booking_date = $1::date
           ORDER BY b.start_time ASC`,
          [date],
        );
      } else if (/^\d{4}-\d{2}$/.test(month)) {
        rows = await sql(
          `SELECT b.*, s.name AS service_name
           FROM public.bookings b
           JOIN public.services s ON s.id = b.service_id
           WHERE to_char(b.booking_date, 'YYYY-MM') = $1
           ORDER BY b.booking_date ASC, b.start_time ASC`,
          [month],
        );
      } else {
        return badRequest(res, 'Informe ?date=AAAA-MM-DD ou ?month=AAAA-MM');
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
      await sql(
        `UPDATE public.bookings SET ${sets.join(', ')}, updated_at = now() WHERE id = $1::uuid`,
        params,
      );
      return json(res, 200, { success: true });
    }

    return methodNotAllowed(res, ['GET', 'PATCH']);
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro na agenda' });
  }
}

// ---------------------------------------------------------------------------
// /api/admin/services — CRUD de serviços (exige login).
// GET  -> todos os serviços (ativos e inativos), ordenados
// POST { name, description?, price_cents, duration_minutes, is_active?, sort_order? }
// PUT  { id, name?, description?, price_cents?, duration_minutes?, is_active?, sort_order? }
// price_cents: preço cheio em centavos (ex.: R$ 100,00 = 10000).
// ---------------------------------------------------------------------------
async function handleServices(req: VercelRequest, res: VercelResponse) {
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
    const conn = await getSellerConnection();
    const now = Date.now();
    const expiresAt = conn ? new Date(conn.expires_at).getTime() : 0;
    const connected = !!conn && Number.isFinite(expiresAt) && expiresAt > now;
    return json(res, 200, {
      success: true,
      connected,
      expiringSoon: connected && expiresAt - now < 24 * 3600 * 1000,
      sellerNickname: conn?.seller_nickname ?? null,
      sellerId: conn?.seller_id ?? null,
      expiresAt: conn?.expires_at ?? null,
      hasAdminToken: !!process.env.RAFINHA_MERCADOPAGO_ACCESS_TOKEN,
    });
  } catch {
    return json(res, 200, {
      success: true,
      connected: false,
      tableMissing: true,
      hasAdminToken: !!process.env.RAFINHA_MERCADOPAGO_ACCESS_TOKEN,
    });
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
  'business-hours': handleBusinessHours,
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
