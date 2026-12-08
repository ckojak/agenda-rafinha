// ============================================================================
// POST /api/create-booking-pix
// Cria o agendamento (reserva de 30 min) e gera o Pix do sinal de 50%.
// Adaptado de create-pix-payment (Premier Pass).
//
// Fluxo:
//   1. Valida os dados e cria a reserva via create_booking (trava de
//      concorrência por dia + valor do sinal calculado NO SERVIDOR).
//   2. Chama POST https://api.mercadopago.com/v1/payments com
//      payment_method_id 'pix' e devolve QR Code + copia-e-cola na hora.
//   3. Salva os dados do Pix no agendamento e na tabela payments.
//
// NÃO envia date_of_expiration (lição do Premier Pass: com esse campo o Pix
// expirava em ~60s em produção; sem ele o Mercado Pago aplica o prazo
// padrão dele). O prazo da RESERVA é outro: expires_at no agendamento
// (PENDING_HOLD_MINUTES, padrão 30) — sem pagamento até lá, o horário é
// liberado de novo.
//
// Idempotência: X-Idempotency-Key = id do agendamento. Se o frontend repetir
// a chamada com o mesmo booking_id, devolvemos o Pix já gerado em vez de
// criar outro pagamento.
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, json, methodNotAllowed, readBody, requestBaseUrl } from './_lib/http.js';
import { mpFetch } from './_lib/mp.js';
import { depositConfigAvailable } from './_lib/deposit.js';
import { cpfAvailable } from './_lib/cpf.js';
import { isValidCpf } from '../src/lib/format.js';
import { enforceBookingLimits } from './_lib/limits.js';
import { calcFeeCents, calcFullFeeCents, calcMarketplaceFeeCents } from '../src/config/fees.js';
import { getSellerAccessToken, mpFetchAs } from './_lib/mp-seller.js';

const onlyDigits = (v: string | null | undefined) => (v || '').replace(/\D/g, '');

/** WhatsApp da profissional (só dígitos, DDD + número) — best-effort: sem a coluna, null. */
async function fetchProfessionalWhatsapp(professionalId: string | null): Promise<string | null> {
  if (!professionalId) return null;
  try {
    const rows = await sql(
      'SELECT whatsapp FROM public.professionals WHERE id = $1::uuid',
      [professionalId],
    );
    const w = String((rows[0] as any)?.whatsapp || '').replace(/\D/g, '');
    return w.length >= 10 && w.length <= 11 ? w : null;
  } catch {
    return null; // coluna ainda não existe
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  let bookingId: string | null = null;

  try {
    const holdMinutes = Number(process.env.PENDING_HOLD_MINUTES || '30') || 30;
    const body = readBody(req);
    const { service_id, booking_date, start_time, professional_id } = body;
    let { customer_name, customer_phone, customer_email } = body;
    bookingId = body.booking_id || null; // retry do frontend: reutiliza a reserva
    // Tipo de pagamento: 'deposit' (só o sinal) ou 'full' (valor integral).
    // 'full' só vale se o serviço permitir (validado no create_booking,
    // depois do SQL de depósito); sem o SQL, só 'deposit' funciona.
    const paymentKind = body.payment_kind === 'full' ? 'full' : 'deposit';

    customer_name = String(customer_name || '').trim();
    customer_phone = onlyDigits(customer_phone);
    customer_email = String(customer_email || '').trim().toLowerCase() || null;
    // Profissional escolhida no fluxo (passada adiante para o create_booking;
    // sem ela, o banco usa a profissional do serviço). O pagamento usa a
    // conta Mercado Pago DELA (split por profissional); sem conexão, cai
    // no fallback (token do administrador).
    const professionalId = professional_id ? String(professional_id) : null;
    if (professionalId && !/^[0-9a-f-]{36}$/i.test(professionalId)) {
      return badRequest(res, 'Profissional inválida');
    }
    if (!customer_name) return badRequest(res, 'Informe seu nome');
    if (customer_phone.length < 10 || customer_phone.length > 11) {
      return badRequest(res, 'WhatsApp inválido — use DDD + número');
    }
    if (customer_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email)) {
      return badRequest(res, 'E-mail inválido');
    }
    // CPF da cliente (espelha o formulário da Agenda Ágil). Só é gravado
    // depois que o SQL de db/migrations/2026-12-08-cpf-cliente.sql for
    // aplicado — sem a coluna, o valor é ignorado e o agendamento segue normal.
    const customerCpf = onlyDigits(body.customer_cpf);
    if (customerCpf && !isValidCpf(customerCpf)) {
      return badRequest(res, 'CPF inválido');
    }
    if (!service_id || !booking_date || !start_time) {
      return badRequest(res, 'Serviço, data e horário são obrigatórios');
    }

    // --- 1. Reserva (ou reutiliza, em caso de retry) -------------------------
    let booking: any;
    let resolvedProfessionalId: string | null = professionalId;
    let professionalWhatsapp: string | null = null;
    if (bookingId) {
      const rows = await sql(
        `SELECT b.*, s.name AS service_name, s.price_cents AS service_price_cents
         FROM public.bookings b
         JOIN public.services s ON s.id = b.service_id
         WHERE b.id = $1::uuid`,
        [bookingId],
      );
      const data = rows[0];
      if (!data) return badRequest(res, 'Agendamento não encontrado');
      if (data.status !== 'pending') {
        return badRequest(res, 'Agendamento não está mais aguardando pagamento');
      }
      if (data.expires_at && new Date(data.expires_at) < new Date()) {
        return badRequest(res, 'O prazo da reserva expirou — escolha o horário de novo');
      }
      resolvedProfessionalId = data.professional_id || professionalId;
      // Pix já gerado? Devolve o mesmo (idempotência).
      if (data.pix_qr_code_base64 && data.pix_copy_paste) {
        const feeCents = Number(data.fee_amount_cents || 0);
        professionalWhatsapp = await fetchProfessionalWhatsapp(resolvedProfessionalId);
        return json(res, 200, {
          success: true,
          booking_id: data.id,
          pix_qr_code_base64: data.pix_qr_code_base64,
          pix_copy_paste: data.pix_copy_paste,
          deposit_amount_cents: data.deposit_amount_cents + feeCents,
          fee_amount_cents: feeCents,
          expires_at: data.expires_at,
          professional_whatsapp: professionalWhatsapp,
          reused: true,
        });
      }
      booking = {
        booking_id: data.id,
        service_name: data.service_name,
        deposit_amount_cents: data.deposit_amount_cents,
        booking_date: data.booking_date,
        start_time: String(data.start_time).slice(0, 5),
        expires_at: data.expires_at,
      };
    } else {
      // Limites de agendamento (antecedência mínima de 2h, máx. 3 futuros
      // por cliente) — validados no servidor, antes de reservar.
      await enforceBookingLimits(booking_date, start_time, customer_phone);
      // Sem o SQL de depósito, a função create_booking só tem 9 argumentos
      // (sinal de 50% fixo) — o 10º (payment_kind) ainda não existe.
      const withDeposit = await depositConfigAvailable();
      if (paymentKind === 'full' && !withDeposit) {
        return badRequest(res, 'Pagamento integral ainda não liberado — aplique o SQL de db/migrations/2026-12-07-deposit-config.sql primeiro.');
      }
      // CPF: só passa o 11º argumento quando a coluna já existe (SQL de
      // 2026-12-08-cpf-cliente.sql aplicado); sem ela, a função de 10
      // argumentos continua valendo e o CPF é ignorado.
      const withCpf = withDeposit && (await cpfAvailable());
      const rows = withCpf
        ? await sql(
            'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid, $10::text, $11::text) AS result',
            [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'pix', holdMinutes, professionalId, paymentKind, customerCpf || null],
          )
        : withDeposit
          ? await sql(
              'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid, $10::text) AS result',
              [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'pix', holdMinutes, professionalId, paymentKind],
            )
          : await sql(
              'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid) AS result',
              [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'pix', holdMinutes, professionalId],
            );
      booking = rows[0]?.result;
      if (!booking) throw new Error('Não foi possível reservar o horário');
      bookingId = booking.booking_id;
      resolvedProfessionalId = booking.professional_id || professionalId;
    }

    professionalWhatsapp = await fetchProfessionalWhatsapp(resolvedProfessionalId);

    const depositBrl = Math.round(booking.deposit_amount_cents) / 100;
    const kindLabel = paymentKind === 'full' ? 'Pagamento integral' : 'Sinal';
    // Taxa de serviço (src/config/fees.ts) — MODELO 50/50: no split a
    // cliente paga metade da taxa e a profissional absorve a outra metade;
    // no fallback (sem conexão da vendedora) a cliente paga a taxa cheia
    // e a profissional recebe o sinal inteiro. O ganho nosso (R$ 2,00) vai
    // via application_fee, só no split. A taxa é calculada DEPOIS de saber
    // o modo, porque o valor muda entre split e fallback.
    const [firstName, ...rest] = customer_name.split(' ');
    // O Mercado Pago exige um e-mail do pagador. Se a cliente não informou,
    // usamos um endereço derivado da reserva (só para identificar o pagador
    // no painel do MP — nenhum e-mail é enviado para ele).
    const payerEmail =
      customer_email || `agendamento+${String(bookingId).slice(0, 8)}@lashrafinha.com.br`;

    // --- 2. Pix no Mercado Pago ----------------------------------------------
    // Split POR PROFISSIONAL — se a profissional do agendamento conectou a
    // conta dela, o pagamento é criado com o token dela: o sinal cai na
    // conta dela e a taxa volta para a conta do administrador via
    // application_fee. Sem conexão, ou se o token for recusado (401/403),
    // usa o fluxo antigo (token do administrador) — mas a TAXA CONTINUA
    // SENDO COBRADA: o total (sinal + taxa) cai na conta do administrador
    // e o sinal é repassado depois. A cliente nunca vê erro por isso.
    // A notification_url aponta para a implantação que criou o pagamento
    // (preview ou produção), para o webhook certo confirmar.
    const baseUrl = requestBaseUrl(req);
    const notificationUrl = `${baseUrl}/api/mercadopago-webhook`;

    let seller: { token: string; sellerId: string } | null = null;
    try {
      // Split POR PROFISSIONAL: o pagamento é criado com o token da conta
      // Mercado Pago da profissional do agendamento.
      seller = await getSellerAccessToken(resolvedProfessionalId);
    } catch {
      seller = null;
    }
    let useSplit = !!seller;

    // Taxa conforme o modo (ver comentário acima).
    let feeCents = useSplit
      ? calcFeeCents(booking.deposit_amount_cents, 'pix')
      : calcFullFeeCents(booking.deposit_amount_cents, 'pix');
    let totalCents = booking.deposit_amount_cents + feeCents;
    let totalBrl = totalCents / 100;

    const pixBody: Record<string, unknown> = {
      transaction_amount: totalBrl,
      payment_method_id: 'pix',
      payer: {
        email: payerEmail,
        first_name: firstName,
        last_name: rest.join(' ') || 'Cliente',
      },
      description: `${kindLabel} — ${booking.service_name} — ${booking.booking_date} ${booking.start_time} — Lash Rhafinha Morais`,
      external_reference: bookingId,
      notification_url: notificationUrl,
      statement_descriptor: 'LASH RAFINHA',
      // date_of_expiration REMOVIDO DE PROPÓSITO: no Premier Pass descobrimos
      // que com esse campo setado (em qualquer formato testado), o PIX
      // expirava em ~60s em produção. Sem o campo, o Mercado Pago aplica o
      // prazo padrão dele para Pix. O prazo que vale aqui é o da reserva
      // (expires_at, padrão 30 min) — é ele que libera o horário.
    };
    // No split, o ganho nosso (R$ 2,00) volta via application_fee. A taxa
    // que a cliente paga (metade) já está embutida no transaction_amount.
    const marketplaceFeeCents = calcMarketplaceFeeCents('pix');
    if (useSplit && marketplaceFeeCents > 0) pixBody.application_fee = marketplaceFeeCents / 100;

    const createPix = (body: Record<string, unknown>, token?: string) =>
      (token
        ? mpFetchAs(token, '/v1/payments', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': `${bookingId}` },
            body: JSON.stringify(body),
          })
        : mpFetch('/v1/payments', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': `${bookingId}` },
            body: JSON.stringify(body),
          }));

    let mpResult: any;
    const cancelBooking = async (err: any) => {
      await sql(
        `UPDATE public.bookings
         SET status = 'cancelled', cancel_reason = $2, cancelled_at = now()
         WHERE id = $1::uuid`,
        [bookingId, `payment_error: ${err?.message || 'Erro no Mercado Pago'}`],
      );
    };
    try {
      mpResult = await createPix(pixBody, seller?.token);
    } catch (err: any) {
      if (useSplit && (err?.status === 401 || err?.status === 403)) {
        console.log('[CREATE-BOOKING-PIX] token da vendedora recusado — fallback para o fluxo antigo', { bookingId });
        useSplit = false;
        // Sem split a cliente paga a taxa cheia (e a profissional recebe o
        // sinal inteiro): recalcula o total e refaz o corpo sem application_fee.
        feeCents = calcFullFeeCents(booking.deposit_amount_cents, 'pix');
        totalCents = booking.deposit_amount_cents + feeCents;
        totalBrl = totalCents / 100;
        const fallbackBody: Record<string, unknown> = { ...pixBody, transaction_amount: totalBrl };
        delete fallbackBody.application_fee;
        try {
          mpResult = await createPix(fallbackBody);
        } catch (fallbackErr: any) {
          await cancelBooking(fallbackErr);
          throw fallbackErr;
        }
      } else {
        await cancelBooking(err);
        throw err;
      }
    }

    const pixData = mpResult.point_of_interaction?.transaction_data;
    if (!pixData) {
      await sql(
        `UPDATE public.bookings
         SET status = 'cancelled', cancel_reason = 'payment_error: MP não retornou dados Pix', cancelled_at = now()
         WHERE id = $1::uuid`,
        [bookingId],
      );
      throw new Error('Mercado Pago não retornou dados Pix');
    }

    // --- 3. Salva os dados do Pix --------------------------------------------
    await sql(
      `UPDATE public.bookings
       SET mp_payment_id = $2, pix_qr_code = $3, pix_qr_code_base64 = $4, pix_copy_paste = $5
       WHERE id = $1::uuid`,
      [bookingId, String(mpResult.id), pixData.qr_code, pixData.qr_code_base64, pixData.qr_code],
    );

    // Grava a taxa separada do sinal (best-effort: não quebra o pagamento
    // se a coluna ainda não existir — ver db/migrations/2026-12-07-policy-fee.sql).
    if (feeCents > 0) {
      try {
        await sql(
          'UPDATE public.bookings SET fee_amount_cents = $2 WHERE id = $1::uuid',
          [bookingId, feeCents],
        );
      } catch {
        console.log('[CREATE-BOOKING-PIX] coluna fee_amount_cents ausente — taxa não gravada');
      }
    }

    await sql(
      `INSERT INTO public.payments (booking_id, mp_payment_id, method, amount_cents, status, raw)
       VALUES ($1::uuid, $2, 'pix', $3::int, 'pending', $4::jsonb)
       ON CONFLICT (booking_id) DO UPDATE
         SET mp_payment_id = EXCLUDED.mp_payment_id, status = 'pending', raw = EXCLUDED.raw`,
      [
        bookingId,
        String(mpResult.id),
        totalCents,
        JSON.stringify({
          id: mpResult.id,
          status: mpResult.status,
          payment_method_id: mpResult.payment_method_id,
          transaction_amount: mpResult.transaction_amount,
          date_created: mpResult.date_created,
          mode: useSplit ? 'split' : 'fallback',
          professional_id: resolvedProfessionalId,
          seller_id: useSplit ? seller?.sellerId ?? null : null,
        }),
      ],
    );

    console.log('[CREATE-BOOKING-PIX] PIX gerado', { bookingId, paymentId: mpResult.id, depositBrl, feeCents, mode: useSplit ? 'split' : 'fallback' });

    return json(res, 200, {
      success: true,
      booking_id: bookingId,
      pix_qr_code_base64: pixData.qr_code_base64,
      pix_copy_paste: pixData.qr_code,
      deposit_amount_cents: totalCents,
      fee_amount_cents: feeCents,
      expires_at: booking.expires_at,
      professional_whatsapp: professionalWhatsapp,
    });
  } catch (error: any) {
    console.error('[CREATE-BOOKING-PIX] erro', { message: error?.message, bookingId });
    return json(res, 400, { success: false, error: error?.message ?? 'Erro desconhecido' });
  }
}
