// GET  /api/anamnese?token=<uuid>
// POST /api/anamnese { token, answers, signature_name }
//
// Anamnese digital: a cliente recebe um link (gerado no admin) e preenche
// o questionário antes do atendimento. O link é único por agendamento
// (token) e só pode ser enviado uma vez.
// Exige db/migrations/2026-12-07-pacotes-estoque-anamnese.sql.
// NÃO ocupa rota do admin: é a 12ª e última função Serverless do plano Hobby.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { tableExists } from './_lib/features.js';

const MIGRATION = 'db/migrations/2026-12-07-pacotes-estoque-anamnese.sql';

function json(res: VercelResponse, status: number, body: unknown) {
  res.status(status).setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(body));
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
}

async function loadByToken(token: string) {
  const rows = await sql(
    `SELECT r.id, r.booking_id, r.template_id, r.answers, r.signature_name, r.submitted_at,
            t.name AS template_name, t.questions AS template_questions,
            b.customer_name, b.booking_date, b.start_time,
            s.name AS service_name, p.name AS professional_name
       FROM public.anamnese_responses r
       JOIN public.anamnese_templates t ON t.id = r.template_id
       JOIN public.bookings b ON b.id = r.booking_id
       JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.professionals p ON p.id = b.professional_id
      WHERE r.token = $1::uuid`,
    [token],
  );
  return rows[0];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!(await tableExists('anamnese_responses'))) {
    return json(res, 503, {
      success: false,
      error: `Anamnese ainda não liberada. Aplique o SQL ${MIGRATION} e confirme com o Carlos.`,
    });
  }

  try {
    if (req.method === 'GET') {
      const token = String(req.query.token || '');
      if (!isUuid(token)) {
        return json(res, 400, { success: false, error: 'Link de anamnese inválido' });
      }
      const row = await loadByToken(token);
      if (!row) {
        return json(res, 404, { success: false, error: 'Link de anamnese não encontrado' });
      }
      return json(res, 200, {
        success: true,
        submitted: !!row.submitted_at,
        booking: {
          customer_name: row.customer_name,
          service_name: row.service_name,
          professional_name: row.professional_name,
          booking_date: row.booking_date,
          start_time: row.start_time,
        },
        template: { name: row.template_name, questions: row.template_questions },
        answers: row.answers ?? null,
        signature_name: row.signature_name ?? null,
        submitted_at: row.submitted_at ?? null,
      });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const { token, answers, signature_name } = body;
      if (!isUuid(token)) {
        return json(res, 400, { success: false, error: 'Link de anamnese inválido' });
      }
      if (!signature_name || !String(signature_name).trim()) {
        return json(res, 400, { success: false, error: 'Informe o nome completo (assinatura)' });
      }
      if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return json(res, 400, { success: false, error: 'Respostas inválidas' });
      }
      const row = await loadByToken(token);
      if (!row) {
        return json(res, 404, { success: false, error: 'Link de anamnese não encontrado' });
      }
      if (row.submitted_at) {
        return json(res, 409, { success: false, error: 'Esta anamnese já foi enviada' });
      }
      const questions: any[] = Array.isArray(row.template_questions)
        ? row.template_questions
        : [];
      for (const q of questions) {
        if (!q?.required) continue;
        const value = answers[q.id];
        const empty =
          value === undefined ||
          value === null ||
          (typeof value === 'string' && !value.trim());
        if (empty) {
          return json(res, 400, {
            success: false,
            error: `Responda: ${q.label || q.id}`,
          });
        }
      }
      await sql(
        `UPDATE public.anamnese_responses
            SET answers = $2::jsonb, signature_name = $3, submitted_at = now()
          WHERE id = $1::uuid AND submitted_at IS NULL`,
        [row.id, JSON.stringify(answers), String(signature_name).trim()],
      );
      return json(res, 200, { success: true });
    }

    return json(res, 405, { success: false, error: 'Método não permitido' });
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro na anamnese' });
  }
}
