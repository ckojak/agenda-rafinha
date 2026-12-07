import { useEffect, useState } from 'react';
import Header from '../components/Header';
import {
  adminLogin,
  adminLogout,
  checkSession,
  fetchAdminBusinessHours,
  fetchAllServices,
  fetchBookingsForDate,
  fetchBookingsForMonth,
  fetchMpConnection,
  markPayout,
  saveBusinessHours,
  saveService,
  updateBooking,
  type BookingRow,
  type BusinessHour,
  type MpConnection,
  type Service,
} from '../lib/api';
import { brl, formatDateLong, formatDuration, MONTHS_SHORT, toISODate, WEEKDAYS_FULL } from '../lib/format';

type Tab = 'agenda' | 'services' | 'hours' | 'finance' | 'payments';

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Aguardando sinal', cls: 'bg-amber-100 text-amber-800' },
  confirmed: { label: 'Confirmado', cls: 'bg-green-100 text-green-800' },
  cancelled: { label: 'Cancelado', cls: 'bg-red-100 text-red-700' },
  expired: { label: 'Expirado', cls: 'bg-stone-200 text-stone-600' },
  no_show: { label: 'Faltou', cls: 'bg-stone-200 text-stone-600' },
};

export default function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<Tab>('agenda');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [dayISO, setDayISO] = useState(toISODate(new Date()));
  const [dayBookings, setDayBookings] = useState<BookingRow[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);

  const [services, setServices] = useState<Service[]>([]);
  const [editingService, setEditingService] = useState<Partial<Service> | null>(null);
  const [serviceForm, setServiceForm] = useState({ name: '', description: '', price: '', duration: '', is_active: true });

  const [hours, setHours] = useState<BusinessHour[]>([]);

  const [monthBookings, setMonthBookings] = useState<BookingRow[]>([]);
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [payoutSaving, setPayoutSaving] = useState('');
  const [payoutError, setPayoutError] = useState('');

  // Mercado Pago da vendedora (Split 1:1) — só status, nunca tokens.
  const [mpStatus, setMpStatus] = useState<MpConnection | null>(null);

  useEffect(() => {
    checkSession().then(setAuthed).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadDay(dayISO);
    loadServices();
    loadHours();
    loadMonth(monthCursor.year, monthCursor.month);
    fetchMpConnection().then(setMpStatus).catch(() => setMpStatus(null));
    // Volta do OAuth: ?tab=pagamentos&mp=conectado|erro|erro_config
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'pagamentos') setTab('payments');
    const mp = params.get('mp');
    if (mp === 'conectado') setNotice('Mercado Pago conectado! Os próximos sinais caem direto na conta da Rafinha.');
    else if (mp === 'erro_config') setError('Faltam as variáveis MP_APP_CLIENT_ID e MP_APP_CLIENT_SECRET na Vercel.');
    else if (mp === 'erro') setError('Não foi possível conectar o Mercado Pago. Tente de novo.');
    if (mp) window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  async function loadDay(iso: string) {
    setLoadingDay(true);
    setError('');
    try {
      setDayBookings(await fetchBookingsForDate(iso));
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
      else setError(err?.message || 'Erro ao carregar a agenda');
    } finally {
      setLoadingDay(false);
    }
  }

  async function loadServices() {
    try {
      setServices(await fetchAllServices());
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadHours() {
    try {
      setHours(await fetchAdminBusinessHours());
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadMonth(year: number, month: number) {
    try {
      setMonthBookings(await fetchBookingsForMonth(year, month));
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      await adminLogin(password);
      setPassword('');
      setAuthed(true);
    } catch {
      setLoginError('Senha incorreta');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await adminLogout().catch(() => {});
    setAuthed(false);
  }

  function flash(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  }

  async function changeBooking(b: BookingRow, patch: Partial<{ status: string; deposit_status: string; cancel_reason: string }>) {
    try {
      await updateBooking(b.booking_id, patch);
      flash('Agendamento atualizado.');
      loadDay(dayISO);
      loadMonth(monthCursor.year, monthCursor.month);
    } catch (err: any) {
      setError(err?.message || 'Erro ao atualizar');
    }
  }

  function openServiceForm(s?: Service) {
    if (s) {
      setEditingService(s);
      setServiceForm({
        name: s.name,
        description: s.description || '',
        price: (s.price_cents / 100).toFixed(2).replace('.', ','),
        duration: String(s.duration_minutes),
        is_active: s.is_active,
      });
    } else {
      setEditingService({});
      setServiceForm({ name: '', description: '', price: '', duration: '', is_active: true });
    }
  }

  async function submitServiceForm(e: React.FormEvent) {
    e.preventDefault();
    const priceCents = Math.round(Number(serviceForm.price.replace(',', '.')) * 100);
    const duration = Number(serviceForm.duration);
    if (!serviceForm.name.trim()) return setError('Informe o nome do serviço');
    if (!Number.isFinite(priceCents) || priceCents <= 0) return setError('Preço inválido');
    if (!Number.isInteger(duration) || duration <= 0) return setError('Duração inválida');
    try {
      await saveService({
        id: editingService?.id,
        name: serviceForm.name.trim(),
        description: serviceForm.description.trim() || null,
        price_cents: priceCents,
        duration_minutes: duration,
        is_active: serviceForm.is_active,
        sort_order: editingService?.sort_order ?? 99,
      });
      setEditingService(null);
      flash('Serviço salvo.');
      loadServices();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar serviço');
    }
  }

  async function submitHours() {
    try {
      await saveBusinessHours(hours);
      flash('Horários salvos.');
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar horários');
    }
  }

  // --- financeiro do mês ------------------------------------------------------
  // Repasse (Parte 6): o sinal entra na conta do administrador e precisa ser
  // repassado à Rafinha. "Estornado" é derivado de deposit_status='refunded'
  // (sinal devolvido ao cliente) e sai do total a repassar.
  const isRefunded = (b: BookingRow) => b.deposit_status === 'refunded';
  const isPaid = (b: BookingRow) => b.deposit_status === 'paid';
  const feeOf = (b: BookingRow) => b.fee_amount_cents ?? 0;
  const approvedPayments = monthBookings.filter((b) => isPaid(b) || isRefunded(b));
  const toPayoutCents = approvedPayments
    .filter((b) => isPaid(b) && (b.payout_status ?? 'a_repassar') === 'a_repassar')
    .reduce((sum, b) => sum + b.deposit_amount_cents, 0);
  const paidOutCents = approvedPayments
    .filter((b) => isPaid(b) && b.payout_status === 'repassado')
    .reduce((sum, b) => sum + b.deposit_amount_cents, 0);
  const totalFeesCents = approvedPayments
    .filter((b) => isPaid(b))
    .reduce((sum, b) => sum + feeOf(b), 0);
  const totalRefundsCents = approvedPayments
    .filter((b) => isRefunded(b))
    .reduce((sum, b) => sum + b.deposit_amount_cents + feeOf(b), 0);
  const pendingCount = monthBookings.filter((b) => b.status === 'pending').length;
  const confirmedCount = monthBookings.filter((b) => b.status === 'confirmed').length;

  async function handleMarkPayout(bookingId: string, passed: boolean) {
    setPayoutError('');
    setPayoutSaving(bookingId);
    try {
      await markPayout(bookingId, passed);
      await loadMonth(monthCursor.year, monthCursor.month);
    } catch (err: any) {
      setPayoutError(
        'Não foi possível marcar o repasse. Se as colunas de repasse ainda não foram criadas no banco, aplique o SQL de db/migrations/2026-12-07-payout.sql primeiro.',
      );
    } finally {
      setPayoutSaving('');
    }
  }

  // --- login ------------------------------------------------------------------
  if (authed === null) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-md mx-auto px-4 py-10 text-center text-stone-500">Carregando...</main>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="max-w-sm mx-auto px-4 py-10">
          <h1 className="font-display text-2xl font-semibold text-stone-900 text-center">
            Área da administradora
          </h1>
          <p className="text-sm text-stone-500 text-center mt-1">
            Digite a senha do painel para ver a agenda.
          </p>
          <form onSubmit={handleLogin} className="bg-white rounded-2xl border border-stone-200 p-5 mt-6">
            <label className="block">
              <span className="text-sm font-semibold text-stone-700">Senha</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha"
                autoComplete="current-password"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
              />
            </label>
            {loginError && <p className="text-sm text-red-600 mt-2">{loginError}</p>}
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full mt-4 bg-brand-600 text-white font-semibold rounded-full py-3 disabled:opacity-60"
            >
              {loggingIn ? 'Entrando...' : 'Entrar'}
            </button>
          </form>
      </main>
      </div>
    );
  }

  // --- painel -----------------------------------------------------------------
  return (
    <div className="min-h-screen">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-6 pb-16">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl font-semibold text-stone-900">Painel da agenda</h1>
          <button onClick={handleLogout} className="text-sm font-semibold text-brand-700">
            Sair
          </button>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 mt-4">
            {error}
          </div>
        )}
        {notice && (
          <div className="bg-green-50 border border-green-200 text-green-700 text-sm rounded-xl px-4 py-3 mt-4">
            {notice}
          </div>
        )}

        <div className="flex gap-2 mt-5 overflow-x-auto no-scrollbar [mask-image:linear-gradient(to_right,black_88%,transparent_100%)]">
          {(
            [
              ['agenda', 'Agenda'],
              ['services', 'Serviços'],
              ['hours', 'Horários'],
              ['finance', 'Financeiro'],
              ['payments', 'Pagamentos'],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${
                tab === key ? 'bg-gold-500 text-ink' : 'bg-white border border-stone-200 text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* AGENDA */}
        {tab === 'agenda' && (
          <section className="mt-5">
            <label className="block text-sm font-semibold text-stone-700">
              Dia
              <input
                type="date"
                value={dayISO}
                onChange={(e) => {
                  setDayISO(e.target.value);
                  loadDay(e.target.value);
                }}
                className="mt-1 block rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
              />
            </label>
            <h2 className="font-semibold text-stone-900 mt-5 mb-3">{formatDateLong(dayISO)}</h2>
            {loadingDay && <p className="text-sm text-stone-500">Carregando...</p>}
            {!loadingDay && dayBookings.length === 0 && (
              <p className="text-sm text-stone-500">Nenhum agendamento neste dia.</p>
            )}
            <div className="space-y-3">
              {dayBookings.map((b) => {
                const st = STATUS_LABEL[b.status] ?? STATUS_LABEL.pending;
                return (
                  <div key={b.booking_id} className="bg-white rounded-2xl border border-stone-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display text-lg font-semibold text-brand-700 leading-tight">
                          {b.start_time} – {b.end_time}
                        </p>
                        <p className="font-semibold text-stone-900 mt-0.5">{b.service_name}</p>
                        <p className="text-sm text-stone-600 mt-0.5">
                          {b.customer_name} • {b.customer_phone}
                        </p>
                        <p className="text-sm text-stone-500">
                          Sinal {brl(b.deposit_amount_cents)} —{' '}
                          {b.deposit_status === 'paid' ? (
                            <strong className="text-green-700">pago</strong>
                          ) : b.deposit_status === 'refunded' ? (
                            <strong className="text-stone-600">estornado</strong>
                          ) : (
                            <strong className="text-amber-700">pendente</strong>
                          )}
                          {' • '}
                          {b.payment_method === 'pix' ? 'Pix' : 'Cartão'}
                        </p>
                        {b.admin_notes && (
                          <p className="text-xs bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2 text-amber-800">
                            ⚠ {b.admin_notes}
                          </p>
                        )}
                      </div>
                      <span className={`text-xs font-semibold rounded-full px-2.5 py-1 shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {b.status === 'pending' && (
                        <>
                          <button
                            onClick={() => changeBooking(b, { status: 'confirmed', deposit_status: 'paid' })}
                            className="text-xs font-semibold bg-green-600 text-white rounded-full px-3 py-1.5"
                          >
                            Confirmar pagamento manual
                          </button>
                          <button
                            onClick={() => changeBooking(b, { status: 'cancelled', cancel_reason: 'cancelado_pela_admin' })}
                            className="text-xs font-semibold bg-white border border-red-300 text-red-600 rounded-full px-3 py-1.5"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                      {b.status === 'confirmed' && (
                        <>
                          <button
                            onClick={() => changeBooking(b, { status: 'no_show' })}
                            className="text-xs font-semibold bg-white border border-stone-300 text-stone-600 rounded-full px-3 py-1.5"
                          >
                            Marcar falta
                          </button>
                          <button
                            onClick={() => changeBooking(b, { status: 'cancelled', cancel_reason: 'cancelado_pela_admin' })}
                            className="text-xs font-semibold bg-white border border-red-300 text-red-600 rounded-full px-3 py-1.5"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SERVIÇOS */}
        {tab === 'services' && (
          <section className="mt-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-stone-900">Serviços e preços</h2>
              <button
                onClick={() => openServiceForm()}
                className="text-sm font-semibold bg-brand-600 text-white rounded-full px-4 py-2"
              >
                + Novo serviço
              </button>
            </div>
            <p className="text-xs text-stone-400 mb-3">
              O sinal cobrado é sempre 50% do preço. Mudou o preço aqui, muda na hora no site.
            </p>
            <div className="space-y-3">
              {services.map((s) => (
                <div key={s.id} className="bg-white rounded-2xl border border-stone-200 p-4 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-stone-900">
                      {s.name}{' '}
                      {!s.is_active && (
                        <span className="text-xs bg-stone-200 text-stone-600 rounded-full px-2 py-0.5">inativo</span>
                      )}
                    </p>
                    <p className="text-sm text-stone-500">
                      {brl(s.price_cents)} • {formatDuration(s.duration_minutes)} • sinal {brl(Math.round(s.price_cents / 2))}
                    </p>
                    {s.description && <p className="text-xs text-stone-400 mt-1">{s.description}</p>}
                  </div>
                  <button onClick={() => openServiceForm(s)} className="text-sm font-semibold text-brand-700 shrink-0">
                    Editar
                  </button>
                </div>
              ))}
            </div>

            {editingService !== null && (
              <form onSubmit={submitServiceForm} className="bg-white rounded-2xl border border-brand-300 p-4 mt-4">
                <h3 className="font-semibold text-stone-900 mb-3">
                  {editingService.id ? 'Editar serviço' : 'Novo serviço'}
                </h3>
                <label className="block mb-3">
                  <span className="text-sm font-semibold text-stone-700">Nome *</span>
                  <input
                    value={serviceForm.name}
                    onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                  />
                </label>
                <label className="block mb-3">
                  <span className="text-sm font-semibold text-stone-700">Descrição</span>
                  <input
                    value={serviceForm.description}
                    onChange={(e) => setServiceForm({ ...serviceForm, description: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <label className="block">
                    <span className="text-sm font-semibold text-stone-700">Preço (R$) *</span>
                    <input
                      value={serviceForm.price}
                      onChange={(e) => setServiceForm({ ...serviceForm, price: e.target.value })}
                      placeholder="100,00"
                      inputMode="decimal"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-stone-700">Duração (min) *</span>
                    <input
                      value={serviceForm.duration}
                      onChange={(e) => setServiceForm({ ...serviceForm, duration: e.target.value })}
                      placeholder="120"
                      inputMode="numeric"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                  <input
                    type="checkbox"
                    checked={serviceForm.is_active}
                    onChange={(e) => setServiceForm({ ...serviceForm, is_active: e.target.checked })}
                  />
                  Serviço ativo (aparece no site)
                </label>
                <div className="flex gap-2">
                  <button type="submit" className="flex-1 bg-brand-600 text-white font-semibold rounded-full py-2.5">
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingService(null)}
                    className="flex-1 bg-white border border-stone-300 font-semibold rounded-full py-2.5"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* HORÁRIOS */}
        {tab === 'hours' && (
          <section className="mt-5">
            <h2 className="font-semibold text-stone-900 mb-3">Dias e horários de atendimento</h2>
            <div className="space-y-2">
              {hours.map((h) => (
                <div key={h.weekday} className="bg-white rounded-2xl border border-stone-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-800">{WEEKDAYS_FULL[h.weekday]}</span>
                    <label className="flex items-center gap-1.5 text-sm shrink-0">
                      <input
                        type="checkbox"
                        checked={h.is_open}
                        onChange={(e) =>
                          setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, is_open: e.target.checked } : x)))
                        }
                      />
                      Aberto
                    </label>
                  </div>
                  <div className="flex items-center gap-2 mt-2.5">
                    <input
                      type="time"
                      value={h.start_time}
                      disabled={!h.is_open}
                      onChange={(e) =>
                        setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, start_time: e.target.value } : x)))
                      }
                      className="flex-1 min-w-0 rounded-lg border border-stone-300 px-2 py-1.5 text-sm disabled:opacity-40"
                    />
                    <span className="text-sm text-stone-400 shrink-0">às</span>
                    <input
                      type="time"
                      value={h.end_time}
                      disabled={!h.is_open}
                      onChange={(e) =>
                        setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, end_time: e.target.value } : x)))
                      }
                      className="flex-1 min-w-0 rounded-lg border border-stone-300 px-2 py-1.5 text-sm disabled:opacity-40"
                    />
                  </div>
                </div>
              ))}
            </div>
            <button onClick={submitHours} className="mt-4 w-full bg-brand-600 text-white font-semibold rounded-full py-3">
              Salvar horários
            </button>
          </section>
        )}

        {/* FINANCEIRO */}
        {tab === 'finance' && (
          <section className="mt-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-stone-900">
                {MONTHS_SHORT[monthCursor.month]} de {monthCursor.year}
              </h2>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    const prev = new Date(monthCursor.year, monthCursor.month - 1, 1);
                    setMonthCursor({ year: prev.getFullYear(), month: prev.getMonth() });
                    loadMonth(prev.getFullYear(), prev.getMonth());
                  }}
                  className="bg-white border border-stone-300 rounded-full px-3 py-1.5 text-sm font-semibold"
                >
                  ←
                </button>
                <button
                  onClick={() => {
                    const next = new Date(monthCursor.year, monthCursor.month + 1, 1);
                    setMonthCursor({ year: next.getFullYear(), month: next.getMonth() });
                    loadMonth(next.getFullYear(), next.getMonth());
                  }}
                  className="bg-white border border-stone-300 rounded-full px-3 py-1.5 text-sm font-semibold"
                >
                  →
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-2xl border border-stone-200 p-4 text-center">
                <p className="text-xs text-stone-500">Sinais a repassar</p>
                <p className="font-display font-semibold text-lg text-amber-700">{brl(toPayoutCents)}</p>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4 text-center">
                <p className="text-xs text-stone-500">Já repassado</p>
                <p className="font-display font-semibold text-lg text-green-700">{brl(paidOutCents)}</p>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4 text-center">
                <p className="text-xs text-stone-500">Taxas de serviço</p>
                <p className="font-display font-semibold text-lg text-gold-700">{brl(totalFeesCents)}</p>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4 text-center">
                <p className="text-xs text-stone-500">Estornos</p>
                <p className="font-display font-semibold text-lg text-red-700">{brl(totalRefundsCents)}</p>
              </div>
            </div>
            <p className="text-xs text-stone-400 mt-3">
              {confirmedCount} confirmados • {pendingCount} aguardando sinal. Os sinais entram na
              conta do administrador e precisam ser repassados à Rafinha. O restante do valor é
              recebido no dia, no estúdio — este painel não controla esse recebimento.
            </p>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Pagamentos aprovados — repasse</h3>
            {payoutError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 mb-3">
                {payoutError}
              </div>
            )}
            <div className="space-y-2">
              {approvedPayments.map((b) => {
                const refunded = isRefunded(b);
                const passed = b.payout_status === 'repassado';
                const fee = feeOf(b);
                return (
                  <div key={b.booking_id} className="bg-white rounded-xl border border-stone-200 px-4 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900">{b.customer_name} • {b.service_name}</p>
                        <p className="text-stone-500">
                          {b.booking_date.split('-').reverse().join('/')} às {b.start_time}
                        </p>
                        <p className="text-stone-600 mt-1">
                          Sinal {brl(b.deposit_amount_cents)}
                          {fee > 0 && <> • Taxa {brl(fee)}</>}
                          {' • '}Total pago{' '}
                          <strong className="text-stone-900">{brl(b.deposit_amount_cents + fee)}</strong>
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold rounded-full px-2 py-0.5 shrink-0 ${
                          refunded
                            ? 'bg-red-100 text-red-700'
                            : passed
                              ? 'bg-green-100 text-green-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {refunded ? 'Estornado' : passed ? 'Repassado' : 'A repassar'}
                      </span>
                    </div>
                    {!refunded && (
                      <div className="flex items-center gap-3 mt-2.5">
                        {passed ? (
                          <>
                            <span className="text-xs text-stone-500">
                              Repassado em{' '}
                              {b.payout_date
                                ? new Date(b.payout_date).toLocaleDateString('pt-BR')
                                : '—'}
                            </span>
                            <button
                              onClick={() => handleMarkPayout(b.booking_id, false)}
                              disabled={payoutSaving === b.booking_id}
                              className="text-xs font-semibold text-brand-700 disabled:opacity-60"
                            >
                              Desfazer
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleMarkPayout(b.booking_id, true)}
                            disabled={payoutSaving === b.booking_id}
                            className="bg-brand-700 text-cream text-xs font-semibold rounded-full px-4 py-2 disabled:opacity-60"
                          >
                            {payoutSaving === b.booking_id ? 'Salvando...' : 'Marcar como repassado'}
                          </button>
                        )}
                      </div>
                    )}
                    {refunded && (
                      <p className="text-xs text-stone-500 mt-2">
                        Sinal devolvido ao cliente — fora do total a repassar. O estorno não é
                        automático: registre a devolução aqui no painel.
                      </p>
                    )}
                  </div>
                );
              })}
              {approvedPayments.length === 0 && (
                <p className="text-sm text-stone-500">Nenhum pagamento aprovado neste mês.</p>
              )}
            </div>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Todos os agendamentos do mês</h3>
            <div className="space-y-2 mt-2">
              {monthBookings.map((b) => {
                const st = STATUS_LABEL[b.status] ?? STATUS_LABEL.pending;
                return (
                  <div key={b.booking_id} className="bg-white rounded-xl border border-stone-200 px-4 py-3 flex items-center justify-between gap-3 text-sm">
                    <span>
                      {b.booking_date.split('-').reverse().join('/')} • {b.start_time} • {b.customer_name} • {b.service_name}
                      {(b.fee_amount_cents ?? 0) > 0 && (
                        <span className="block text-xs text-stone-500">
                          Taxa de serviço: {brl(b.fee_amount_cents ?? 0)}
                        </span>
                      )}
                    </span>
                    <span className={`text-xs font-semibold rounded-full px-2 py-0.5 shrink-0 ${st.cls}`}>
                      {b.deposit_status === 'paid' ? brl(b.deposit_amount_cents) : st.label}
                    </span>
                  </div>
                );
              })}
              {monthBookings.length === 0 && (
                <p className="text-sm text-stone-500">Nenhum agendamento neste mês.</p>
              )}
            </div>
          </section>
        )}

        {tab === 'payments' && (
          <section className="mt-5">
            <h2 className="font-semibold text-stone-900">Pagamentos — conta da Rhafinha</h2>
            <p className="text-sm text-stone-500 mt-1">
              Com a conta conectada, o sinal cai direto na conta Mercado Pago da Rhafinha e a
              taxa de serviço (quando houver) volta para a conta do administrador. Enquanto
              não conectar, os pagamentos continuam no fluxo antigo (conta do administrador)
              e o repasse é feito à mão na aba Financeiro.
            </p>

            {mpStatus?.tableMissing && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 mt-4">
                A tabela de conexão ainda não foi criada no banco. Aplique o SQL de
                db/migrations/2026-12-07-mp-seller.sql antes de conectar.
              </div>
            )}

            {mpStatus?.connected ? (
              <div className="bg-white rounded-2xl border border-green-200 p-5 mt-4">
                <p className="flex items-center gap-2 font-semibold text-green-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block" />
                  Conectado
                </p>
                <p className="text-sm text-stone-600 mt-2">
                  Conta: <strong className="text-ink">{mpStatus.sellerNickname || mpStatus.sellerId || '—'}</strong>
                  {mpStatus.expiresAt && (
                    <>
                      <br />
                      Token válido até{' '}
                      {new Date(mpStatus.expiresAt).toLocaleString('pt-BR')}
                    </>
                  )}
                </p>
                {mpStatus.expiringSoon && (
                  <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-3">
                    O token expira em menos de 24 horas. A renovação é automática, mas se
                    falhar, reconecte abaixo.
                  </p>
                )}
                <a
                  href="/api/mp/oauth-start"
                  className="inline-block mt-4 bg-brand-700 text-cream font-semibold rounded-full px-5 py-2.5 text-sm"
                >
                  Reconectar Mercado Pago
                </a>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-amber-200 p-5 mt-4">
                <p className="flex items-center gap-2 font-semibold text-amber-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                  Não conectado
                </p>
                <p className="text-sm text-stone-600 mt-2">
                  Os pagamentos estão caindo na conta do administrador (fluxo antigo). Conecte
                  a conta Mercado Pago da Rhafinha para o sinal cair direto nela.
                </p>
                {!mpStatus?.hasAdminToken && (
                  <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 mt-3">
                    Atenção: nem o fluxo antigo está configurado (falta
                    RAFINHA_MERCADOPAGO_ACCESS_TOKEN). Sem ele e sem a conexão, os
                    pagamentos não funcionam.
                  </p>
                )}
                <a
                  href="/api/mp/oauth-start"
                  className="inline-block mt-4 bg-brand-700 text-cream font-semibold rounded-full px-5 py-2.5 text-sm"
                >
                  Conectar Mercado Pago
                </a>
              </div>
            )}
            <p className="text-xs text-stone-400 mt-4">
              A conexão usa o login do Mercado Pago da Rhafinha (OAuth). Nenhum token fica
              no navegador: eles são guardados só no servidor. Reembolso e cancelamento não
              são automáticos — o estado é registrado aqui no painel.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
