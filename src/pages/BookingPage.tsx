import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Header from '../components/Header';
import BrandPhoto from '../components/BrandPhoto';
import ContactBlock from '../components/ContactBlock';
import { BRAND } from '../config/brand';
import { calcDisplayFeeCents } from '../config/fees';
import { calcAmountNowCents, depositConfigOf, type PaymentKind } from '../config/deposit';
import { POLICY_TEXT, POLICY_TITLE, POLICY_VERSION } from '../config/policy';
import {
  BOOKING_STORAGE_KEY,
  cancelMyBooking,
  clearStoredBooking,
  createCardBooking,
  createPixBooking,
  fetchBusinessHours,
  fetchMyBookings,
  fetchProfessionals,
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
  type Professional,
  type Service,
} from '../lib/api';
import { BOOKING_LIMITS } from '../config/booking-limits';
import {
  brl,
  countdownTo,
  formatDateLong,
  formatDuration,
  isValidCpf,
  maskCpf,
  maskPhone,
  MONTHS_FULL,
  MONTHS_SHORT,
  parseISODate,
  toISODate,
  WEEKDAYS_SHORT,
} from '../lib/format';

type Step = 'service' | 'professional' | 'datetime' | 'policy' | 'data' | 'payment' | 'pix' | 'done';

const NEXT_DAYS = 45;

const STEPS: { key: Step; label: string }[] = [
  { key: 'service', label: 'Serviço' },
  { key: 'professional', label: 'Profissional' },
  { key: 'datetime', label: 'Data e hora' },
  { key: 'policy', label: 'Política' },
  { key: 'data', label: 'Seus dados' },
  { key: 'payment', label: 'Pagamento' },
];

/** Frase curta que explica cada passo — como o painel da Agenda Ágil faz. */
const STEP_HINTS: Partial<Record<Step, string>> = {
  service: 'Escolha o serviço — o valor do sinal aparece em cada cartão.',
  professional: 'Escolha quem vai te atender.',
  datetime: 'Escolha o dia e depois o horário — os dias com underline verde têm vaga.',
  policy: 'Leia a política e confirme para continuar.',
  data: 'Seus dados ficam só entre você e o estúdio.',
  payment: 'Pague o sinal para travar o horário — o restante é pago no dia, no estúdio.',
};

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
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [step, setStep] = useState<Step>('service');
  // Entrada standalone (como a Agenda Ágil): a primeira tela mostra SÓ o
  // hero — o fluxo (serviços, preços, resumo) só aparece depois de tocar
  // em "Agendar horário" (ou "Ver meus agendamentos").
  // Roteamento: / = entrada, /agendar = fluxo. O "started" segue a rota —
  // voltar no navegador volta para a entrada e recarregar em /agendar
  // mantém o fluxo (sem perder a reserva em andamento).
  const location = useLocation();
  const navigate = useNavigate();
  const isFlowRoute = location.pathname === '/agendar';
  const [started, setStarted] = useState(() => window.location.pathname === '/agendar');
  useEffect(() => {
    setStarted(location.pathname === '/agendar');
  }, [location.pathname]);
  // Pagamento confirmado enquanto a cliente estava na entrada (voltou do
  // Pix e pagou no banco): mostra a confirmação no fluxo, em /agendar.
  useEffect(() => {
    if (step === 'done' && location.pathname !== '/agendar') {
      navigate('/agendar', { replace: true });
    }
  }, [step, location.pathname]);
  const [service, setService] = useState<Service | null>(null);
  const [professional, setProfessional] = useState<Professional | null>(null);
  const [dateISO, setDateISO] = useState('');
  const [slots, setSlots] = useState<DaySlot[]>([]);
  const [slotsOpen, setSlotsOpen] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [time, setTime] = useState('');
  // Dados da cliente (passo 4). O nome completo vai para o agendamento.
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [remindersConsent, setRemindersConsent] = useState(false);
  const [showPhoneConfirm, setShowPhoneConfirm] = useState(false);
  // Aceite da política (passo 3). Guardado no agendamento quando as colunas
  // novas existirem (ver db/migrations/2026-12-07-policy-fee.sql).
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [policyAcceptedAt, setPolicyAcceptedAt] = useState('');
  const [payMethod, setPayMethod] = useState<'pix' | 'card'>('pix');
  // Tipo de pagamento: 'deposit' (só o sinal) ou 'full' (valor integral).
  // A opção de 100% só aparece quando o serviço permite (allow_full_payment).
  const [payKind, setPayKind] = useState<PaymentKind>('deposit');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const [bookingId, setBookingId] = useState('');
  const [pixBase64, setPixBase64] = useState('');
  const [pixCopy, setPixCopy] = useState('');
  const [depositCents, setDepositCents] = useState(0);
  // WhatsApp da profissional do agendamento (vem da resposta do pagamento
  // ou do status da reserva) — é para onde vai a confirmação no WhatsApp.
  const [professionalWhatsapp, setProfessionalWhatsapp] = useState<string | null>(null);
  // Taxa cobrada junto com o sinal (0 no fluxo antigo). O depositCents
  // acima é o TOTAL pago (sinal + taxa); o sinal é depositCents - paidFeeCents.
  const [paidFeeCents, setPaidFeeCents] = useState(0);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pixStatus, setPixStatus] = useState<'pending' | 'confirmed' | 'expired' | 'cancelled'>('pending');
  const [countdown, setCountdown] = useState('');
  const pollRef = useRef<number | null>(null);
  // Cancelamento da reserva pendente na tela do Pix: sem saída, a tela
  // restaurada sequestrava a navegação — a cliente não chegava em
  // "Ver meus agendamentos".
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelPhone, setCancelPhone] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // --- calendário (passo 2) --------------------------------------------------
  // Mês exibido no calendário. A disponibilidade de cada dia vem da mesma
  // lógica de sempre (horários do painel + duração do serviço + agendamentos
  // existentes), consultada por getDaySlots — nada mudou no servidor.
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const horizonEnd = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + NEXT_DAYS - 1);
    return d;
  }, [today]);
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [avail, setAvail] = useState<Record<string, { open: boolean; slots: DaySlot[] }>>({});
  const [availServiceId, setAvailServiceId] = useState('');
  const [availProfessionalId, setAvailProfessionalId] = useState('');

  // --- consulta de agendamento por WhatsApp ----------------------------------
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResults, setLookupResults] = useState<MyBooking[] | null>(null);
  const [cancellingId, setCancellingId] = useState('');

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

  /** A cliente pode cancelar pelo site até 4h antes do horário. */
  function canCancelLookup(b: MyBooking): boolean {
    if (b.status !== 'pending' && b.status !== 'confirmed') return false;
    const startsAt = new Date(`${b.booking_date}T${b.start_time}:00`).getTime();
    if (!Number.isFinite(startsAt)) return false;
    return startsAt > Date.now() + BOOKING_LIMITS.cancelDeadlineHours * 3600 * 1000;
  }

  async function handleCancelLookup(b: MyBooking) {
    const digits = lookupPhone.replace(/\D/g, '');
    if (!window.confirm(`Cancelar ${b.service_name} em ${safeFormatDate(b.booking_date)} às ${b.start_time}?`)) {
      return;
    }
    setCancellingId(b.booking_id);
    setLookupError('');
    try {
      await cancelMyBooking(b.booking_id, digits);
      const rows = await fetchMyBookings(digits);
      setLookupResults(rows);
    } catch (err: any) {
      setLookupError(err?.message || 'Não foi possível cancelar agora');
    } finally {
      setCancellingId('');
    }
  }

  function lookupStatusCls(b: MyBooking): string {
    if (b.status === 'confirmed' && b.deposit_status === 'paid') return 'bg-green-100 text-green-800';
    if (b.status === 'cancelled') return 'bg-red-100 text-red-700';
    if (b.status === 'pending') return 'bg-gold-100 text-gold-800';
    return 'bg-stone-100 text-stone-500';
  }

  // --- carrega catálogo, profissionais e grade --------------------------------
  useEffect(() => {
    (async () => {
      try {
        const [s, p, h] = await Promise.all([
          fetchServices(),
          fetchProfessionals(),
          fetchBusinessHours(),
        ]);
        setServices(s);
        setProfessionals(p);
        setHours(h);
      } catch (err: any) {
        setLoadError(err?.message || 'Não foi possível carregar a agenda');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Profissionais que oferecem o serviço escolhido. Hoje cada serviço tem
  // uma profissional; se um dia um serviço tiver mais de uma, o passo
  // "Profissional" aparece para a cliente escolher.
  const serviceProfessionals = useMemo(() => {
    if (!service?.professional_id) return [];
    return professionals.filter((p) => p.id === service.professional_id);
  }, [service, professionals]);

  // Endereço e Maps do estúdio — o salvo no banco (na profissional) quando
  // existir, senão o fixo de src/config/brand.ts. Enquanto o SQL de
  // localização não for aplicado, o banco não devolve endereço e tudo
  // continua vindo do brand.ts, como hoje.
  const studioAddress = useMemo(() => {
    const fromDb = professionals.find((p) => p.address?.trim())?.address?.trim();
    return fromDb || BRAND.address;
  }, [professionals]);
  const studioMapsUrl = useMemo(() => {
    const fromDb = professionals.find((p) => p.maps_url?.trim())?.maps_url?.trim();
    return fromDb || BRAND.mapsUrl;
  }, [professionals]);
  const showProfessionalStep = serviceProfessionals.length > 1;

  // Passos visíveis — o passo "Profissional" some quando só há 1 opção.
  const visibleSteps = useMemo(
    () => STEPS.filter((s) => s.key !== 'professional' || showProfessionalStep),
    [showProfessionalStep],
  );
  const numOf = (key: Step) => visibleSteps.findIndex((s) => s.key === key) + 1;

  // Auto-seleção: com 1 profissional para o serviço, ela já fica escolhida
  // e o passo é pulado (sem atrito). Serviço restaurado (id vazio) não
  // entra aqui — a profissional dele vem do status do agendamento.
  useEffect(() => {
    if (!service?.id) return;
    if (serviceProfessionals.length === 1) {
      setProfessional(serviceProfessionals[0]);
    } else {
      setProfessional((prev) =>
        prev && serviceProfessionals.some((p) => p.id === prev.id) ? prev : null,
      );
    }
  }, [service, serviceProfessionals]);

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
        professional_id: status.professional_id ?? '',
        professional_name: status.professional_name ?? null,
      };
      setService(restoredService);
      if (status.professional_id && status.professional_name) {
        setProfessional({
          id: status.professional_id,
          name: status.professional_name,
          title: null,
        });
      }
      setDateISO(status.booking_date);
      setTime(status.start_time);
      setName(stored?.name || '');
      setPhone(stored?.phone || '');
      setBookingId(status.booking_id);
      setProfessionalWhatsapp(status.professional_whatsapp ?? null);
      // deposit_amount_cents é só o sinal; o total pago é sinal + taxa.
      // Sem a taxa, o título da tela do Pix mostrava R$ 12,00 em vez de
      // R$ 13,07 na reserva restaurada.
      setDepositCents(status.deposit_amount_cents + (status.fee_amount_cents ?? 0));
      setPaidFeeCents(status.fee_amount_cents ?? 0);
      setPayKind(status.payment_kind === 'full' ? 'full' : 'deposit');
      setExpiresAt(status.expires_at);
      // Reserva restaurada (Pix pendente/confirmação): vai direto para o
      // fluxo em /agendar, sem passar pela entrada.
      navigate('/agendar', { replace: true });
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

  // --- disponibilidade do mês exibido ----------------------------------------
  // Trocar de serviço ou de profissional invalida o cache (a grade depende
  // da duração e de quem atende).
  useEffect(() => {
    if (!service) return;
    if (service.id !== availServiceId || (professional?.id ?? '') !== availProfessionalId) {
      setAvail({});
      setAvailServiceId(service.id);
      setAvailProfessionalId(professional?.id ?? '');
    }
  }, [service, availServiceId, professional, availProfessionalId]);

  // Pré-busca a disponibilidade dos dias abertos do mês visível.
  useEffect(() => {
    if (!service || loading) return;
    const missing: string[] = [];
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    for (let day = 1; day <= lastDay; day++) {
      const d = new Date(viewYear, viewMonth, day);
      if (d < today || d > horizonEnd) continue;
      const h = hours.find((x) => x.weekday === d.getDay());
      if (!h?.is_open) continue;
      const iso = toISODate(d);
      if (!avail[iso]) missing.push(iso);
    }
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.allSettled(
      missing.map((iso) =>
        getDaySlots(iso, service.duration_minutes, professional?.id).then((r) => [iso, r] as const),
      ),
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, { open: boolean; slots: DaySlot[] }> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') next[r.value[0]] = r.value[1];
      }
      setAvail((prev) => ({ ...prev, ...next }));
    });
    return () => {
      cancelled = true;
    };
  }, [service, professional, viewYear, viewMonth, hours, loading, today, horizonEnd, avail]);

  // Horários do dia escolhido (do cache do mês, ou busca direta).
  useEffect(() => {
    if (!service || !dateISO) return;
    const cached = avail[dateISO];
    if (cached) {
      setSlots(cached.slots);
      setSlotsOpen(cached.open);
      setSlotsLoading(false);
      return;
    }
    setSlotsLoading(true);
    setSlots([]);
    setTime('');
    getDaySlots(dateISO, service.duration_minutes, professional?.id)
      .then((r) => {
        setAvail((prev) => ({ ...prev, [dateISO]: r }));
        setSlotsOpen(r.open);
        setSlots(r.slots);
      })
      .catch((err) => setFormError(err?.message || 'Não foi possível carregar os horários'))
      .finally(() => setSlotsLoading(false));
  }, [service, professional, dateISO, avail]);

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
        if (status.professional_whatsapp) setProfessionalWhatsapp(status.professional_whatsapp);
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

  // Valor a pagar agora: sinal configurado por serviço (% ou fixo) ou o
  // valor integral, quando a cliente escolhe pagar 100%. O valor final é
  // sempre recalculado no servidor (nunca confie no frontend).
  const depositCfg = depositConfigOf(service);
  const deposit = service ? calcAmountNowCents(service.price_cents, depositCfg, payKind) : 0;
  // Taxa exibida = taxa do modo que o servidor vai aplicar: split (metade)
  // se a profissional tem conta MP conectada; fallback (cheia) se não tem.
  // Sem o flag (resposta antiga em cache), assume split — o comportamento
  // de antes. O total daqui tem que bater com o do Pix/cartão gerado.
  const mpConnected = professional?.mp_connected ?? service?.mp_connected ?? true;
  const feeCents = calcDisplayFeeCents(deposit, payMethod, mpConnected);
  const totalNow = deposit + feeCents;

  // --- avanço de passos --------------------------------------------------------
  const stepIndex = visibleSteps.findIndex((s) => s.key === step);
  const dataValid = () =>
    firstName.trim().length >= 2 &&
    lastName.trim().length >= 2 &&
    isValidCpf(cpf) &&
    (() => {
      const digits = phone.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 11;
    })() &&
    (!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  const canContinue =
    step === 'service'
      ? !!service
      : step === 'professional'
        ? !!professional
        : step === 'datetime'
          ? !!dateISO && !!time
          : step === 'policy'
            ? policyAccepted
            : step === 'data'
              ? true
              : true;

  function goNext() {
    if (step === 'service' && service) setStep(showProfessionalStep ? 'professional' : 'datetime');
    else if (step === 'professional' && professional) setStep('datetime');
    else if (step === 'datetime' && dateISO && time) setStep('policy');
    else if (step === 'policy' && policyAccepted) setStep('data');
    else if (step === 'data') {
      if (!showPhoneConfirm) {
        if (!dataValid()) {
          if (firstName.trim().length < 2 || lastName.trim().length < 2) {
            return setFormError('Informe seu nome e sobrenome');
          }
          if (!isValidCpf(cpf)) {
            return setFormError('Informe um CPF válido');
          }
          const digits = phone.replace(/\D/g, '');
          if (digits.length < 10 || digits.length > 11) {
            return setFormError('Informe um WhatsApp válido com DDD');
          }
          return setFormError('E-mail inválido');
        }
        setFormError('');
        setName(`${firstName.trim()} ${lastName.trim()}`);
        setShowPhoneConfirm(true);
      } else {
        setStep('payment');
      }
    }
  }

  function resetFlow() {
    clearStoredBooking();
    // Volta para a entrada (/); a rota desliga o fluxo.
    navigate('/');
    setStep('service');
    setService(null);
    setProfessional(null);
    setDateISO('');
    setSlots([]);
    setTime('');
    setFirstName('');
    setLastName('');
    setName('');
    setPhone('');
    setCpf('');
    setEmail('');
    setRemindersConsent(false);
    setShowPhoneConfirm(false);
    setPolicyAccepted(false);
    setPolicyAcceptedAt('');
    setPayKind('deposit');
    setFormError('');
    setBookingId('');
    setPixBase64('');
    setPixCopy('');
    setDepositCents(0);
    setPaidFeeCents(0);
    setExpiresAt(null);
    setPixStatus('pending');
    setShowCancelConfirm(false);
    setCancelPhone('');
    setCancelError('');
    setCancelling(false);
  }

  async function handleCreateBooking() {
    if (!service || !dateISO || !time) return;
    const phoneDigits = phone.replace(/\D/g, '');
    if (name.trim().length < 2) return setFormError('Informe seu nome');
    if (!isValidCpf(cpf)) return setFormError('Informe um CPF válido');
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
      professional_id: professional?.id,
      booking_date: dateISO,
      start_time: time,
      customer_name: name.trim(),
      customer_phone: phoneDigits,
      customer_cpf: cpf.replace(/\D/g, ''),
      customer_email: email.trim() || undefined,
      booking_id: bookingId || undefined,
      payment_kind: payKind,
    };
    try {
      if (payMethod === 'pix') {
        const data = await createPixBooking(payload);
        setBookingId(data.booking_id);
        setProfessionalWhatsapp(data.professional_whatsapp ?? null);
        setPixBase64(data.pix_qr_code_base64);
        setPixCopy(data.pix_copy_paste);
        setDepositCents(data.deposit_amount_cents);
        setPaidFeeCents(data.fee_amount_cents ?? 0);
        setExpiresAt(data.expires_at);
        setPixStatus('pending');
        // Guarda a reserva para retomar a tela se a cliente sair do site
        // para pagar no banco e voltar depois (o telefone permite cancelar
        // a reserva pendente direto da tela do Pix).
        saveStoredBooking({ booking_id: data.booking_id, name: name.trim(), phone: phoneDigits });
        window.history.replaceState(null, '', `?reserva=${data.booking_id}`);
        setStep('pix');
      } else {
        const data = await createCardBooking(payload);
        // Guarda a reserva para a página de retorno montar a mensagem do
        // WhatsApp com o nome da cliente.
        saveStoredBooking({ booking_id: data.booking_id, name: name.trim(), phone: phoneDigits });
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

  // Cancela a reserva pendente e volta ao início (a tela do Pix não pode
  // sequestrar a navegação: sem isso a cliente não chega em
  // "Ver meus agendamentos"). O telefone é a chave do cancelamento — vem
  // do formulário ou, na reserva restaurada sem telefone salvo, do campo
  // que aparece na confirmação. Não estorna o sinal (reembolso é manual).
  async function handleCancelReservation() {
    if (!bookingId) return;
    const digits = (phone || cancelPhone).replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 11) {
      setCancelError('Informe o WhatsApp usado no agendamento (DDD + número).');
      return;
    }
    setCancelError('');
    setCancelling(true);
    try {
      await cancelMyBooking(bookingId, digits);
      resetFlow();
    } catch (err: any) {
      setCancelError(err?.message || 'Não foi possível cancelar. Tente de novo ou fale com o estúdio.');
    } finally {
      setCancelling(false);
    }
  }

  // --- calendário: células do mês --------------------------------------------
  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: ({ iso: string; date: Date } | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let day = 1; day <= lastDay; day++) {
      const date = new Date(viewYear, viewMonth, day);
      cells.push({ iso: toISODate(date), date });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const canPrevMonth =
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth > today.getMonth());
  const canNextMonth = (() => {
    const next = new Date(viewYear, viewMonth + 1, 1);
    return next <= horizonEnd;
  })();

  function shiftMonth(delta: number) {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }

  function dayInfo(iso: string, date: Date): {
    state: 'past' | 'closed' | 'loading' | 'free' | 'full';
    free: number;
    total: number;
  } {
    if (date < today || date > horizonEnd) return { state: 'past', free: 0, total: 0 };
    const h = hours.find((x) => x.weekday === date.getDay());
    if (!h?.is_open) return { state: 'closed', free: 0, total: 0 };
    const a = avail[iso];
    if (!a) return { state: 'loading', free: 0, total: 0 };
    if (!a.open) return { state: 'closed', free: 0, total: 0 };
    const free = a.slots.filter((s) => s.status === 'free').length;
    return { state: free > 0 ? 'free' : 'full', free, total: a.slots.length };
  }

  /** Entrada standalone: "Agendar horário" leva para a página do fluxo. */
  function startFlow() {
    navigate('/agendar');
    window.setTimeout(() => {
      document.getElementById('passo-1')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
  }

  function scrollToLookup() {
    navigate('/agendar');
    setStep('service');
    window.setTimeout(() => {
      document.getElementById('consulta')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
  }

  // --- render -----------------------------------------------------------------
  if (loading) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto px-4 py-10 text-center text-stone-500">
          Carregando agenda...
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto px-4 py-10">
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
          ? `Gerar Pix de ${brl(totalNow)}`
          : `Pagar ${brl(totalNow)} com cartão`
      : step === 'data'
        ? showPhoneConfirm
          ? 'Confirmar e continuar'
          : 'Continuar'
        : step === 'policy'
          ? 'Próxima etapa'
          : 'Continuar';

  function handleCta() {
    if (step === 'payment') handleCreateBooking();
    else goNext();
  }

  const selectedDay = dateISO ? parseISODate(dateISO) : null;

  return (
    <div className="min-h-screen">
      <Header />

      {/* HERO — entrada limpa igual à referência: faixa curva decorativa
          no topo atrás da foto circular, frase do slogan em cinza pequeno,
          botão grande em pílula, link sublinhado e botões empilhados de
          largura cheia. Sem título grande. Localização só aparece quando
          há Maps URL (do banco ou do brand.ts). */}
      {!isFlowRoute && (
        <section id="hero" className="relative bg-white">
          <div aria-hidden="true" className="hero-band absolute inset-x-0 top-0 h-[190px] bg-gold-200" />
          <div className="relative max-w-md mx-auto px-5 pt-12 pb-10 text-center">
            <BrandPhoto className="w-44 h-44 text-5xl mx-auto shadow-xl" />
            <p className="text-sm text-stone-500 mt-10">{BRAND.heroPhrase}</p>
            <button
              onClick={startFlow}
              className="inline-block mt-6 bg-gold-500 text-ink font-semibold rounded-full px-10 py-3.5 text-base"
            >
              Agendar horário
            </button>
            <div>
              <button
                onClick={scrollToLookup}
                className="inline-block mt-4 text-sm font-semibold text-brand-700 underline underline-offset-2"
              >
                Ver meus agendamentos
              </button>
            </div>
            <hr className="border-stone-200 my-6" />
            <div className="space-y-3">
              <a
                href={BRAND.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 bg-white border border-stone-300 rounded-full px-4 py-3 text-sm font-semibold text-ink shadow-sm"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="currentColor">
                  <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm0 2a8 8 0 1 1-4.1 14.9l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 0 1 12 4Zm-3.4 4.6c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.5 1.1 2.6c.1.2 1.9 2.9 4.6 4 .6.3 1.1.4 1.5.6.6.2 1.2.2 1.6.1.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-2.2-1.1c-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.6 7.6 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.5-.6c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-1-2.4c-.2-.6-.5-.6-.8-.6Z" />
                </svg>
                WhatsApp
              </a>
              {studioMapsUrl ? (
                <a
                  href={studioMapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center gap-2 bg-white border border-stone-300 rounded-full px-4 py-3 text-sm font-semibold text-ink shadow-sm"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="currentColor">
                    <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
                  </svg>
                  Localização
                </a>
              ) : null}
              <a
                href={BRAND.instagramUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 bg-white border border-stone-300 rounded-full px-4 py-3 text-sm font-semibold text-ink shadow-sm"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
                </svg>
                Instagram
              </a>
            </div>
          </div>
        </section>
      )}

      {started && (
      <div className="mx-auto max-w-md md:max-w-2xl lg:max-w-5xl px-4">
        <div className="lg:flex lg:items-start lg:gap-6">
          <main className="flex-1 min-w-0 py-6 pb-28 md:pb-16">
        {step !== 'pix' && step !== 'done' && (
          <div id="passo-1" className="scroll-mt-20">
            <ol className="flex items-center gap-1 mb-6">
              {visibleSteps.map((s, i) => {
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
                    {i < visibleSteps.length - 1 && <span className="w-2 md:w-3 h-px bg-stone-300 shrink-0" />}
                  </li>
                );
              })}
            </ol>
            {STEP_HINTS[step] && (
              <p className="text-sm text-stone-600 -mt-3 mb-5">{STEP_HINTS[step]}</p>
            )}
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
            <h2 className="font-display text-xl font-semibold text-ink mb-1">{numOf('service')}. Escolha o serviço</h2>
            <p className="text-sm text-stone-600 mb-3">
              Pague o sinal para garantir o horário — o restante é pago no dia, no estúdio.
            </p>
            <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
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
                    {s.photo_url ? (
                      <img src={s.photo_url} alt="" className="w-14 h-14 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <span className="w-14 h-14 shrink-0 rounded-xl bg-brand-700 text-cream flex items-center justify-center font-display font-semibold text-base">
                        {initialsFor(s.name)}
                      </span>
                    )}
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
                        sinal: {brl(calcAmountNowCents(s.price_cents, depositConfigOf(s), 'deposit'))}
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
            <div id="consulta" className="mt-6 bg-white rounded-2xl border border-stone-200 p-4 scroll-mt-20">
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
                          {b.professional_name && (
                            <p className="text-stone-500">com {b.professional_name}</p>
                          )}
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
                              {(b.fee_amount_cents ?? 0) > 0 && (
                                <> • Taxa {brl(b.fee_amount_cents ?? 0)}</>
                              )}
                            </span>
                          </p>
                          {b.status === 'pending' && b.payment_method === 'pix' && (
                            <button
                              onClick={() => {
                                saveStoredBooking({
                                  booking_id: b.booking_id,
                                  name: b.customer_name,
                                });
                                window.location.assign(`/agendar?reserva=${b.booking_id}`);
                              }}
                              className="mt-2 font-semibold text-brand-700"
                            >
                              Retomar pagamento →
                            </button>
                          )}
                          {canCancelLookup(b) && (
                            <button
                              onClick={() => handleCancelLookup(b)}
                              disabled={cancellingId === b.booking_id}
                              className="mt-2 ml-4 font-semibold text-red-600 disabled:opacity-60"
                            >
                              {cancellingId === b.booking_id ? 'Cancelando...' : 'Cancelar'}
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

        {/* 2 — PROFISSIONAL (só aparece quando o serviço tem mais de uma) */}
        {step === 'professional' && service && (
          <section>
            <button onClick={() => setStep('service')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Trocar serviço
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-1">{numOf('professional')}. Escolha a profissional</h2>
            <p className="text-sm text-stone-600 mb-3">
              Serviço: <strong className="text-ink">{service.name}</strong> • {brl(service.price_cents)}
            </p>
            <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
              {serviceProfessionals.map((p) => {
                const selected = professional?.id === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setProfessional(p)}
                    className={`w-full text-left bg-white rounded-2xl border p-3.5 shadow-sm transition active:scale-[0.98] flex gap-3 ${
                      selected
                        ? 'border-gold-500 bg-cream ring-1 ring-gold-500'
                        : 'border-stone-200 hover:border-gold-400'
                    }`}
                  >
                    <span className="w-14 h-14 shrink-0 rounded-xl bg-brand-700 text-cream flex items-center justify-center font-display font-semibold text-base">
                      {initialsFor(p.name)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-ink leading-snug">{p.name}</span>
                      {p.title && (
                        <span className="block text-sm text-stone-500 mt-0.5">{p.title}</span>
                      )}
                    </span>
                    {selected && (
                      <span className="mt-1.5 ml-auto w-5 h-5 shrink-0 rounded-full bg-gold-500 text-ink flex items-center justify-center text-xs font-bold">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {serviceProfessionals.length === 0 && (
              <p className="text-sm text-stone-500">Nenhuma profissional disponível para este serviço no momento.</p>
            )}
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Continuar
            </button>
          </section>
        )}

        {/* 2 — DATA E HORA (tela única) */}
        {step === 'datetime' && service && (
          <section>
            <button onClick={() => setStep(showProfessionalStep ? 'professional' : 'service')} className="text-sm text-brand-700 font-semibold mb-3">
              ← {showProfessionalStep ? 'Trocar profissional' : 'Trocar serviço'}
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-1">{numOf('datetime')}. Escolha o dia e o horário</h2>
            {professional ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-3.5 mb-4 flex items-center gap-3">
                <BrandPhoto className="w-14 h-14 text-xl shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-ink leading-snug">{professional.name}</p>
                  {professional.title && (
                    <p className="text-sm text-stone-500">{professional.title}</p>
                  )}
                  <p className="text-sm text-stone-500">
                    {service.name} • {brl(service.price_cents)}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-stone-600 mb-3">
                Serviço: <strong className="text-ink">{service.name}</strong> • {brl(service.price_cents)}
              </p>
            )}

            <div className="bg-white rounded-2xl border border-stone-200 p-3.5">
              <div className="flex items-center justify-between mb-2">
                <button
                  onClick={() => shiftMonth(-1)}
                  disabled={!canPrevMonth}
                  aria-label="Mês anterior"
                  className="w-8 h-8 rounded-full border border-stone-300 font-semibold disabled:opacity-30"
                >
                  ←
                </button>
                <p className="font-display font-semibold text-ink capitalize">
                  {MONTHS_FULL[viewMonth]} de {viewYear}
                </p>
                <button
                  onClick={() => shiftMonth(1)}
                  disabled={!canNextMonth}
                  aria-label="Próximo mês"
                  className="w-8 h-8 rounded-full border border-stone-300 font-semibold disabled:opacity-30"
                >
                  →
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAYS_SHORT.map((w) => (
                  <span key={w} className="text-[11px] font-semibold uppercase text-stone-400 py-1">
                    {w}
                  </span>
                ))}
                {calendarCells.map((cell, i) => {
                  if (!cell) return <span key={`blank-${i}`} />;
                  const info = dayInfo(cell.iso, cell.date);
                  const isSelected = dateISO === cell.iso;
                  const disabled = info.state === 'past' || info.state === 'closed' || info.state === 'full';
                  return (
                    <button
                      key={cell.iso}
                      disabled={disabled}
                      onClick={() => setDateISO(cell.iso)}
                      title={
                        info.state === 'free'
                          ? `${info.free} horário${info.free === 1 ? '' : 's'} livre${info.free === 1 ? '' : 's'}`
                          : undefined
                      }
                      className={`rounded-lg py-1.5 px-0.5 min-w-0 ${
                        isSelected
                          ? 'bg-gold-500 text-ink ring-2 ring-gold-600'
                          : info.state === 'free'
                            ? 'bg-white border border-stone-200 text-ink hover:border-green-600'
                            : info.state === 'loading'
                              ? 'bg-white border border-stone-200 text-stone-800'
                              : info.state === 'closed' || info.state === 'full'
                                ? 'bg-red-50 text-red-400 cursor-not-allowed'
                                : 'bg-stone-100 text-stone-300 cursor-not-allowed'
                      }`}
                    >
                      <span className="block text-sm font-semibold leading-tight">
                        {cell.date.getDate()}
                      </span>
                      {info.state === 'free' && (
                        <span
                          className={`block h-[3px] rounded-full mx-2 mt-1 ${
                            isSelected ? 'bg-ink' : 'bg-green-600'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-stone-500 mt-2.5">
                Dias com underline verde têm horário livre — toque no dia para ver os horários. Dias em vermelho: sem horário ou estúdio fechado.
              </p>
            </div>

            {dateISO && selectedDay && (
              <div className="mt-4">
                <h3 className="font-semibold text-ink">
                  Escolha o horário para {selectedDay.getDate()} de {MONTHS_FULL[selectedDay.getMonth()]}
                </h3>
                {slotsLoading && <p className="text-sm text-stone-500 mt-2">Carregando horários...</p>}
                {!slotsLoading && !slotsOpen && (
                  <p className="text-sm text-stone-500 mt-2">Estúdio fechado neste dia.</p>
                )}
                {!slotsLoading && slotsOpen && slots.length > 0 && (
                  <p className="text-sm text-stone-600 mt-1">
                    {slots.filter((s) => s.status === 'free').length} horários disponíveis
                  </p>
                )}
                {!slotsLoading && slotsOpen && slots.length === 0 && (
                  <p className="text-sm text-stone-500 mt-2">Nenhum horário livre neste dia.</p>
                )}
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2 mt-3">
                  {slots.map((slot) => (
                    <button
                      key={slot.start_time}
                      disabled={slot.status !== 'free'}
                      onClick={() => setTime(slot.start_time)}
                      className={`rounded-xl border py-2.5 font-semibold transition active:scale-[0.97] ${
                        slot.status !== 'free'
                          ? 'bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed line-through'
                          : time === slot.start_time
                            ? 'bg-gold-500 border-gold-500 text-ink'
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
              </div>
            )}
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Continuar
            </button>
          </section>
        )}

        {/* 3 — POLÍTICA DA EMPRESA */}
        {step === 'policy' && service && (
          <section>
            <button onClick={() => setStep('datetime')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Trocar data e horário
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-1">{POLICY_TITLE}</h2>
            <p className="text-sm text-stone-600 mb-3">
              {`${service.name}${professional ? ` com ${professional.name}` : ''} • ${formatDateLong(dateISO)} às ${time}`}
            </p>
            <div className="bg-white rounded-2xl border border-stone-200 p-4 max-h-64 overflow-y-auto text-sm text-stone-700 space-y-3">
              {POLICY_TEXT.split('\n\n').map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>
            <label className="flex items-start gap-3 mt-4 bg-white rounded-2xl border border-stone-200 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={policyAccepted}
                onChange={(e) => {
                  setPolicyAccepted(e.target.checked);
                  setPolicyAcceptedAt(e.target.checked ? new Date().toISOString() : '');
                }}
                className="mt-0.5 w-5 h-5 shrink-0 accent-[#2a1d14]"
              />
              <span className="text-sm font-semibold text-ink">
                Concordo com a política da empresa
              </span>
            </label>
            <p className="text-xs text-stone-500 mt-2">
              Versão da política: {POLICY_VERSION}. O aceite fica registrado no seu agendamento.
            </p>
            <button
              onClick={goNext}
              disabled={!canContinue}
              className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3 disabled:opacity-50"
            >
              Próxima etapa
            </button>
          </section>
        )}

        {/* 4 — SEUS DADOS */}
        {step === 'data' && service && (
          <section>
            {!showPhoneConfirm ? (
              <>
                <button onClick={() => setStep('policy')} className="text-sm text-brand-700 font-semibold mb-3">
                  ← Voltar para a política
                </button>
                <h2 className="font-display text-xl font-semibold text-ink mb-3">{numOf('data')}. Seus dados</h2>
                <div className="bg-white rounded-2xl border border-stone-200 p-4 mb-4 text-sm">
                  <p><strong>{service.name}</strong> — {brl(service.price_cents)}</p>
                  {professional && (
                    <p className="text-stone-500">com {professional.name}</p>
                  )}
                  <p className="text-stone-500">
                    {formatDateLong(dateISO)} às {time} ({formatDuration(service.duration_minutes)})
                  </p>
                  <p className="text-stone-500 mt-1">
                    {payKind === 'full' ? 'Pagamento integral' : 'Sinal para confirmar'}:{' '}
                    <strong className="text-brand-700">{brl(deposit)}</strong>
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <label className="block min-w-0">
                    <span className="text-sm font-semibold text-ink">Nome *</span>
                    <input
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Maria"
                      autoComplete="given-name"
                      className="mt-1 w-full min-w-0 rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="text-sm font-semibold text-ink">Sobrenome *</span>
                    <input
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Silva"
                      autoComplete="family-name"
                      className="mt-1 w-full min-w-0 rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
                    />
                  </label>
                </div>
                <label className="block mb-3">
                  <span className="text-sm font-semibold text-ink">CPF *</span>
                  <input
                    value={cpf}
                    onChange={(e) => setCpf(maskCpf(e.target.value))}
                    placeholder="000.000.000-00"
                    inputMode="numeric"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500 bg-white"
                  />
                  <span className="text-xs text-stone-500">Usamos só para identificar o seu agendamento e o pagamento.</span>
                </label>
                <label className="block mb-3">
                  <span className="text-sm font-semibold text-ink">WhatsApp *</span>
                  <span className="mt-1 flex rounded-xl border border-stone-300 bg-white overflow-hidden focus-within:border-brand-500">
                    <span className="shrink-0 flex items-center gap-1 px-3 py-2.5 text-sm font-semibold text-stone-700 bg-stone-50 border-r border-stone-300">
                      🇧🇷 +55
                    </span>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(maskPhone(e.target.value))}
                      placeholder="(11) 91234-5678"
                      inputMode="tel"
                      autoComplete="tel-national"
                      className="flex-1 min-w-0 px-3 py-2.5 outline-none"
                    />
                  </span>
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
                <div className="flex items-center justify-between gap-3 bg-white rounded-2xl border border-stone-200 p-4 mb-4">
                  <span className="text-sm font-semibold text-ink">
                    Concordo em receber lembretes por WhatsApp
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={remindersConsent}
                    aria-label="Receber lembretes por WhatsApp"
                    onClick={() => setRemindersConsent((v) => !v)}
                    className={`w-11 h-6 shrink-0 rounded-full p-0.5 transition ${remindersConsent ? 'bg-brand-700' : 'bg-stone-300'}`}
                  >
                    <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${remindersConsent ? 'translate-x-5' : ''}`} />
                  </button>
                </div>
                <p className="text-xs text-stone-500 text-center mb-1">
                  Ao continuar você concorda com a{' '}
                  <a href="/privacidade" target="_blank" rel="noreferrer" className="underline font-semibold text-brand-700">
                    política de privacidade
                  </a>
                  .
                </p>
                <button
                  onClick={goNext}
                  className="hidden md:block w-full mt-3 bg-brand-700 text-cream font-semibold rounded-full py-3"
                >
                  Continuar
                </button>
              </>
            ) : (
              <>
                <h2 className="font-display text-xl font-semibold text-ink mb-3">{numOf('data')}. Seus dados</h2>
                <div className="bg-white rounded-2xl border-2 border-gold-500 p-5 text-center">
                  <p className="font-display text-xl font-semibold text-ink">
                    Olá, {firstName.trim()}. Seu telefone está correto?
                  </p>
                  <p className="font-display text-2xl font-semibold text-brand-700 mt-2">
                    +55 {phone}
                  </p>
                  <p className="text-sm text-stone-600 mt-3">
                    {`${service.name}${professional ? ` com ${professional.name}` : ''} • ${formatDateLong(dateISO)}, ${time}`}
                  </p>
                  <button
                    onClick={() => setShowPhoneConfirm(false)}
                    className="mt-4 text-sm font-semibold text-brand-700"
                  >
                    Corrigir número
                  </button>
                </div>
                <button
                  onClick={goNext}
                  className="hidden md:block w-full mt-4 bg-brand-700 text-cream font-semibold rounded-full py-3"
                >
                  Confirmar e continuar
                </button>
              </>
            )}
          </section>
        )}

        {/* 5 — PAGAMENTO */}
        {step === 'payment' && service && (
          <section>
            <button onClick={() => setStep('data')} className="text-sm text-brand-700 font-semibold mb-3">
              ← Voltar
            </button>
            <h2 className="font-display text-xl font-semibold text-ink mb-3">{numOf('payment')}. Pagamento do sinal</h2>
            <div className="bg-white rounded-2xl border-2 border-gold-500 p-4 mb-4 text-sm">
              <p><strong>{service.name}</strong> — {brl(service.price_cents)}</p>
              {professional && (
                <p className="text-stone-500">com {professional.name}</p>
              )}
              <p className="text-stone-500">
                {formatDateLong(dateISO)} às {time} • {name}
              </p>
              <div className="border-t border-stone-200 pt-2.5 mt-3 space-y-1.5">
                <p className="flex justify-between">
                  <span className="text-stone-600">
                    {payKind === 'full' ? 'Pagamento integral' : 'Sinal do serviço'}
                  </span>
                  <span>{brl(deposit)}</span>
                </p>
                {feeCents > 0 && (
                  <p className="flex justify-between">
                    <span className="text-stone-600">Taxa de serviço</span>
                    <span>{brl(feeCents)}</span>
                  </p>
                )}
                <p className="flex justify-between items-baseline font-semibold">
                  <span>Total a pagar agora</span>
                  <span className="font-display text-xl text-brand-700">{brl(totalNow)}</span>
                </p>
              </div>
              <p className="text-xs text-stone-500 mt-2">
                {payKind === 'full'
                  ? 'Pagamento integral — nada a pagar no dia, no estúdio.'
                  : `O restante (${brl(service.price_cents - deposit)}) é pago no dia, no estúdio.`}
              </p>
            </div>

            {/* Escolha: só o sinal ou o valor integral (quando o serviço permite). */}
            {depositCfg.allow_full_payment && (
              <div className="space-y-3 mb-4">
                <button
                  onClick={() => setPayKind('deposit')}
                  className={`w-full text-left rounded-2xl border p-4 transition active:scale-[0.99] ${
                    payKind === 'deposit' ? 'border-gold-500 bg-cream ring-1 ring-gold-500' : 'border-stone-200 bg-white'
                  }`}
                >
                  <span className="block font-semibold text-ink">
                    Pagar só o sinal — {brl(calcAmountNowCents(service.price_cents, depositCfg, 'deposit'))}
                  </span>
                  <span className="block text-sm text-stone-500 mt-0.5">
                    O restante ({brl(service.price_cents - calcAmountNowCents(service.price_cents, depositCfg, 'deposit'))}) é pago no dia, no estúdio.
                  </span>
                </button>
                <button
                  onClick={() => setPayKind('full')}
                  className={`w-full text-left rounded-2xl border p-4 transition active:scale-[0.99] ${
                    payKind === 'full' ? 'border-gold-500 bg-cream ring-1 ring-gold-500' : 'border-stone-200 bg-white'
                  }`}
                >
                  <span className="block font-semibold text-ink">
                    Pagar o valor integral — {brl(service.price_cents)}
                  </span>
                  <span className="block text-sm text-stone-500 mt-0.5">
                    Quita o serviço agora — nada a pagar no dia.
                  </span>
                </button>
              </div>
            )}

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
                  ? `Gerar Pix de ${brl(totalNow)}`
                  : `Pagar ${brl(totalNow)} com cartão`}
            </button>
            <p className="text-xs text-stone-500 text-center mt-3">
              Ao confirmar, seu horário fica reservado por 30 minutos até o pagamento.
            </p>
          </section>
        )}

        {/* PIX */}
        {step === 'pix' && service && (
          <section className="text-center">
            <h2 className="font-display text-2xl font-semibold text-ink">
              {payKind === 'full' ? 'Pague o valor integral via Pix' : 'Pague o sinal via Pix'}
            </h2>
            <p className="text-sm text-stone-600 mt-1">
              {`${service.name}${professional ? ` com ${professional.name}` : ''} • ${formatDateLong(dateISO)} às ${time}`}
            </p>
            <p className="mt-3 text-3xl font-display font-semibold text-brand-700">{brl(depositCents)}</p>
            {paidFeeCents > 0 && (
              <p className="text-sm text-stone-600">
                Sinal {brl(depositCents - paidFeeCents)} + taxa de serviço {brl(paidFeeCents)}
              </p>
            )}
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
                  Aguardando confirmação... assim que o Pix for confirmado, seu horário
                  trava automaticamente. Não precisa enviar comprovante.
                </p>
                <p className="text-xs text-stone-500 mt-2">
                  Pode sair para pagar no seu banco e voltar aqui: esta tela atualiza
                  sozinha quando o Pix cair.
                </p>
                <p className="text-sm text-stone-600 mt-4">
                  Toque no botão abaixo para avisar a {professional?.name?.trim().split(' ')[0] || 'Rafinha'} no
                  WhatsApp — a mensagem já vai pronta com seu nome, o dia, a hora, o serviço e o valor do sinal.
                </p>
                <a
                  href={whatsappConfirmUrl({
                    name,
                    serviceName: service.name,
                    professionalName: professional?.name,
                    phone: professionalWhatsapp ?? undefined,
                    dateLong: formatDateLong(dateISO),
                    time,
                    depositBrl: brl(depositCents - paidFeeCents),
                    methodLabel: 'Pix',
                    fullPayment: payKind === 'full',
                    pending: true,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-3 bg-brand-700 text-cream font-semibold rounded-full px-6 py-3"
                >
                  Avisar a {professional?.name?.trim().split(' ')[0] || 'Rafinha'} no WhatsApp
                </a>
                {!showCancelConfirm ? (
                  <div>
                    <button
                      onClick={() => setShowCancelConfirm(true)}
                      className="mt-4 text-sm font-semibold text-red-700"
                    >
                      Cancelar reserva
                    </button>
                  </div>
                ) : (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-4 mt-4 text-sm text-left">
                    <p className="font-semibold text-red-800">Cancelar esta reserva?</p>
                    <p className="text-red-700 mt-1">
                      O horário será liberado para outra cliente. Se já pagou o Pix, fale com o estúdio no
                      WhatsApp — o cancelamento não estorna o sinal automaticamente.
                    </p>
                    {!phone.replace(/\D/g, '') && (
                      <input
                        value={cancelPhone}
                        onChange={(e) => setCancelPhone(e.target.value)}
                        inputMode="tel"
                        placeholder="Seu WhatsApp com DDD"
                        className="w-full mt-3 bg-white border border-stone-300 rounded-xl px-3 py-2.5 text-sm"
                      />
                    )}
                    {cancelError && <p className="text-red-700 mt-2">{cancelError}</p>}
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={handleCancelReservation}
                        disabled={cancelling}
                        className="flex-1 bg-red-700 text-white font-semibold rounded-full py-2.5 disabled:opacity-60"
                      >
                        {cancelling ? 'Cancelando...' : 'Sim, cancelar'}
                      </button>
                      <button
                        onClick={() => {
                          setShowCancelConfirm(false);
                          setCancelError('');
                        }}
                        className="flex-1 bg-white border border-stone-300 font-semibold rounded-full py-2.5"
                      >
                        Voltar
                      </button>
                    </div>
                  </div>
                )}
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
              {professional && (
                <>
                  <br />
                  com {professional.name}
                </>
              )}
              <br />
              {payKind === 'full' ? (
                <>
                  Pagamento integral: {brl(depositCents - paidFeeCents)}
                  {paidFeeCents > 0 && <> • Taxa: {brl(paidFeeCents)}</>} • Nada a pagar no dia
                </>
              ) : (
                <>
                  Sinal pago: {brl(depositCents - paidFeeCents)}
                  {paidFeeCents > 0 && <> • Taxa: {brl(paidFeeCents)}</>}
                  {' • '}Restante no dia: {brl(service.price_cents - (depositCents - paidFeeCents))}
                </>
              )}
            </p>
            <p className="text-sm text-stone-600 mt-3">
              Toque no botão abaixo para avisar a {professional?.name?.trim().split(' ')[0] || 'Rafinha'} no
              WhatsApp — a mensagem já vai pronta com seu nome, o dia, a hora, o serviço e o valor pago.
            </p>
            <a
              href={whatsappConfirmUrl({
                name,
                serviceName: service.name,
                professionalName: professional?.name,
                phone: professionalWhatsapp ?? undefined,
                dateLong: formatDateLong(dateISO),
                time,
                depositBrl: brl(depositCents - paidFeeCents),
                methodLabel: 'Pix',
                fullPayment: payKind === 'full',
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
          </main>
          {step !== 'pix' && step !== 'done' && (
            <aside className="hidden lg:block w-80 shrink-0 sticky top-20 py-6">
              <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-sm">
                <h3 className="font-display font-semibold text-ink">Seu agendamento</h3>
                {service ? (
                  <>
                    <p className="mt-2 font-semibold text-ink">{service.name}</p>
                    {professional && (
                      <p className="text-sm text-stone-500">
                        com {professional.name}
                        {professional.title ? ` • ${professional.title}` : ''}
                      </p>
                    )}
                    <p className="text-sm text-stone-500">
                      {dateISO
                        ? time
                          ? `${formatDateLong(dateISO)} às ${time}`
                          : `${formatDateLong(dateISO)} • escolha o horário`
                        : 'Escolha o dia e o horário'}
                    </p>
                    <div className="border-t border-stone-200 mt-3 pt-3 space-y-1.5 text-sm">
                      <p className="flex justify-between">
                        <span className="text-stone-600">Valor do serviço</span>
                        <span>{brl(service.price_cents)}</span>
                      </p>
                      <p className="flex justify-between">
                        <span className="text-stone-600">
                          {payKind === 'full' ? 'Pagamento integral' : 'Sinal do serviço'}
                        </span>
                        <span>{brl(deposit)}</span>
                      </p>
                      {feeCents > 0 && (
                        <p className="flex justify-between">
                          <span className="text-stone-600">Taxa de serviço</span>
                          <span>{brl(feeCents)}</span>
                        </p>
                      )}
                      <p className="flex justify-between items-baseline font-semibold">
                        <span>Total a pagar agora</span>
                        <span className="font-display text-xl text-brand-700">{brl(totalNow)}</span>
                      </p>
                      <p className="text-xs text-stone-500">
                        {payKind === 'full'
                          ? 'Nada a pagar no dia, no estúdio.'
                          : `Restante no estúdio: ${brl(service.price_cents - deposit)}`}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-stone-500 mt-2">
                    Escolha um serviço para ver os valores aqui — o sinal e o total ficam sempre visíveis.
                  </p>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
      )}

      <ContactBlock />

      <footer className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto text-center text-xs text-stone-500 pb-28 md:pb-10 px-4">
        {BRAND.name} • {studioAddress}
        <br />
        <a href="/privacidade" className="underline">Política de privacidade</a>
        {' • '}
        <a href="/admin" className="underline">Área da administradora</a>
      </footer>

      {/* BOTÃO FIXO — só no celular, em cada passo do agendamento */}
      {started && step !== 'pix' && step !== 'done' && (
        <div className="fixed bottom-0 inset-x-0 z-40 md:hidden">
          <div className="bg-cream border-t border-stone-200 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto flex items-center gap-3">
              <span className="flex-1 min-w-0 text-xs text-stone-600">
                <span className="block truncate">
                  {step === 'service' && (service ? service.name : 'Escolha um serviço')}
                  {step === 'professional' && (professional ? professional.name : 'Escolha a profissional')}
                  {step === 'datetime' && (dateISO && time ? `${formatDateLong(dateISO)} às ${time}` : dateISO ? 'Escolha o horário' : 'Escolha o dia')}
                  {step === 'policy' && (policyAccepted ? 'Política aceita' : 'Leia e aceite a política')}
                  {step === 'data' && (showPhoneConfirm ? 'Confirme seu telefone' : service ? service.name : '')}
                  {step === 'payment' && (service ? service.name : '')}
                </span>
                {service && (
                  <span className="block truncate font-semibold text-gold-800">
                    Agora {brl(totalNow)} • No dia{' '}
                    {payKind === 'full' ? brl(0) : brl(service.price_cents - deposit)}
                  </span>
                )}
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
