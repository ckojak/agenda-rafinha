// ============================================================================
// POST /api/mercadopago-webhook
// Confirma o pagamento do sinal e trava o horário automaticamente.
// Adaptado de mercadopago-webhook (Premier Pass).
//
// Regras de segurança (iguais às do Premier Pass):
//   1. Valida a assinatura x-signature com HMAC-SHA256 usando o segredo do
//      webhook (RAFINHA_MERCADOPAGO_WEBHOOK_SECRET). Sem o segredo
//      configurado, registra um alerta bem visível e segue — porque o dado
//      que importa NÃO vem do corpo da notificação: logo abaixo buscamos o
//      pagamento direto na API do Mercado Pago com o nosso access token.
//      Mesmo sem assinatura, ninguém forja "agendamento pago": teria que
//      existir um pagamento real e aprovado apontando para a reserva.
//   2. CONFERE O VALOR: pagamento aprovado com valor menor que o sinal
//      esperado é rejeitado como underpaid (fraude) e NÃO confirma nada.
//      Aceita valor igual ou maior (folga de 1 centavo para arredondamento).
//   3. Tudo é registrado em webhook_logs (auditoria).
//
// Mapeamento de status (pagamento -> agendamento):
//   approved              -> confirmed (sinal pago, horário travado)
//   pending / in_process  -> continua pending (aguardando)
//   rejected / cancelled  -> cancelled (horário liberado de novo)
//   refunded / charged_back -> cancelled + sinal marcado como refunded
//
// Caso de borda — pagamento aprovado DEPOIS da expiração da reserva:
//   o horário pode já ter sido ocupado por outra cliente. Nesse caso o
//   webhook verifica se o horário ainda está livre: se estiver, confirma
//   normalmente e anota no admin_notes; se estiver ocupado, mantém a reserva
//   como 'expired', marca o sinal como pago e anota 'PAGO APÓS EXPIRAR —
//   REMARCAR OU ESTORNAR' para a admin resolver (não confirma por cima de
//   outra cliente).
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { json, methodNotAllowed, readBody } from './_lib/http.js';
import { getMpAccessToken, mpFetch, verifyWebhookSignature } from './_lib/mp.js';
import { getAllSellerConnections, mpFetchAs } from './_lib/mp-seller.js';

const logStep = (step: string, details?: unknown) => {
  console.log(`[MP-WEBHOOK] ${step}${details ? `: ${JSON.stringify(details)}` : ''}`);
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  try {
    const xSignature = req.headers['x-signature'] as string | null;
    const xRequestId = req.headers['x-request-id'] as string | null;
    const body = readBody(req);
    logStep('Webhook recebido', { type: body.type, action: body.action, data_id: body.data?.id });

    const { type, data } = body;
    if (type !== 'payment') {
      return json(res, 200, { received: true });
    }
    const paymentId = data?.id;
    if (!paymentId) throw new Error('Payment ID não encontrado');
    const paymentIdStr = String(paymentId);

    const accessToken = getMpAccessToken();
    const webhookSecret = process.env.RAFINHA_MERCADOPAGO_WEBHOOK_SECRET;
    const isSandbox = accessToken.startsWith('TEST-');

    if (webhookSecret) {
      const dataId = body.data?.id?.toString() || '';
      const isValid = verifyWebhookSignature(xSignature, xRequestId, dataId, webhookSecret);
      if (!isValid) {
        logStep('ALERTA DE SEGURANÇA: Assinatura de webhook inválida - REJEITADO');
        return json(res, 401, { error: 'Assinatura inválida' });
      }
    } else {
      logStep('*** ATENCAO CONFIGURACAO *** RAFINHA_MERCADOPAGO_WEBHOOK_SECRET ausente: ' +
        'verificacao de assinatura DESLIGADA. Cadastre o secret na Vercel.');
    }

    // O dado que vale é o da API do Mercado Pago — nunca o corpo da notificação.
    // Split POR PROFISSIONAL — o pagamento pode estar na conta de qualquer
    // profissional (criado com o token dela) ou na conta do administrador
    // (fluxo antigo). Tenta o token de cada vendedora conectada e cai para
    // o do administrador se nenhuma achar.
    let payment: any = null;
    const sellerConns = await getAllSellerConnections();
    for (const conn of sellerConns) {
      try {
        payment = await mpFetchAs(conn.access_token, `/v1/payments/${paymentId}`);
        if (payment) break;
      } catch (sellerErr) {
        logStep('Pagamento não encontrado com o token de uma vendedora — tentando a próxima', {
          seller: conn.seller_nickname ?? conn.seller_id,
          error: String(sellerErr),
        });
      }
    }
    if (!payment) {
      payment = await mpFetch(`/v1/payments/${paymentId}`);
    }
    logStep('Detalhes do pagamento', {
      id: payment.id,
      status: payment.status,
      status_detail: payment.status_detail,
      external_reference: payment.external_reference,
      transaction_amount: payment.transaction_amount,
      payment_method_id: payment.payment_method_id,
      live_mode: payment.live_mode,
    });

    const bookingId = payment.external_reference;
    if (!bookingId) {
      return json(res, 200, { received: true });
    }

    const bookingRows = await sql(
      'SELECT * FROM public.bookings WHERE id = $1::uuid',
      [bookingId],
    );
    const booking = bookingRows[0];
    if (!booking) throw new Error('Agendamento não encontrado');

    // --- CONFERÊNCIA DE VALOR: pagamento a menor NÃO confirma o horário ---
    // O valor esperado é o total a pagar agora: sinal + taxa de serviço.
    // A taxa vive em bookings.fee_amount_cents (0 enquanto a coluna não
    // existir — ver db/migrations/2026-12-07-policy-fee.sql).
    if (payment.status === 'approved') {
      const valorPago = Number(payment.transaction_amount || 0);
      const valorEsperado =
        (Number(booking.deposit_amount_cents || 0) + Number(booking.fee_amount_cents || 0)) / 100;
      if (valorPago + 0.01 < valorEsperado) {
        logStep('ALERTA DE SEGURANÇA: valor pago menor que o total esperado (sinal + taxa) - NÃO confirmando', {
          bookingId, valorPago, valorEsperado, paymentId: paymentIdStr,
        });
        try {
          await sql(
            `INSERT INTO public.webhook_logs
               (payment_id, booking_id, payment_status, event_type, amount_cents, payer_email, is_sandbox, details)
             VALUES ($1, $2::uuid, 'underpaid_rejeitado', $3, $4::int, $5, $6, $7::jsonb)`,
            [
              paymentIdStr, booking.id, type,
              Math.round(valorPago * 100),
              payment.payer?.email ?? booking.customer_email,
              isSandbox,
              JSON.stringify({ motivo: 'valor pago menor que o sinal', valorPago, valorEsperado }),
            ],
          );
          await sql(
            "UPDATE public.payments SET status = 'underpaid' WHERE booking_id = $1::uuid",
            [booking.id],
          );
        } catch { /* log é best-effort */ }
        return json(res, 200, { received: true, ignored: 'valor_divergente' });
      }
    }

    // --- Log da notificação (auditoria) --------------------------------------
    try {
      await sql(
        `INSERT INTO public.webhook_logs
           (payment_id, booking_id, payment_status, event_type, amount_cents, payer_email, is_sandbox, details)
         VALUES ($1, $2::uuid, $3, $4, $5::int, $6, $7, $8::jsonb)`,
        [
          paymentIdStr, booking.id, payment.status, type,
          Math.round(Number(payment.transaction_amount || 0) * 100),
          payment.payer?.email ?? booking.customer_email,
          isSandbox,
          JSON.stringify({
            status_detail: payment.status_detail,
            payment_method_id: payment.payment_method_id,
            payment_type_id: payment.payment_type_id,
            live_mode: payment.live_mode,
          }),
        ],
      );
    } catch (logError) {
      logStep('Falha ao registrar webhook_log', { error: String(logError) });
    }

    // --- Atualiza o pagamento (só o que o MP devolve: bandeira + últimos 4) ---
    const paymentStatusMap: Record<string, string> = {
      approved: 'approved',
      pending: 'pending',
      in_process: 'pending',
      rejected: 'rejected',
      cancelled: 'cancelled',
      refunded: 'refunded',
      charged_back: 'refunded',
    };
    const mappedPaymentStatus = paymentStatusMap[payment.status] || 'pending';
    const isCard =
      payment.payment_type_id === 'credit_card' || payment.payment_type_id === 'debit_card';
    await sql(
      `UPDATE public.payments
       SET status = $2, mp_payment_id = $3,
           card_brand = COALESCE($4, card_brand),
           card_last4 = COALESCE($5, card_last4)
       WHERE booking_id = $1::uuid`,
      [
        booking.id,
        mappedPaymentStatus,
        paymentIdStr,
        isCard ? (payment.payment_method_id || null) : null,
        isCard ? (payment.card?.last_four_digits || null) : null,
      ],
    );

    // --- Atualiza o agendamento ----------------------------------------------
    // Split POR PROFISSIONAL — o sinal caiu DIRETO na conta da profissional:
    // não há repasse a fazer. Quando o pagamento é aprovado, marca o repasse
    // como feito automaticamente (payout_status='repassado' + data), para não
    // ficar "A repassar" nem gerar dúvida de "não caiu". No fluxo antigo
    // (fallback) o sinal cai na conta do administrador e o repasse
    // continua manual no Financeiro.
    let isSplit = false;
    try {
      const payRows = await sql(
        'SELECT raw FROM public.payments WHERE booking_id = $1::uuid',
        [booking.id],
      );
      const raw = (payRows[0] as any)?.raw;
      const mode = typeof raw === 'string' ? JSON.parse(raw)?.mode : raw?.mode;
      isSplit = mode === 'split';
    } catch {
      /* best-effort: sem o modo, não marca nada */
    }

    const previousStatus = booking.status;
    let newStatus = booking.status;
    let newDepositStatus = booking.deposit_status;
    let adminNotes: string | null = booking.admin_notes ?? null;
    let paidAt: string | null = booking.paid_at ?? null;

    if (payment.status === 'approved') {
      // Já confirmado com este mesmo pagamento? Idempotente: não faz nada.
      if (previousStatus === 'confirmed' && booking.mp_payment_id === paymentIdStr) {
        return json(res, 200, { received: true, status: 'confirmed', deduped: true });
      }
      if (previousStatus === 'pending') {
        newStatus = 'confirmed';
        newDepositStatus = 'paid';
        paidAt = payment.date_approved ?? new Date().toISOString();
      } else if (previousStatus === 'expired') {
        // Pagou depois que a reserva expirou: só confirma se o horário
        // ainda estiver livre; senão, deixa para a admin resolver.
        const conflict = await sql(
          `SELECT id FROM public.bookings
           WHERE booking_date = $1::date AND status = 'confirmed'
             AND start_time < $3::time AND end_time > $2::time
             AND id <> $4::uuid
           LIMIT 1`,
          [booking.booking_date, booking.start_time, booking.end_time, booking.id],
        );
        if (conflict.length > 0) {
          newDepositStatus = 'paid';
          adminNotes = 'PAGO APÓS EXPIRAR — horário ocupado por outra cliente. Remarcar ou estornar.';
          logStep('Pagamento aprovado após expiração com conflito de horário', { bookingId });
        } else {
          newStatus = 'confirmed';
          newDepositStatus = 'paid';
          paidAt = payment.date_approved ?? new Date().toISOString();
          adminNotes = 'Pagamento aprovado após expiração — horário revalidado (estava livre).';
        }
      }
      // Se já estava cancelado pela admin, não ressuscita: só registra o pago.
      if (previousStatus === 'cancelled') {
        newDepositStatus = 'paid';
        adminNotes = 'PAGO APÓS CANCELAMENTO — verificar com a cliente (remarcar ou estornar).';
      }
    } else if (payment.status === 'pending' || payment.status === 'in_process') {
      // Continua aguardando — não muda nada.
    } else if (payment.status === 'rejected' || payment.status === 'cancelled') {
      if (previousStatus === 'pending') {
        newStatus = 'cancelled';
      }
    } else if (payment.status === 'refunded' || payment.status === 'charged_back') {
      if (previousStatus === 'confirmed' || previousStatus === 'pending') {
        newStatus = 'cancelled';
        newDepositStatus = 'refunded';
      }
    }

    if (newStatus !== previousStatus || newDepositStatus !== booking.deposit_status) {
      const cancelFields =
        newStatus === 'cancelled' && previousStatus !== 'cancelled'
          ? `, cancelled_at = now(), cancel_reason = 'mp_${payment.status}'`
          : '';
      // Pagamento aprovado no split = dinheiro já na conta da vendedora.
      const payoutFields =
        payment.status === 'approved' && isSplit && newDepositStatus === 'paid'
          ? `, payout_status = 'repassado', payout_date = now()`
          : '';
      await sql(
        `UPDATE public.bookings
         SET status = $2, deposit_status = $3, mp_payment_id = $4,
             paid_at = $5, admin_notes = $6 ${cancelFields} ${payoutFields}
         WHERE id = $1::uuid`,
        [bookingId, newStatus, newDepositStatus, paymentIdStr, paidAt, adminNotes],
      );
      logStep('Agendamento atualizado', { bookingId, previousStatus, newStatus, newDepositStatus });
    }

    return json(res, 200, { received: true, status: newStatus });
  } catch (error: any) {
    const errorMessage = error instanceof Error ? error.message : 'Erro desconhecido';
    logStep('Erro geral', { message: errorMessage });
    return json(res, 500, { error: errorMessage });
  }
}
