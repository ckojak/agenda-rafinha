// ============================================================================
// POST /api/create-booking-card-checkout
// Cria o agendamento (reserva de 30 min) e gera o Checkout Pro do Mercado
// Pago para o sinal de 50% no CARTÃO.
// Adaptado de createPreference (tvoculta.online).
//
// Fluxo:
//   1. Cria a reserva via create_booking (valor do sinal calculado NO
//      SERVIDOR — nunca confie no valor que vem do frontend).
//   2. Cria uma preferência no Mercado Pago (POST /checkout/preferences) e
//      devolve o init_point. O frontend redireciona a cliente para a tela
//      do Mercado Pago, onde ELA digita os dados do cartão.
//   3. O Mercado Pago devolve a cliente para a página de retorno e avisa o
//      webhook, que confirma o agendamento automaticamente.
//
// SEGURANÇA — CARTÃO: número do cartão, CVV e validade NUNCA passam por
// este servidor e NUNCA são salvos. A cliente digita tudo na página do
// Mercado Pago. O que guardamos é só o que o MP devolve: id do pagamento,
// bandeira (ex.: 'visa') e os últimos 4 dígitos.
//
// Parcelamento: installments: 1 — o sinal é pago à vista, em 1x.
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from './_lib/db.js';
import { badRequest, frontendUrl, json, methodNotAllowed, readBody } from './_lib/http.js';
import { mpFetch, webhookNotificationUrl } from './_lib/mp.js';
import { depositConfigAvailable } from './_lib/deposit.js';
import { enforceBookingLimits } from './_lib/limits.js';

const onlyDigits = (v: string | null | undefined) => (v || '').replace(/\D/g, '');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  let bookingId: string | null = null;

  try {
    const holdMinutes = Number(process.env.PENDING_HOLD_MINUTES || '30') || 30;
    const body = readBody(req);
    const { service_id, booking_date, start_time, professional_id } = body;
    let { customer_name, customer_phone, customer_email } = body;
    // Tipo de pagamento: 'deposit' (só o sinal) ou 'full' (valor integral).
    // 'full' só vale se o serviço permitir (validado no create_booking,
    // depois do SQL de depósito); sem o SQL, só 'deposit' funciona.
    const paymentKind = body.payment_kind === 'full' ? 'full' : 'deposit';

    customer_name = String(customer_name || '').trim();
    customer_phone = onlyDigits(customer_phone);
    customer_email = String(customer_email || '').trim().toLowerCase() || null;
    // Profissional escolhida no fluxo (passada adiante para o create_booking;
    // sem ela, o banco usa a profissional do serviço). Nada aqui muda o
    // pagamento, o valor ou as taxas.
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
    if (!service_id || !booking_date || !start_time) {
      return badRequest(res, 'Serviço, data e horário são obrigatórios');
    }

    // --- 1. Reserva -----------------------------------------------------------
    // Limites de agendamento (antecedência mínima de 2h, máx. 3 futuros
    // por cliente) — validados no servidor, antes de reservar.
    await enforceBookingLimits(booking_date, start_time, customer_phone);
    // Sem o SQL de depósito, a função create_booking só tem 9 argumentos
    // (sinal de 50% fixo) — o 10º (payment_kind) ainda não existe.
    const withDeposit = await depositConfigAvailable();
    if (paymentKind === 'full' && !withDeposit) {
      return badRequest(res, 'Pagamento integral ainda não liberado — aplique o SQL de db/migrations/2026-12-07-deposit-config.sql primeiro.');
    }
    const rows = withDeposit
      ? await sql(
          'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid, $10::text) AS result',
          [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'card', holdMinutes, professionalId, paymentKind],
        )
      : await sql(
          'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid) AS result',
          [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'card', holdMinutes, professionalId],
        );
    const booking = rows[0]?.result;
    if (!booking) throw new Error('Não foi possível reservar o horário');
    bookingId = booking.booking_id;

    // Valor a pagar agora (sinal ou integral, calculado no servidor).
    const amountBrl = Math.round(booking.deposit_amount_cents) / 100;
    const kindLabel = paymentKind === 'full' ? 'Pagamento integral' : 'Sinal';
    const payerEmail =
      customer_email || `agendamento+${String(bookingId).slice(0, 8)}@lashrafinha.com.br`;

    // --- 2. Preferência no Mercado Pago (Checkout Pro) ------------------------
    const baseUrl = frontendUrl(req);
    const notificationUrl = webhookNotificationUrl().startsWith('http')
      ? webhookNotificationUrl()
      : `${baseUrl}/api/mercadopago-webhook`;
    const returnUrl = `${baseUrl}/retorno?booking=${bookingId}`;

    const pref = await mpFetch('/checkout/preferences', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': `preference-${bookingId}-1` },
      body: JSON.stringify({
        items: [{
          id: String(service_id),
          title: `${kindLabel} — ${booking.service_name} — ${booking.booking_date} ${booking.start_time}`,
          quantity: 1,
          unit_price: amountBrl,
          currency_id: 'BRL',
        }],
        payer: { email: payerEmail },
        back_urls: {
          success: `${returnUrl}&status=success`,
          pending: `${returnUrl}&status=pending`,
          failure: `${returnUrl}&status=failure`,
        },
        auto_return: 'approved',
        notification_url: notificationUrl,
        external_reference: bookingId,
        metadata: { booking_id: bookingId },
        // Sinal pago à vista: sem parcelamento.
        payment_methods: { installments: 1 },
        statement_descriptor: 'LASH RAFINHA',
      }),
    }).catch(async (err: any) => {
      await sql(
        `UPDATE public.bookings
         SET status = 'cancelled', cancel_reason = $2, cancelled_at = now()
         WHERE id = $1::uuid`,
        [bookingId, `payment_error: ${err?.message || 'Erro no Mercado Pago'}`],
      );
      throw err;
    });

    if (!pref?.init_point) {
      await sql(
        `UPDATE public.bookings
         SET status = 'cancelled', cancel_reason = 'payment_error: MP não retornou init_point', cancelled_at = now()
         WHERE id = $1::uuid`,
        [bookingId],
      );
      throw new Error('Não foi possível abrir o pagamento');
    }

    // --- 3. Vincula a preferência ao agendamento ------------------------------
    await sql(
      'UPDATE public.bookings SET mp_preference_id = $2 WHERE id = $1::uuid',
      [bookingId, String(pref.id)],
    );

    await sql(
      `INSERT INTO public.payments (booking_id, mp_preference_id, method, amount_cents, status)
       VALUES ($1::uuid, $2, 'card', $3::int, 'pending')
       ON CONFLICT (booking_id) DO UPDATE
         SET mp_preference_id = EXCLUDED.mp_preference_id, status = 'pending'`,
      [bookingId, String(pref.id), booking.deposit_amount_cents],
    );

    console.log('[CREATE-BOOKING-CARD] Checkout criado', { bookingId, preferenceId: pref.id, amountBrl, paymentKind });

    return json(res, 200, {
      success: true,
      booking_id: bookingId,
      init_point: pref.init_point,
      preference_id: pref.id,
      deposit_amount_cents: booking.deposit_amount_cents,
      expires_at: booking.expires_at,
    });
  } catch (error: any) {
    console.error('[CREATE-BOOKING-CARD] erro', { message: error?.message, bookingId });
    return json(res, 400, { success: false, error: error?.message ?? 'Erro desconhecido' });
  }
}
