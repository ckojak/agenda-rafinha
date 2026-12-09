import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Header from '../components/Header';
import { getBookingStatus, loadStoredBooking, STUDIO_WHATSAPP_URL, whatsappConfirmUrl, type BookingStatus } from '../lib/api';
import { brl, formatDateLong } from '../lib/format';

// Página de retorno do Checkout Pro (cartão).
// O Mercado Pago redireciona para cá depois do pagamento
// (?booking=<id>&status=success|pending|failure). A confirmação de verdade
// vem pelo webhook, então esta página consulta o status do agendamento e
// aguarda alguns segundos caso o webhook ainda não tenha chegado.
export default function ReturnPage() {
  const [params] = useSearchParams();
  const bookingId = params.get('booking') || '';
  const mpStatus = params.get('status') || '';
  const [status, setStatus] = useState<BookingStatus | null>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);
  const attemptsRef = useRef(0);

  useEffect(() => {
    if (!bookingId) {
      setError('Agendamento não identificado.');
      setChecking(false);
      return;
    }
    let stopped = false;
    const check = async () => {
      attemptsRef.current += 1;
      try {
        const s = await getBookingStatus(bookingId);
        if (stopped) return;
        setStatus(s);
        if (!s) {
          setError('Agendamento não encontrado.');
          setChecking(false);
          return;
        }
        if (s.status === 'confirmed' || s.status === 'cancelled' || s.status === 'expired') {
          setChecking(false);
          return;
        }
        // Ainda pendente: tenta por até ~2 minutos (webhook costuma chegar
        // em segundos, mas pode atrasar).
        if (attemptsRef.current < 24) {
          window.setTimeout(check, 5000);
        } else {
          setChecking(false);
        }
      } catch {
        if (stopped) return;
        if (attemptsRef.current < 24) {
          window.setTimeout(check, 5000);
        } else {
          setError('Não foi possível verificar o pagamento agora. Fale com o estúdio no WhatsApp.');
          setChecking(false);
        }
      }
    };
    check();
    return () => {
      stopped = true;
    };
  }, [bookingId]);

  const confirmed = status?.status === 'confirmed' && status?.deposit_status === 'paid';
  const failed = mpStatus === 'failure' || status?.status === 'cancelled';

  // Botão do WhatsApp: confirmado → confirmação com mensagem pronta;
  // pendente/em análise → aviso com mensagem de "estou pagando";
  // falhou/sem status → genérico do estúdio.
  const waFirstName = status?.professional_name?.trim().split(' ')[0] || 'Rafinha';
  const waHref =
    confirmed && status
      ? whatsappConfirmUrl({
          name: loadStoredBooking()?.name || '',
          serviceName: status.service_name,
          professionalName: status.professional_name,
          phone: status.professional_whatsapp ?? undefined,
          dateLong: formatDateLong(status.booking_date),
          time: status.start_time,
          depositBrl: brl(status.deposit_amount_cents),
          methodLabel: 'cartão',
          fullPayment: status.payment_kind === 'full',
        })
      : status && !failed
        ? whatsappConfirmUrl({
            name: loadStoredBooking()?.name || '',
            serviceName: status.service_name,
            professionalName: status.professional_name,
            phone: status.professional_whatsapp ?? undefined,
            dateLong: formatDateLong(status.booking_date),
            time: status.start_time,
            depositBrl: brl(status.deposit_amount_cents),
            methodLabel: 'cartão',
            fullPayment: status.payment_kind === 'full',
            pending: true,
          })
        : STUDIO_WHATSAPP_URL;
  const waLabel = confirmed
    ? 'Confirmar no WhatsApp'
    : status && !failed
      ? `Avisar a ${waFirstName} no WhatsApp`
      : 'Falar no WhatsApp';

  return (
    <div className="min-h-screen">
      <Header />
      <main className="max-w-md md:max-w-xl mx-auto px-4 py-10 text-center">
        {checking && !confirmed && (
          <>
            <p className="text-4xl">⏳</p>
            <h1 className="font-display text-2xl font-semibold text-stone-900 mt-4">
              Confirmando seu pagamento...
            </h1>
            <p className="text-sm text-stone-500 mt-2">
              Aguarde alguns segundos — a confirmação chega automaticamente.
            </p>
          </>
        )}

        {!checking && confirmed && status && (
          <>
            <div className="w-16 h-16 mx-auto rounded-full bg-green-100 flex items-center justify-center text-3xl">
              ✓
            </div>
            <h1 className="font-display text-2xl font-semibold text-stone-900 mt-4">
              Pagamento confirmado!
            </h1>
            <p className="text-sm text-stone-500 mt-2">
              <strong className="text-stone-700">{status.service_name}</strong>
              {status.professional_name && (
                <>
                  <br />
                  com {status.professional_name}
                </>
              )}
              <br />
              Seu horário foi agendado para {formatDateLong(status.booking_date)} às {status.start_time}
              <br />
              {status.payment_kind === 'full' ? (
                <>Pagamento integral: {brl(status.deposit_amount_cents)} • Nada a pagar no dia</>
              ) : (
                <>Sinal pago: {brl(status.deposit_amount_cents)} • Restante no dia:{' '}
                {brl(status.service_price_cents - status.deposit_amount_cents)}</>
              )}
            </p>
            <p className="text-sm text-stone-500 mt-3">
              Seu horário está garantido. Toque no botão abaixo para avisar a{' '}
              {status.professional_name?.trim().split(' ')[0] || 'Rafinha'} no WhatsApp — a
              mensagem já vai pronta com seu nome, o dia, a hora, o serviço e o valor pago.
            </p>
          </>
        )}

        {!checking && !confirmed && status && (
          <>
            <p className="text-4xl">{failed ? '✕' : '⏳'}</p>
            <h1 className="font-display text-2xl font-semibold text-stone-900 mt-4">
              {failed ? 'Pagamento não confirmado' : 'Pagamento em análise'}
            </h1>
            <p className="text-sm text-stone-500 mt-2">
              {failed
                ? 'O pagamento não foi aprovado. Você pode tentar de novo ou falar com o estúdio.'
                : 'Seu pagamento ainda está sendo processado pelo Mercado Pago. Assim que for aprovado, seu horário é confirmado automaticamente — não precisa fazer nada.'}
            </p>
            <p className="text-sm text-stone-500 mt-2">
              {`${status.service_name}${status.professional_name ? ` com ${status.professional_name}` : ''} • ${formatDateLong(status.booking_date)} às ${status.start_time}`}
            </p>
          </>
        )}

        {!checking && error && (
          <>
            <p className="text-4xl">⚠️</p>
            <h1 className="font-display text-2xl font-semibold text-stone-900 mt-4">
              Não conseguimos verificar
            </h1>
            <p className="text-sm text-stone-500 mt-2">{error}</p>
          </>
        )}

        <div className="mt-8 space-y-3">
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            className="block bg-brand-600 text-white font-semibold rounded-full py-3"
          >
            {waLabel}
          </a>
          <Link to="/agendar" className="block text-sm font-semibold text-brand-700">
            Voltar para agendar
          </Link>
        </div>
      </main>
    </div>
  );
}
