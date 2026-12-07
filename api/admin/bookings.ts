// /api/admin/bookings — agenda da administradora (exige login).
// GET  ?date=YYYY-MM-DD        -> agendamentos do dia (com nome e contato)
// GET  ?month=YYYY-MM          -> agendamentos do mês (resumo financeiro)
// PATCH { id, status?, deposit_status?, admin_notes?, cancel_reason? }
//   status permitidos: confirmed | cancelled | no_show
//   (o status 'pending' só muda via pagamento/webhook ou expiração)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { badRequest, json, methodNotAllowed, readBody } from '../_lib/http.js';

function serialize(rows: any[]) {
  return rows.map((b) => ({
    ...b,
    start_time: String(b.start_time).slice(0, 5),
    end_time: String(b.end_time).slice(0, 5),
    service_name: b.service_name ?? 'Serviço',
  }));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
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
      return json(res, 200, { success: true, bookings: serialize(rows) });
    }

    if (req.method === 'PATCH') {
      const body = readBody(req);
      const { id, status, deposit_status, admin_notes, cancel_reason } = body;
      if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) {
        return badRequest(res, 'Agendamento inválido');
      }
      const allowedStatus = ['confirmed', 'cancelled', 'no_show'];
      if (status !== undefined && !allowedStatus.includes(status)) {
        return badRequest(res, 'Status inválido para alteração manual');
      }
      const allowedDeposit = ['pending', 'paid', 'refunded'];
      if (deposit_status !== undefined && !allowedDeposit.includes(deposit_status)) {
        return badRequest(res, 'Status de pagamento inválido');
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
