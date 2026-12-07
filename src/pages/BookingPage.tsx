import { useEffect, useMemo, useRef, useState } from 'react';
import Header from '../components/Header';
import { BRAND } from '../config/brand';
import {
  BOOKING_STORAGE_KEY,
  clearStoredBooking,
  createCardBooking,
  createPixBooking,
  fetchBusinessHours,
  fetchMyBookings,
  fetchServices,
  getBookingStatus,
  getDaySlots,
  loadStoredBooking,
  saveStoredBooking,
  STUDIO_WHATSAPP_URL,
  whatsappConfirmUrl,
  type BookingStatus,
  type BusinessHour,
  type DaySlot,
  type MyBooking,
  type Service,
} from '../lib/api';
import {
  brl,
  countdownTo,
  formatDateLong,
  formatDuration,
  maskPhone,
  MONTHS_SHORT,
  toISODate,
  WEEKDAYS_SHORT,
} from '../lib/format';

type Step = 'service' | 'date' | 'time' | 'data' | 'payment' | 'pix' | 'done';

const NEXT_DAYS = 45;

const STEPS: { key: Step; label: string }[] = [
  { key: 'service', label: 'Serviço' },
  { key: 'date', label: 'Dia' },
  { key: 'time', label: 'Hora' },
  { key: 'data', label: 'Seus dados' },
  { key: 'payment', label: 'Pagamento' },
];

/** Iniciais do monograma do card de serviço (ex.: "Volume Brasileiro" -> "VB"). */
function initialsFor(name: string): string {
  return name
    .split(/[\s—–-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** Formata a data da consulta sem nunca devolver "undefined/NaN". */
function safeFormatDate(iso: string | undefined | null): string {
  if (!iso || typeof iso !== 'string') return 'Data a confirmar';
  try {
    const out = formatDateLong(iso);
    return out.includes('NaN') || out.includes('undefined') ? 'Data a confirmar' : out;
  } catch {
    return 'Data a confirmar';
  }
}

export default function BookingPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [step, setStep] = useState<Step>('service');
  const [service, setService] = useState<Service | null>(null);
  const [dateISO, setDateISO] = useState('');
  const [slots, setSlots] = useState<DaySlot[]>([]);
  const [slotsOpen, setSlotsOpen] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [time, setTime] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [payMethod, setPayMethod] = useState<'pix' | 'card'>('pix');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const [bookingId, setBookingId] = useState('');
  const [pixBase64, setPixBase64] = useState('');
  const [pixCopy, setPixCopy] = useState('');
  const [depositCents, setDepositCents] = useState(0);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pixStatus, setPixStatus] = useState<'pending' | 'confirmed' | 'expired' | 'cancelled'>('pending');
  const [countdown, setCountdown] = useState('');
  const pollRef = useRef<number | null>(null);

  // --- consulta de agendamento por WhatsApp ----------------------------------
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResults, setLookupResults] = useState<MyBooking[] | null>(null);

  async function handleLookup() {
    const digits = lookupPhone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 11) {
      setLookupError('Informe um WhatsApp válido com DDD');
      return;
    }
    setLookupError('');
    setLookupLoading(true);
    try {
      const rows = await fetchMyBookings(digits);
      setLookupResults(rows);
    } catch (err: any) {
      setLookupError(err?.message || 'Não foi possível consultar agora');
    } finally {
      setLookupLoading(false);
    }
  }

  function lookupStatusLabel(b: MyBooking): string {
    if (b.status === 'confirmed' && b.deposit_status === 'paid') return 'Confirmado';
    if (b.status === 'pending') return 'Aguardando pagamento';
    if (b.status === 'cancelled') return 'Cancelado';
    if (b.status === 'expired') return 'Expirado';
    if (b.status === 'no_show') return 'Não compareceu';
    return b.status;
  }

  function lookupStatusCls(b: MyBooking): string {
    if (b.status === 'confirmed' && b.deposit_status === 'paid') return 'bg-green-100 text-green-800';
    if (b.status === 'cancelled') return 'bg-red-100 text-red-700';
    if (b.status === 'pending') return 'bg-gold-100 text-gold-800';
    return 'bg-stone-100 text-stone-500';
  }

  // --- carrega catálogo e grade ----------------------------------------------
  useEffect(() => {
    (async () => {
      try {
        const [s, h] = await Promise.all([fetchServices(), fetchBusinessHours()]);
        setServices(s);
        setHours(h);
      } catch (err: any) {
        setLoadError(err?.message || 'Não foi possível carregar a agenda');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // --- retoma uma reserva em andamento --------------------------------------
  // A cliente saiu do site para pagar no banco e voltou (ou recarregou a
  // página): o booking_id vem da URL (?reserva=...) ou do armazenamento
  // local, e o status é buscado na API para restaurar a tela do Pix ou a
  // confirmação — sem ela precisar começar tudo de novo.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || loading) return;
    restoredRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const stored = loadStoredBooking();
    const bookingIdParam = params.get('reserva') || stored?.booking_id || '';
    if (!bookingIdParam) return;
    (async () => {
      let status: BookingStatus | null = null;
      try {
        status = await getBookingStatus(bookingIdParam);
      } catch {
        return;
      }
      if (!status) {
        clearStoredBooking();
        return;
      }
      const [sh, sm] = status.start_time.split(':').map(Number);
      const [eh, em] = status.end_time.split(':').map(Number);
      const duration = Math.max(15, eh * 60 + em - (sh * 60 + sm));
      const restoredService: Service = {
        id: '',
        name: status.service_name,
        description: null,
        price_cents: status.service_price_cents,
        duration_minutes: duration,
        is_active: true,
        sort_order: 0,
      };
      setService(restoredService);
      setDateISO(status.booking_date);
      setTime(status.start_time);
      setName(stored?.name || '');
      setBookingId(status.booking_id);
      setDepositCents(status.deposit_amount_cents);
      setExpiresAt(status.expires_at);
      if (status.status === 'confirmed' && status.deposit_status === 'paid') {
        setPixStatus('confirmed');
        setStep('done');
      } else if (status.status === 'cancelled') {
        setPixStatus('cancelled');
        setStep('pix');
      } else if (status.status === 'expired') {
        setPixStatus('expired');
        setStep('pix');
      } else {
        setPixBase64(status.pix_qr_code_base64 || '');
        setPixCopy(status.pix_copy_paste || '');
        setPixStatus('pending');
        setStep('pix');
      }
    })();
  }, [loading]);

  const days = useMemo(() => {
    const list: { iso: string; date: Date; open: boolean }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 0; i < NEXT_DAYS; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() + i);
      const weekday = d.getDay();
      const h = hours.find((x) => x.weekday === weekday);
      list.push({ iso: toISODate(d), date: d, open: !!h?.is_open });
    }
    return list;
  }, [hours]);

  // --- carrega horários do dia escolhido -------------------------------------
  useEffect(() => {
    if (!service || !dateISO) return;
    setSlotsLoading(true);
    setSlots([]);
    setTime('');
    getDaySlots(dateISO, service.duration_minutes)
      .then((r) => {
        setSlotsOpen(r.open);
        setSlots(r.slots);
      })
      .catch((err) => setFormError(err?.message || 'Não foi possível carregar os horários'))
      .finally(() => setSlotsLoading(false));
  }, [service, dateISO]);

  // --- polling do Pix + contagem regressiva -----------------------------------
  useEffect(() => {
    if (step !== 'pix' || !bookingId) return;
    const tick = () => setCountdown(countdownTo(expiresAt));
    tick();
    const countdownTimer = window.setInterval(tick, 1000);
    pollRef.current = window.setInterval(async () => {
      try {
        const status = await getBookingStatus(bookingId);
        if (!status) return;
        if (status.status === 'confirmed' && status.deposit_status === 'paid') {
          setPixStatus('confirmed');
          setStep('done');
        } else if (status.status === 'cancelled') {
          setPixStatus('cancelled');
        } else if (status.status === 'expired') {
          setPixStatus('expired');
        }
      } catch {
        /* mantém o polling — o webhook pode demorar alguns segundos */
      }
    }, 5000);
    return () => {
      window.clearInterval(countdownTimer);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [step, bookingId, expiresAt]);

  const deposit = service ? Math.round(service.price_cents / 2) : 0;

  // --- avanço de passos (seleciona primeiro, confirma depois) -----------------
  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const canContinue =
    step === 'service' ? !!service : step === 'date' ? !!dateISO : step === 'time' ? !!time : true;

  function goNext() {
    if (step === 'service' && service) setStep('date');
    else if (step === 'date' && dateISO) setStep('time');
    else if (step === 'time' && time) setStep('data');
    else if (step === 'data') setStep('payment');
  }

  function resetFlow() {
    clearStoredBooking();
    window.history.replaceState(null, '', window.location.pathname);
    setStep('service');
    setService(null);
    setDateISO('');
    setSlots([]);
    setTime('');
    setName('');
    setPhone('');
    setEmail('');
    setFormError('');
    setBookingId('');
    setPixBase64('');
    setPixCopy('');
    setDepositCents(0);
    setExpiresAt(null);
    setPixStatus('pending');
  }

  async function handleCreateBooking() {
    if (!service || !dateISO || !time) return;
    const phoneDigits = phone.replace(/\D/g, '');
    if (name.trim().length < 2) return setFormError('Informe seu nome');
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      return setFormError('Informe um WhatsApp válido com DDD');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return setFormError('E-mail inválido');
    }
    setFormError('');
    setCreating(true);
    const payload = {
      service_id: service.id,
      booking_date: dateISO,
      start_time: time,
      customer_name: name.trim(),
      customer_phone: phoneDigits,
      customer_email: email.trim() || undefined,
      booking_id: bookingId || undefined,
    };
    try {
      if (payMethod === 'pix') {
        const data = await createPixBooking(payload);
        setBookingId(data.booking_id);
        setPixBase64(data.pix_qr_code_base64);
        setPixCopy(data.pix_copy_paste);
        setDepositCents(data.deposit_amount_cents);
        setExpiresAt(data.expires_at);
        setPixStatus('pending');
        // Guarda a reserva para retomar a tela se a cliente sair do site
        // para pagar no banco e voltar depois.
        saveStoredBooking({ booking_id: data.booking_id, name: name.trim() });
        window.history.replaceState(null, '', `?reserva=${data.booking_id}`);
        setStep('pix');
      } else {
        const data = await createCardBooking(payload);
        // Guarda a reserva para a página de retorno montar a mensagem do
        // WhatsApp com o nome da cliente.
        saveStoredBooking({ booking_id: data.booking_id, name: name.trim() });
        // O Mercado Pago abre a tela de pagamento; ao pagar, a cliente volta
        // para /retorno e o webhook confirma o agendamento.
        window.location.assign(data.init_point);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Não foi possível criar o agendamento');
    } finally {
      setCreating(false);
    }
  }

  function copyPix() {
    navigator.clipboard.writeText(pixCopy).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    });
  }

  // --- render -----------------------------------------------------------------
  if (loading) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-md mx-auto px-4 py-10 text-center text-stone-500">
          Carregando agenda...
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-md mx-auto px-4 py-10">
          <div className="bg-white rounded-2xl border border-red-200 p-5 text-center">
            <p className="font-semibold text-ink">A agenda está indisponível no momento</p>
            <p className="text-sm text-stone-500 mt-1">{loadError}</p>
            <a
              href={STUDIO_WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-block mt-4 bg-brand-700 text-cream font-semibold rounded-full px-5 py-2.5"
            >
              Chamar no WhatsApp
            </a>
          </div>
        </main>
      </div>
    );
  }

  const ctaLabel =
    step === 'payment'
      ? creating
        ? 'Reservando seu horário...'
        : payMethod === 'pix'
          ? `Gerar Pix de ${brl(deposit)}`
          : `Pagar ${brl(deposit)} com cartão`
      : step === 'data'
        ? 'Continuar para o pagamento'
        : 'Continuar';

  function handleCta() {
    if (step === 'payment') handleCreateBooking();
    else goNext();
  }

  return (
    <div className="min-h-screen">
      <Header />

      {/* HERO — faixa vinho com o título em serifa creme */}
      {step !== 'pix' && step !== 'done' && (
        <section className="bg-brand-700 text-cream">
          <div className="max-w-md mx-auto px-4 pt-9 pb-10 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-300">
              {BRAND.name}
            </p>
            <h1 className="font-display text-3xl font-semibold mt-2">
              Agende seu horário
            </h1>
            <p className="text-sm text-cream-soft mt-2 max-w-xs mx-auto">
              Escolha o serviço, o dia e a hora. Para garantir o horário, você paga
              <strong className="text-cream"> 50% de sinal</strong> — o restante
              é pago no dia, no estúdio.
            </p>
            <a
              href="#passo-1"
              className="inline-block mt-5 bg-gold-500 text-ink font-semibold rounded-full px-8 py-3"
            >
              Agendar horário
            </a>
          </div>
        </section>
      )}

      <main className="max-w-md mx-auto px-4 py-6 pb-28 md:pb-16">
        {step !== 'pix' && step !== 'done' && (
          <div id="passo-1" className="scroll-mt-20">
            <ol className="flex items-center gap-1 mb-6">
              {STEPS.map((s, i) => {
                const done = i < stepIndex;
                const current = i === stepIndex;
                return (
                  <li key={s.key} className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${
                        current
                          ? 'bg-gold-500 text-ink'
                          : done
                            ? 'bg-brand-700 text-cream'
                            : 'bg-white border border-stone-300 text-stone-400'
                      }`}
                    >
                      {done ? '✓' : i + 1}
                    </span>
                    <span
                      className={`text-xs whitespace-nowrap ${
                        current
                          ? 'font-semibold text-ink'
                          : 'hidden md:block text-stone-500'
                      }`}
                    >
                      {s.label}
                    </span>
                    {i < STEPS.length - 1 && <span className="w-2 md:w-3 h-px bg-stone-300 shrink-0" />}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {formError && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 mb-4">
            {formError}
          </div>
        )}

        {/* 1 — SERVIÇO */}
        {step === 'service' && (
          <section>
            <h2 className="font-display text-xl font-semibold text-ink mb-3">1. Escolha o serviço</h2>
            <div className="space-y-3">
              {services.map((s) => {
                const selected = service?.id === s.id;
                const bestSeller = s.name === 'Volume Brasileiro';
                return (
                  <button
                    key={s.id}
                    onClick={() => setService(s)}
                    className={`w-full text-left bg-white rounded-2xl border p-3.5 shadow-sm transition active:scale-[0.98] flex gap-3 ${
                      selected
                        ? 'border-gold-500 bg-cream ring-1 ring-gold-500'
                        : 'border-stone-200 hover:border-gold-400'
                    }`}
                  >
                    <span className="w-14 h-14 shrink-0 rounded-xl bg-brand-700 text-cream flex items-center justify-center font-display font-semibold text-base">
                      {initialsFor(s.name)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink leading-snug">{s.name}</span>
                        {bestSeller && (
                          <span className="text-[10px] font-bold uppercase tracking-wide bg-gold-500 text-ink rounded-full px-2 py-0.5 shrink-0">
                            Mais pedido
                          </span>
                        )}
                      </span>
                      {s.description && (
                        <span className="block text-sm text-stone-500 mt-0.5">{s.description}</span>
                      )}
                      <span className="inline-block text-[11px] font-semibold bg-cream border border-stone-200 text-stone-600 rounded-full px-2 py-0.5 mt-2">
                        {formatDuration(s.duration_minutes)}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block font-display font-semibold text-lg text-brand-700">
                        {brl(s.price_cents)}
                      </span>
                      <span className="block text-xs text-stone-500">
                        sinal: {brl(Math.round(s.price_cents / 2))}
                      </span>
                      {selected && (
                        <span className="mt-1.5 ml-auto w-5 h-5 rounded-full bg-gold-500 text-ink flex items-center justify-center text-xs font-bold">
                          ✓
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {services.length === 0 && (
              <p className="text-sm text-stone-500">Nenhum serviço disponível no momento.</p>
            )}
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Continuar
            </button>

            {/* CONSULTAR AGENDAMENTO */}
            <div className="mt-6 bg-white rounded-2xl border border-stone-200 p-4">
              {!lookupOpen ? (
                <button
                  onClick={() => setLookupOpen(true)}
                  className="w-full text-left"
                >
                  <span className="block font-semibold text-ink">
                    Já fez um agendamento?
                  </span>
                  <span className="block text-sm text-brand-700 font-semibold mt-0.5">
                    Consulte seu horário pelo WhatsApp →
                  </span>
                </button>
              ) : (
                <>
                  <p className="font-semibold text-ink">Consultar meu agendamento</p>
                  <p className="text-sm text-stone-500 mt-0.5">
                    Digite o WhatsApp que você usou no agendamento.
                  </p>
                  <div className="flex gap-2 mt-3">
                    <input
                      value={lookupPhone}
                      onChange={(e) => setLookupPhone(maskPhone(e.target.value))}
                      placeholder="(21) 99999-9999"
                      inputMode="tel"
                      className="flex-1 min-w-0 rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                    />
                    <button
                      onClick={handleLookup}
                      disabled={lookupLoading}
                      className="shrink-0 bg-brand-700 text-cream font-semibold rounded-full px-5 disabled:opacity-60"
                    >
                      {lookupLoading ? '...' : 'Consultar'}
                    </button>
                  </div>
                  {lookupError && (
                    <p className="text-sm text-red-600 mt-2">{lookupError}</p>
                  )}
                  {lookupResults !== null && lookupResults.length === 0 && (
                    <p className="text-sm text-stone-500 mt-3">
                      Nenhum agendamento encontrado para esse número.
                    </p>
                  )}
                  {lookupResults !== null && lookupResults.length > 0 && (
                    <ul className="mt-3 space-y-3">
                      {lookupResults.map((b) => (
                        <li
                          key={b.booking_id}
                          className="rounded-xl border border-stone-200 p-3 text-sm"
                        >
                          <p className="font-semibold text-ink">{b.service_name}</p>
                          <p className="text-stone-500">
                            {safeFormatDate(b.booking_date)} às {b.start_time}
                          </p>
                          <p className="mt-1.5">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${lookupStatusCls(b)}`}
                            >
                              {lookupStatusLabel(b)}
                            </span>{' '}
                            <span className="text-stone-500">
                              • Sinal {brl(b.deposit_amount_cents)}{' '}
                              {b.deposit_status === 'paid' ? 'pago' : 'a pagar'}
                            </span>
                          </p>
                          {b.status === 'pending' && b.payment_method === 'pix' && (
                            <button
                              onClick={() => {
                                saveStoredBooking({
                                  booking_id: b.booking_id,
                                  name: b.customer_name,
                                });
                                window.location.assign(`/?reserva=${b.booking_id}`);
                              }}
                              className="mt-2 font-semibold text-brand-700"
                            >
                              Retomar pagamento →
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* 2 — DIA */}
        {step === 'date' && service && (
          <section>
            <button onClick={() => setStep('service')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Trocar serviço
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-1">2. Escolha o dia</h2>
            <p className="text-sm text-stone-600 mb-3">
              Serviço: <strong className="text-ink">{service.name}</strong> • {brl(service.price_cents)}
            </p>
            <div className="grid grid-cols-4 gap-2">
              {days.map((d) => (
                <button
                  key={d.iso}
                  disabled={!d.open}
                  onClick={() => setDateISO(d.iso)}
                  className={`rounded-xl border py-2.5 px-1 text-center transition active:scale-[0.97] ${
                    !d.open
                      ? 'bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed'
                      : dateISO === d.iso
                        ? 'bg-brand-700 border-brand-700 text-cream'
                        : 'bg-white border-stone-200 text-stone-800 hover:border-gold-400'
                  }`}
                >
                  <span className="block text-[11px] uppercase">{WEEKDAYS_SHORT[d.date.getDay()]}</span>
                  <span className="block font-display font-semibold text-lg leading-tight">
                    {d.date.getDate()}
                  </span>
                  <span className="block text-[11px]">{MONTHS_SHORT[d.date.getMonth()]}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-stone-500 mt-3">Dias apagados: estúdio fechado.</p>
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Continuar
            </button>
          </section>
        )}

        {/* 3 — HORA */}
        {step === 'time' && service && dateISO && (
          <section>
            <button onClick={() => setStep('date')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Trocar o dia
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-1">3. Escolha o horário</h2>
            <p className="text-sm text-stone-600 mb-3">
              {formatDateLong(dateISO)} • {service.name} ({formatDuration(service.duration_minutes)})
            </p>
            {slotsLoading && <p className="text-sm text-stone-500">Carregando horários...</p>}
            {!slotsLoading && !slotsOpen && (
              <p className="text-sm text-stone-500">Estúdio fechado neste dia.</p>
            )}
            {!slotsLoading && slotsOpen && slots.length === 0 && (
              <p className="text-sm text-stone-500">Nenhum horário livre neste dia.</p>
            )}
            <div className="grid grid-cols-3 gap-2">
              {slots.map((slot) => (
                <button
                  key={slot.start_time}
                  disabled={slot.status !== 'free'}
                  onClick={() => setTime(slot.start_time)}
                  className={`rounded-xl border py-2.5 font-semibold transition active:scale-[0.97] ${
                    slot.status !== 'free'
                      ? 'bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed line-through'
                      : time === slot.start_time
                        ? 'bg-brand-700 border-brand-700 text-cream'
                        : 'bg-white border-stone-200 text-stone-800 hover:border-gold-500 hover:text-brand-700'
                  }`}
                >
                  {slot.start_time}
                  {slot.status !== 'free' && (
                    <span className="block text-[10px] font-normal no-underline">indisponível</span>
                  )}
                </button>
              ))}
            </div>
            <p className="text-xs text-stone-500 mt-3">
              Horários riscados já estão ocupados. Os nomes de quem agendou nunca aparecem aqui.
            </p>
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Continuar
            </button>
          </section>
        )}

        {/* 4 — DADOS */}
        {step === 'data' && service && (
          <section>
            <button onClick={() => setStep('time')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Trocar horário
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-3">4. Seus dados</h2>
            <div className="bg-white rounded-2xl border border-stone-200 p-4 mb-4 text-sm">
              <p><strong>{service.name}</strong> — {brl(service.price_cents)}</p>
              <p className="text-stone-500">
                {formatDateLong(dateISO)} às {time} ({formatDuration(service.duration_minutes)})
              </p>
              <p className="text-stone-500 mt-1">
                Sinal para confirmar: <strong className="text-brand-700">{brl(deposit)}</strong>
              </p>
            </div>
            <label className="block mb-3">
              <span className="text-sm font-semibold text-ink">Seu nome *</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Maria Silva"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
              />
            </label>
            <label className="block mb-3">
              <span className="text-sm font-semibold text-ink">WhatsApp *</span>
              <input
                value={phone}
                onChange={(e) => setPhone(maskPhone(e.target.value))}
                placeholder="(21) 99999-9999"
                inputMode="tel"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
              />
            </label>
            <label className="block mb-4">
              <span className="text-sm font-semibold text-ink">E-mail (opcional)</span>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@email.com"
                inputMode="email"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
              />
              <span className="text-xs text-stone-500">Só usamos para identificar seu pagamento.</span>
            </label>
            <button
              onClick={() => setStep('payment')}
              className="hidden md:block w-full bg-brand-700 text-cream font-semibold rounded-full py-3"
            >
              Continuar para o pagamento
            </button>
          </section>
        )}

        {/* 5 — PAGAMENTO */}
        {step === 'payment' && service && (
          <section>
            <button onClick={() => setStep('data')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Voltar
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-3">5. Pagamento do sinal</h2>
            <div className="bg-white rounded-2xl border-2 border-gold-500 p-4 mb-4">
              <p className="text-sm"><strong>{service.name}</strong> — {brl(service.price_cents)}</p>
              <p className="text-sm text-stone-500">
                {formatDateLong(dateISO)} às {time} • {name}
              </p>
              <p className="mt-3 text-sm text-stone-600">Sinal (50%) para confirmar:</p>
              <p className="font-display font-semibold text-3xl text-brand-700">{brl(deposit)}</p>
              <p className="text-xs text-stone-500 mt-1">
                O restante ({brl(service.price_cents - deposit)}) é pago no dia, no estúdio.
              </p>
            </div>

            <div className="space-y-3 mb-4">
              <button
                onClick={() => setPayMethod('pix')}
                className={`w-full text-left rounded-2xl border p-4 transition active:scale-[0.99] ${
                  payMethod === 'pix' ? 'border-gold-500 bg-cream ring-1 ring-gold-500' : 'border-stone-200 bg-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="w-10 h-10 shrink-0 rounded-xl bg-brand-700 text-cream flex items-center justify-center font-display font-bold text-sm">
                    Pix
                  </span>
                  <span>
                    <span className="block font-semibold text-ink">Pix — QR Code na hora</span>
                    <span className="block text-sm text-stone-500 mt-0.5">
                      Você escaneia o QR Code ou copia o código. A confirmação é automática.
                    </span>
                  </span>
                </span>
              </button>
              <button
                onClick={() => setPayMethod('card')}
                className={`w-full text-left rounded-2xl border p-4 transition active:scale-[0.99] ${
                  payMethod === 'card' ? 'border-gold-500 bg-cream ring-1 ring-gold-500' : 'border-stone-200 bg-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="w-10 h-10 shrink-0 rounded-xl bg-white border border-stone-300 flex items-center justify-center">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
                      <path d="M2.5 9.5h19" />
                      <path d="M6 15h4" />
                    </svg>
                  </span>
                  <span>
                    <span className="block font-semibold text-ink">Cartão de crédito ou débito</span>
                    <span className="block text-sm text-stone-500 mt-0.5">
                      Você paga na tela segura do Mercado Pago e volta para cá. Não digitamos
                      nem guardamos os dados do seu cartão.
                    </span>
                  </span>
                </span>
              </button>
            </div>

            <button
              onClick={handleCreateBooking}
              disabled={creating}
              className="hidden md:block w-full bg-brand-700 text-cream font-semibold rounded-full py-3.5 text-base disabled:opacity-60"
            >
              {creating
                ? 'Reservando seu horário...'
                : payMethod === 'pix'
                  ? `Gerar Pix de ${brl(deposit)}`
                  : `Pagar ${brl(deposit)} com cartão`}
            </button>
            <p className="text-xs text-stone-500 text-center mt-3">
              Ao confirmar, seu horário fica reservado por 30 minutos até o pagamento.
            </p>
          </section>
        )}

        {/* PIX */}
        {step === 'pix' && service && (
          <section className="text-center">
            <h2 className="font-display text-2xl font-semibold text-ink">Pague o sinal via Pix</h2>
            <p className="text-sm text-stone-600 mt-1">
              {service.name} • {formatDateLong(dateISO)} às {time}
            </p>
            <p className="mt-3 text-3xl font-display font-semibold text-brand-700">{brl(depositCents)}</p>
            <p className="text-sm text-stone-600">
              Reserva válida por <strong className="text-ink">{countdown}</strong>
            </p>

            {pixBase64 && (
              <img
                src={`data:image/png;base64,${pixBase64}`}
                alt="QR Code Pix"
                className="w-56 h-56 mx-auto my-5 rounded-2xl border border-stone-200 bg-white p-2"
              />
            )}

            <p className="text-sm font-semibold text-ink mb-2">Ou copie o código Pix:</p>
            <button
              onClick={copyPix}
              className="w-full bg-white border border-stone-300 rounded-xl px-3 py-3 text-xs break-all text-left"
            >
              {pixCopy}
            </button>
            <button
              onClick={copyPix}
              className="mt-3 w-full bg-brand-700 text-cream font-semibold rounded-full py-3"
            >
              {copied ? 'Código copiado!' : 'Copiar código Pix'}
            </button>

            {pixStatus === 'pending' && (
              <>
                <p className="text-sm text-stone-600 mt-4 animate-pulse">
                  Aguardando o pagamento... assim que o Pix for confirmado, seu horário
                  trava automaticamente. Não precisa enviar comprovante.
                </p>
                <p className="text-xs text-stone-500 mt-2">
                  Pode sair para pagar no seu banco e voltar aqui: esta tela atualiza
                  sozinha quando o Pix cair.
                </p>
              </>
            )}
            {pixStatus === 'expired' && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mt-4 text-sm">
                <p className="font-semibold text-amber-800">O prazo da reserva expirou.</p>
                <p className="text-amber-700 mt-1">
                  O horário foi liberado de novo. Se ainda quiser, comece o agendamento
                  novamente — se o Pix já foi pago, fale com o estúdio no WhatsApp.
                </p>
                <button onClick={resetFlow} className="mt-3 font-semibold text-brand-700">
                  Agendar novamente
                </button>
              </div>
            )}
            {pixStatus === 'cancelled' && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 mt-4 text-sm">
                <p className="font-semibold text-red-800">O pagamento não foi confirmado.</p>
                <p className="text-red-700 mt-1">Tente de novo ou chame o estúdio no WhatsApp.</p>
                <button onClick={resetFlow} className="mt-3 font-semibold text-brand-700">
                  Tentar de novo
                </button>
              </div>
            )}
          </section>
        )}

        {/* CONFIRMADO */}
        {step === 'done' && service && (
          <section className="text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-green-100 flex items-center justify-center text-3xl">
              ✓
            </div>
            <h2 className="font-display text-2xl font-semibold text-ink mt-4">
              Horário confirmado!
            </h2>
            <p className="text-base text-ink mt-2">
              Seu horário foi agendado para{' '}
              <strong>
                {formatDateLong(dateISO)} às {time}
              </strong>
            </p>
            <p className="text-sm text-stone-600 mt-2">
              <strong className="text-ink">{service.name}</strong>
              <br />
              Sinal pago: {brl(depositCents)} • Restante no dia: {brl(service.price_cents - depositCents)}
            </p>
            <p className="text-sm text-stone-600 mt-3">
              Toque no botão abaixo para avisar a Rafinha no WhatsApp — a mensagem já vai
              pronta com seu nome, o dia, a hora, o serviço e o valor pago.
            </p>
            <a
              href={whatsappConfirmUrl({
                name,
                serviceName: service.name,
                dateLong: formatDateLong(dateISO),
                time,
                depositBrl: brl(depositCents),
                methodLabel: 'Pix',
              })}
              target="_blank"
              rel="noreferrer"
              className="inline-block mt-5 bg-brand-700 text-cream font-semibold rounded-full px-6 py-3"
            >
              Confirmar no WhatsApp
            </a>
            <br />
            <button onClick={resetFlow} className="mt-4 text-sm font-semibold text-brand-700">
              Fazer outro agendamento
            </button>
          </section>
        )}

        <footer className="text-center text-xs text-stone-500 mt-10">
          {BRAND.name} • {BRAND.address}
          <br />
          <a href="/admin" className="underline">Área da administradora</a>
        </footer>
      </main>

      {/* BOTÃO FIXO — só no celular, em cada passo do agendamento */}
      {step !== 'pix' && step !== 'done' && (
        <div className="fixed bottom-0 inset-x-0 z-40 md:hidden">
          <div className="bg-cream border-t border-stone-200 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="max-w-md mx-auto flex items-center gap-3">
              <span className="flex-1 min-w-0 text-xs text-stone-600 truncate">
                {step === 'service' && (service ? service.name : 'Escolha um serviço')}
                {step === 'date' && (dateISO ? formatDateLong(dateISO) : 'Escolha o dia')}
                {step === 'time' && (time ? `${formatDateLong(dateISO)} às ${time}` : 'Escolha o horário')}
                {step === 'data' && (service ? `${service.name} • ${brl(deposit)} de sinal` : '')}
                {step === 'payment' && (service ? `Sinal: ${brl(deposit)}` : '')}
              </span>
              <button
                onClick={handleCta}
                disabled={(step !== 'data' && step !== 'payment' && !canContinue) || creating}
                className="shrink-0 bg-brand-700 text-cream font-semibold rounded-full px-6 py-3 disabled:opacity-50"
              >
                {ctaLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
