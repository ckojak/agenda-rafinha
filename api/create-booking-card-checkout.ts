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
// Parcelamento: até 12x. Os JUROS são do COMPRADOR (a cliente paga):
// quem define isso é a conta Mercado Pago da vendedora — Seu negócio >
// Custos > Taxas e parcelas > Parcelamento > "Parcelado comprador". Com
// juros para o comprador, a vendedora paga só a taxa à vista (4,98% na
// hora) sobre o total e recebe o valor integral; o juros vai para o MP.
// NÃO oferecer parcelamento sem juros aqui: aí a vendedora pagaria a taxa
// extra de parcelamento (2,53% em 2x até 17,28% em 12x).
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
    // CPF: só passa o 11º argumento quando a coluna já existe (SQL de
    // 2026-12-08-cpf-cliente.sql aplicado); sem ela, a função de 10
    // argumentos continua valendo e o CPF é ignorado.
    const withCpf = withDeposit && (await cpfAvailable());
    const rows = withCpf
      ? await sql(
          'SELECT public.create_booking($1::uuid, $2::date, $3::time, $4::text, $5::text, $6::text, $7::text, $8::int, $9::uuid, $10::text, $11::text) AS result',
          [service_id, booking_date, start_time, customer_name, customer_phone, customer_email, 'card', holdMinutes, professionalId, paymentKind, customerCpf || null],
        )
      : withDeposit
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
    const resolvedProfessionalId: string | null = booking.professional_id || professionalId;
    const professionalWhatsapp = await fetchProfessionalWhatsapp(resolvedProfessionalId);

    const depositBrl = Math.round(booking.deposit_amount_cents) / 100;
    const kindLabel = paymentKind === 'full' ? 'Pagamento integral' : 'Sinal';
    // Taxa de serviço (src/config/fees.ts) — MODELO 50/50: no split a
    // cliente paga metade da taxa e a profissional absorve a outra metade;
    // no fallback (sem conexão da vendedora) a cliente paga a taxa cheia
    // e a profissional recebe o sinal inteiro. O ganho nosso (R$ 2,00) vai
    // via marketplace_fee, só no split. A taxa é calculada DEPOIS de saber
    // o modo, porque o valor muda entre split e fallback.
    const payerEmail =
      customer_email || `agendamento+${String(bookingId).slice(0, 8)}@lashrafinha.com.br`;

    // --- 2. Preferência no Mercado Pago (Checkout Pro) ------------------------
    // Split POR PROFISSIONAL — se a profissional do agendamento conectou a
    // conta dela, a preferência é criada com o token dela: o sinal cai na
    // conta dela e a taxa volta para a conta do administrador via
    // marketplace_fee. Sem conexão, ou se o token for recusado (401/403),
    // usa o fluxo antigo (token do administrador) — mas a TAXA CONTINUA
    // SENDO COBRADA: o total (sinal + taxa) cai na conta do administrador
    // e o sinal é repassado depois.
    // A notification_url e o retorno apontam para a implantação que criou
    // o pagamento (preview ou produção).
    const baseUrl = requestBaseUrl(req);
    const notificationUrl = `${baseUrl}/api/mercadopago-webhook`;
    const returnUrl = `${baseUrl}/retorno?booking=${bookingId}`;

    let seller: { token: string; sellerId: string } | null = null;
    try {
      // Split POR PROFISSIONAL: a preferência é criada com o token da conta
      // Mercado Pago da profissional do agendamento.
      seller = await getSellerAccessToken(resolvedProfessionalId);
    } catch {
      seller = null;
    }
    let useSplit = !!seller;

    // Taxa conforme o modo (ver comentário acima).
    let feeCents = useSplit
      ? calcFeeCents(booking.deposit_amount_cents, 'card')
      : calcFullFeeCents(booking.deposit_amount_cents, 'card');
    let totalCents = booking.deposit_amount_cents + feeCents;
    let totalBrl = totalCents / 100;

    const prefBody: Record<string, unknown> = {
      items: [{
        id: String(service_id),
        title: `${kindLabel} — ${booking.service_name} — ${booking.booking_date} ${booking.start_time}`,
        quantity: 1,
        unit_price: totalBrl,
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
      // Parcelamento até 12x, com juros para o comprador (ver comentário no
      // topo do arquivo: a regra de juros vive na conta MP da vendedora).
      payment_methods: { installments: 12 },
      statement_descriptor: 'LASH RAFINHA',
    };
    // No split, o ganho nosso (R$ 2,00) volta via marketplace_fee. A taxa
    // que a cliente paga (metade) já está embutida no unit_price.
    const marketplaceFeeCents = calcMarketplaceFeeCents('card');
    if (useSplit && marketplaceFeeCents > 0) prefBody.marketplace_fee = marketplaceFeeCents / 100;

    const createPref = (body: Record<string, unknown>, token?: string) =>
      (token
        ? mpFetchAs(token, '/checkout/preferences', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': `preference-${bookingId}-1` },
            body: JSON.stringify(body),
          })
        : mpFetch('/checkout/preferences', {
            method: 'POST',
            headers: { 'X-Idempotency-Key': `preference-${bookingId}-1` },
            body: JSON.stringify(body),
          }));

    const cancelBooking = async (err: any) => {
      await sql(
        `UPDATE public.bookings
         SET status = 'cancelled', cancel_reason = $2, cancelled_at = now()
         WHERE id = $1::uuid`,
        [bookingId, `payment_error: ${err?.message || 'Erro no Mercado Pago'}`],
      );
    };
    let pref: any;
    try {
      pref = await createPref(prefBody, seller?.token);
    } catch (err: any) {
      if (useSplit && (err?.status === 401 || err?.status === 403)) {
        console.log('[CREATE-BOOKING-CARD] token da vendedora recusado — fallback para o fluxo antigo', { bookingId });
        useSplit = false;
        // Sem split a cliente paga a taxa cheia (e a profissional recebe o
        // sinal inteiro): recalcula o total e refaz a preferência sem
        // marketplace_fee.
        feeCents = calcFullFeeCents(booking.deposit_amount_cents, 'card');
        totalCents = booking.deposit_amount_cents + feeCents;
        totalBrl = totalCents / 100;
        const fallbackBody: any = {
          ...prefBody,
          items: [{ ...(prefBody.items as any[])[0], unit_price: totalBrl }],
        };
        delete fallbackBody.marketplace_fee;
        try {
          pref = await createPref(fallbackBody);
        } catch (fallbackErr: any) {
          await cancelBooking(fallbackErr);
          throw fallbackErr;
        }
      } else {
        await cancelBooking(err);
        throw err;
      }
    }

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

    // Grava a taxa separada do sinal (best-effort: não quebra o pagamento
    // se a coluna ainda não existir — ver db/migrations/2026-12-07-policy-fee.sql).
    if (feeCents > 0) {
      try {
        await sql(
          'UPDATE public.bookings SET fee_amount_cents = $2 WHERE id = $1::uuid',
          [bookingId, feeCents],
        );
      } catch {
        console.log('[CREATE-BOOKING-CARD] coluna fee_amount_cents ausente — taxa não gravada');
      }
    }

    // Grava o pagamento (o raw guarda o modo split/fallback: o webhook lê
    // raw.mode para marcar o repasse como automático no split).
    await sql(
      `INSERT INTO public.payments (booking_id, mp_preference_id, method, amount_cents, status, raw)
       VALUES ($1::uuid, $2, 'card', $3::int, 'pending', $4::jsonb)
       ON CONFLICT (booking_id) DO UPDATE
         SET mp_preference_id = EXCLUDED.mp_preference_id, status = 'pending', raw = EXCLUDED.raw`,
      [
        bookingId,
        String(pref.id),
        totalCents,
        JSON.stringify({
          id: pref.id,
          status: 'pending',
          mode: useSplit ? 'split' : 'fallback',
          professional_id: resolvedProfessionalId,
          seller_id: useSplit ? seller?.sellerId ?? null : null,
        }),
      ],
    );

    console.log('[CREATE-BOOKING-CARD] Checkout criado', { bookingId, preferenceId: pref.id, depositBrl, feeCents, mode: useSplit ? 'split' : 'fallback' });

    return json(res, 200, {
      success: true,
      booking_id: bookingId,
      init_point: pref.init_point,
      preference_id: pref.id,
      deposit_amount_cents: totalCents,
      fee_amount_cents: feeCents,
      expires_at: booking.expires_at,
      professional_whatsapp: professionalWhatsapp,
    });
  } catch (error: any) {
    console.error('[CREATE-BOOKING-CARD] erro', { message: error?.message, bookingId });
    return json(res, 400, { success: false, error: error?.message ?? 'Erro desconhecido' });
  }
}
