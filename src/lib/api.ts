// Cliente HTTP da API (Vercel Serverless Functions, mesmo domínio).
// O frontend NUNCA fala com o banco direto — tudo passa por /api/*.
// VITE_API_URL só precisa ser preenchido se a API estiver em outro domínio;
// vazio = caminhos relativos (o padrão quando frontend e API estão no
// mesmo projeto da Vercel).

import type { ClientCsvRow } from './csv';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined || '').replace(/\/$/, '');

// WhatsApp público do estúdio (link da bio do Instagram @lash.rhafinhamorais).
export const STUDIO_WHATSAPP = '5521992185302';
export const STUDIO_WHATSAPP_URL = `https://wa.me/${STUDIO_WHATSAPP}`;

// Chave onde a página de agendamento guarda a reserva em andamento
// (booking_id + nome + WhatsApp da cliente), para retomar a tela do Pix/confirmada
// quando ela sai do site para pagar no banco e volta depois.
export const BOOKING_STORAGE_KEY = 'rafinha-booking';

export interface StoredBooking {
  booking_id: string;
  name: string;
  /** WhatsApp da cliente (só dígitos) — permite cancelar a reserva pendente
   *  direto da tela do Pix, mesmo depois de recarregar a página. */
  phone?: string;
}

export function loadStoredBooking(): StoredBooking | null {
  try {
    const raw = localStorage.getItem(BOOKING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredBooking;
    if (!parsed?.booking_id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredBooking(booking: StoredBooking): void {
  try {
    localStorage.setItem(BOOKING_STORAGE_KEY, JSON.stringify(booking));
  } catch {
    /* armazenamento indisponível — a tela só não restaura sozinha */
  }
}

export function clearStoredBooking(): void {
  try {
    localStorage.removeItem(BOOKING_STORAGE_KEY);
  } catch {
    /* ignora */
  }
}

// Link do WhatsApp da PROFISSIONAL do agendamento com a mensagem de
// confirmação já preenchida: nome, serviço, profissional, data, hora e
// valor pago (sinal ou integral). Sem o número dela, cai no WhatsApp do
// estúdio. O número vem da resposta do agendamento (nunca da lista pública
// de profissionais — é dado pessoal).
export function whatsappConfirmUrl(opts: {
  name: string;
  serviceName: string;
  professionalName?: string | null;
  /** WhatsApp da profissional (só dígitos, DDD + número). */
  phone?: string | null;
  dateLong: string;
  time: string;
  depositBrl: string;
  methodLabel: string;
  fullPayment?: boolean;
  /** Pagamento ainda pendente (tela do Pix / retorno em análise): a mensagem
   *  diz que está pagando, não que já pagou. */
  pending?: boolean;
}): string {
  const who = opts.name.trim() ? `Sou ${opts.name.trim()}. ` : '';
  const withPro = opts.professionalName ? ` com ${opts.professionalName}` : '';
  const paid = opts.pending
    ? opts.fullPayment
      ? `Pagamento integral de ${opts.depositBrl} via ${opts.methodLabel} — estou pagando agora.`
      : `Sinal de ${opts.depositBrl} via ${opts.methodLabel} — estou pagando agora.`
    : opts.fullPayment
      ? `Pagamento integral de ${opts.depositBrl} via ${opts.methodLabel}.`
      : `Sinal de ${opts.depositBrl} pago via ${opts.methodLabel}.`;
  const firstName = opts.professionalName?.trim().split(' ')[0] || 'Rafinha';
  const text =
    `Olá, ${firstName}! ${who}` +
    `Acabei de agendar ${opts.serviceName}${withPro} para ${opts.dateLong} às ${opts.time}. ` +
    `${paid} Aguardo a confirmação!`;
  const digits = (opts.phone || '').replace(/\D/g, '');
  const dest = digits.length >= 10 && digits.length <= 11 ? `55${digits}` : STUDIO_WHATSAPP;
  return `https://wa.me/${dest}?text=${encodeURIComponent(text)}`;
}

/** Timeout de 20s em TODA chamada à API: sem ele, uma consulta que trave
    (cold start, Neon lento) deixa a promise pendente para sempre — foi o
    que prendia o "Carregando..." de Relatórios. Ao estourar, o fetch
    rejeita, o .catch engole e o .finally limpa o loading. */
const REQUEST_TIMEOUT_MS = 20000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include', // envia o cookie de sessão do admin
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) {
      const error = new Error(data?.error || `Erro ${res.status}`) as Error & { status?: number };
      error.status = res.status;
      throw error;
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------
export interface Service {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  duration_minutes: number;
  is_active: boolean;
  sort_order: number;
  professional_id: string;
  professional_name?: string | null;
  /** Conta Mercado Pago conectada (split) ou não (fallback) — define a taxa exibida antes do pagamento. */
  mp_connected?: boolean;
  // Configuração do sinal (ideia da Brenda) — só existe depois que o SQL
  // de db/migrations/2026-12-07-deposit-config.sql for aplicado; sem ele,
  // os campos vêm ausentes e o padrão é sinal de 50%, sem pagar 100%.
  deposit_type?: 'percent' | 'fixed';
  deposit_percent?: number;
  deposit_fixed_cents?: number | null;
  allow_full_payment?: boolean;
  /** Foto do serviço (data:image/... base64 ou https://...) — só existe
      depois do SQL de db/migrations/2026-12-08-foto-servico.sql. Sem ela,
      o cartão do serviço mostra o monograma de iniciais. */
  photo_url?: string | null;
}

export interface Professional {
  id: string;
  name: string;
  title: string | null;
  active?: boolean;
  sort_order?: number;
  commission_rate_percent?: number;
  /** WhatsApp da profissional (só dígitos, DDD + número) — só no admin. */
  whatsapp?: string | null;
  /** Endereço do estúdio e link do Google Maps — só existem depois do SQL
      de db/migrations/2026-12-08-localizacao-profissional.sql. */
  address?: string | null;
  maps_url?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Conta Mercado Pago conectada (split) ou não (fallback) — define a taxa exibida antes do pagamento. */
  mp_connected?: boolean;
}

export interface BusinessHour {
  weekday: number; // 0 = Domingo ... 6 = Sábado
  is_open: boolean;
  start_time: string;
  end_time: string;
}

export interface DaySlot {
  start_time: string;
  end_time: string;
  status: 'free' | 'busy';
}

export interface BookingStatus {
  booking_id: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'no_show' | 'completed';
  deposit_status: 'pending' | 'paid' | 'refunded';
  payment_method: 'pix' | 'card';
  // Tipo de pagamento: 'deposit' (só o sinal) ou 'full' (valor integral).
  // Só existe depois do SQL de depósito (2026-12-07-deposit-config.sql).
  payment_kind?: 'deposit' | 'full';
  professional_id?: string;
  professional_name?: string | null;
  /** WhatsApp da profissional — só no contexto do próprio agendamento. */
  professional_whatsapp?: string | null;
  service_name: string;
  service_price_cents: number;
  deposit_amount_cents: number;
  // Taxa de serviço (centavos) — só existe depois que a coluna
  // fee_amount_cents for criada no banco (ver db/migrations).
  fee_amount_cents?: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  expires_at: string | null;
  mp_payment_id: string | null;
  // Devolvidos só enquanto a reserva está pendente (Pix): permitem retomar
  // a tela de pagamento depois que a cliente sai do site para pagar.
  pix_qr_code_base64?: string | null;
  pix_copy_paste?: string | null;
}

export interface BookingRow extends BookingStatus {
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  service_id: string;
  created_at: string;
  admin_notes: string | null;
  // Controle de repasse (Parte 6) — só existe depois que as colunas de
  // db/migrations/2026-12-07-payout.sql forem criadas.
  payout_status?: 'a_repassar' | 'repassado';
  payout_date?: string | null;
  // Consentimento de lembretes — só existe depois do SQL da Parte 2
  // (db/migrations/2026-12-07-policy-fee.sql).
  reminders_consent?: boolean;
}

// Agendamento devolvido pela consulta por WhatsApp (sem e-mail).
export interface MyBooking {
  booking_id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'no_show' | 'completed';
  deposit_status: 'pending' | 'paid' | 'refunded';
  deposit_amount_cents: number;
  // Taxa de serviço (centavos) — só existe depois que a coluna
  // fee_amount_cents for criada no banco (ver db/migrations).
  fee_amount_cents?: number;
  payment_method: 'pix' | 'card';
  customer_name: string;
  service_name: string;
  professional_name?: string | null;
  professional_whatsapp?: string | null;
  service_price_cents: number;
  payment_kind?: 'deposit' | 'full';
}

// ---------------------------------------------------------------------------
// Público — catálogo, grade e disponibilidade
// ---------------------------------------------------------------------------
export async function fetchServices(): Promise<Service[]> {
  const data = await request<{ services: Service[] }>('/api/services');
  return data.services ?? [];
}

/** Profissionais ativas do estúdio. Com serviceId, só as que oferecem o serviço. */
export async function fetchProfessionals(serviceId?: string): Promise<Professional[]> {
  const q = serviceId ? `?service_id=${encodeURIComponent(serviceId)}` : '';
  const data = await request<{ professionals: Professional[] }>(`/api/professionals${q}`);
  return data.professionals ?? [];
}

export async function fetchBusinessHours(): Promise<BusinessHour[]> {
  const data = await request<{ business_hours: BusinessHour[] }>('/api/services?with_hours=1');
  return data.business_hours ?? [];
}

export async function getDaySlots(
  dateISO: string,
  durationMinutes: number,
  professionalId?: string,
): Promise<{ open: boolean; slots: DaySlot[] }> {
  const prof = professionalId ? `&professional_id=${encodeURIComponent(professionalId)}` : '';
  const data = await request<{ open: boolean; slots: DaySlot[] }>(
    `/api/slots?date=${encodeURIComponent(dateISO)}&duration=${durationMinutes}${prof}`,
  );
  return { open: data.open, slots: data.slots ?? [] };
}

export async function getBookingStatus(bookingId: string): Promise<BookingStatus | null> {
  try {
    const data = await request<BookingStatus>(
      `/api/my-bookings?booking_id=${encodeURIComponent(bookingId)}`,
    );
    return data;
  } catch (err: any) {
    if (err?.status === 404) return null;
    throw err;
  }
}

// Consulta os agendamentos da cliente pelo WhatsApp dela (sem login).
export async function fetchMyBookings(phoneDigits: string): Promise<MyBooking[]> {
  const data = await request<{ bookings: MyBooking[] }>(
    `/api/my-bookings?phone=${encodeURIComponent(phoneDigits)}`,
  );
  return data.bookings ?? [];
}

// Cancela o próprio agendamento (sem login: o telefone é a chave). Só até
// 4 horas antes do horário — depois disso, só falando com o estúdio.
export async function cancelMyBooking(bookingId: string, phoneDigits: string): Promise<void> {
  await request('/api/my-bookings/cancel', {
    method: 'POST',
    body: JSON.stringify({ booking_id: bookingId, phone: phoneDigits }),
  });
}

// ---------------------------------------------------------------------------
// Público — criar agendamento + pagamento (o valor é calculado no servidor)
// ---------------------------------------------------------------------------
export interface CreateBookingPayload {
  service_id: string;
  professional_id?: string;
  booking_date: string;
  start_time: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  /** CPF da cliente (só dígitos) — só é gravado depois que o SQL de db/migrations/2026-12-08-cpf-cliente.sql for aplicado. */
  customer_cpf?: string;
  booking_id?: string; // retry: reutiliza a reserva já criada
  payment_kind?: 'deposit' | 'full'; // 'full' = pagar o valor integral (só se o serviço permitir)
}

export async function createPixBooking(payload: CreateBookingPayload) {
  return request<{
    booking_id: string;
    pix_qr_code_base64: string;
    pix_copy_paste: string;
    deposit_amount_cents: number;
    fee_amount_cents?: number;
    expires_at: string;
    professional_whatsapp?: string | null;
  }>('/api/create-booking-pix', { method: 'POST', body: JSON.stringify(payload) });
}

export async function createCardBooking(payload: CreateBookingPayload) {
  return request<{
    booking_id: string;
    init_point: string;
    deposit_amount_cents: number;
    fee_amount_cents?: number;
    expires_at: string;
    professional_whatsapp?: string | null;
  }>('/api/create-booking-card-checkout', { method: 'POST', body: JSON.stringify(payload) });
}

// ---------------------------------------------------------------------------
// Admin — Mercado Pago por profissional (Split). Devolve só status, nunca tokens.
// ---------------------------------------------------------------------------
export interface MpProfessionalConnection {
  professional_id: string;
  professional_name: string;
  professional_title: string | null;
  connected: boolean;
  expiringSoon?: boolean;
  sellerNickname: string | null;
  sellerId: string | null;
  expiresAt: string | null;
}

export interface MpConnection {
  connected: boolean;
  expiringSoon?: boolean;
  sellerNickname: string | null;
  sellerId: string | null;
  expiresAt: string | null;
  hasAdminToken: boolean;
  tableMissing?: boolean;
  /** Uma linha por profissional (formato novo). */
  connections?: MpProfessionalConnection[];
}

export async function fetchMpConnection(): Promise<MpConnection> {
  return request<MpConnection>('/api/admin/payments');
}

// ---------------------------------------------------------------------------
// Admin — exige login (cookie de sessão). Erro 401 = sessão expirada.
// ---------------------------------------------------------------------------
export async function checkSession(): Promise<boolean> {
  try {
    const data = await request<{ authenticated: boolean }>('/api/admin/session');
    return !!data.authenticated;
  } catch {
    return false;
  }
}

export async function adminLogin(password: string): Promise<void> {
  await request('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function adminLogout(): Promise<void> {
  await request('/api/admin/logout', { method: 'POST', body: JSON.stringify({}) });
}

export async function fetchBookingsForDate(dateISO: string): Promise<BookingRow[]> {
  const data = await request<{ bookings: BookingRow[] }>(
    `/api/admin/bookings?date=${encodeURIComponent(dateISO)}`,
  );
  return data.bookings ?? [];
}

export async function fetchBookingsForMonth(year: number, month: number): Promise<BookingRow[]> {
  const mm = `${year}-${String(month + 1).padStart(2, '0')}`;
  const data = await request<{ bookings: BookingRow[] }>(
    `/api/admin/bookings?month=${encodeURIComponent(mm)}`,
  );
  return data.bookings ?? [];
}

/** Agendamentos de um período (faturamento). Datas no formato YYYY-MM-DD. */
export async function fetchBookingsForRange(from: string, to: string): Promise<BookingRow[]> {
  const data = await request<{ bookings: BookingRow[] }>(
    `/api/admin/bookings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  return data.bookings ?? [];
}

export async function updateBooking(
  bookingId: string,
  patch: Partial<{
    status: string;
    deposit_status: string;
    admin_notes: string;
    cancel_reason: string;
    payout_status: 'a_repassar' | 'repassado';
    payout_date: string | null;
  }>,
) {
  await request('/api/admin/bookings', {
    method: 'PATCH',
    body: JSON.stringify({ id: bookingId, ...patch }),
  });
}

// Cria um agendamento direto pelo admin (drawer "+ Novo agendamento").
// O sinal já vem como pago (recebido direto pela profissional) e não há
// nada a repassar. Erros (horário ocupado, estúdio fechado) vêm com a
// mensagem do servidor.
export async function createAdminBooking(input: {
  service_id: string;
  professional_id?: string;
  booking_date: string;
  start_time: string;
  customer_name: string;
  customer_phone: string;
  customer_cpf?: string;
  customer_email?: string;
  payment_method?: 'pix' | 'card';
  admin_notes?: string;
}): Promise<{ booking_id: string }> {
  const data = await request<{ booking_id?: string }>('/api/admin/bookings', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!data.booking_id) throw new Error('Não foi possível criar o agendamento');
  return { booking_id: data.booking_id };
}

// Marca um sinal como repassado (ou volta para "a repassar").
// Exige as colunas de db/migrations/2026-12-07-payout.sql.
export async function markPayout(bookingId: string, passed: boolean) {
  await updateBooking(bookingId, {
    payout_status: passed ? 'repassado' : 'a_repassar',
    payout_date: passed ? new Date().toISOString() : null,
  });
}

// ---------------------------------------------------------------------------
// Lembretes de WhatsApp (envio manual, 1 toque).
// ---------------------------------------------------------------------------
export interface ReminderItem {
  booking_id: string;
  customer_name: string;
  customer_phone: string;
  service_name: string;
  professional_name?: string | null;
  professional_id?: string | null;
  booking_date: string;
  start_time: string;
  kind: 'confirmacao' | 'amanha' | 'hoje';
  sent_at: string | null;
  reminders_consent?: boolean;
}

export interface RemindersResponse {
  confirmacao: ReminderItem[];
  amanha: ReminderItem[];
  hoje: ReminderItem[];
}

export async function fetchReminders(): Promise<RemindersResponse> {
  return request<RemindersResponse>('/api/admin/reminders');
}

/** Registra o envio de um lembrete. Exige a tabela booking_reminders. */
export async function markReminderSent(bookingId: string, kind: string) {
  return request<{ sent_at: string | null }>('/api/admin/reminders', {
    method: 'POST',
    body: JSON.stringify({ booking_id: bookingId, kind }),
  });
}

export async function fetchAllServices(): Promise<{
  services: Service[];
  deposit_config_available: boolean;
  photo_available: boolean;
}> {
  const data = await request<{
    services: Service[];
    deposit_config_available?: boolean;
    photo_available?: boolean;
  }>('/api/admin/services');
  return {
    services: data.services ?? [],
    deposit_config_available: data.deposit_config_available === true,
    photo_available: data.photo_available === true,
  };
}

export async function fetchAllProfessionals(): Promise<{
  professionals: Professional[];
  location_available: boolean;
}> {
  const data = await request<{
    professionals: Professional[];
    location_available?: boolean;
  }>('/api/admin/professionals');
  return {
    professionals: data.professionals ?? [],
    location_available: data.location_available === true,
  };
}

export async function saveProfessional(professional: Partial<Professional> & { id?: string }) {
  if (professional.id) {
    await request('/api/admin/professionals', {
      method: 'PUT',
      body: JSON.stringify(professional),
    });
  } else {
    await request('/api/admin/professionals', {
      method: 'POST',
      body: JSON.stringify(professional),
    });
  }
}

export async function saveService(service: Partial<Service> & { id?: string }) {
  if (service.id) {
    await request('/api/admin/services', {
      method: 'PUT',
      body: JSON.stringify(service),
    });
  } else {
    await request('/api/admin/services', {
      method: 'POST',
      body: JSON.stringify(service),
    });
  }
}

export async function fetchAdminBusinessHours(): Promise<BusinessHour[]> {
  const data = await request<{ business_hours: BusinessHour[] }>('/api/admin/business-hours');
  return data.business_hours ?? [];
}

export async function saveBusinessHours(hours: BusinessHour[]) {
  await request('/api/admin/business-hours', {
    method: 'PUT',
    body: JSON.stringify({ hours }),
  });
}

// ---------------------------------------------------------------------------
// Pacotes de sessões (exige login). available=false quando o SQL de pacotes
// ainda não foi aplicado no banco.
// ---------------------------------------------------------------------------
export interface PackageModel {
  id: string;
  name: string;
  description: string | null;
  service_id: string;
  service_name?: string;
  sessions_total: number;
  price_cents: number;
  is_active: boolean;
  sort_order: number;
}

export interface PackagePurchase {
  id: string;
  package_model_id: string;
  model_name?: string;
  service_name?: string;
  customer_name: string;
  customer_phone: string;
  sessions_total: number;
  sessions_remaining: number;
  price_paid_cents: number;
  status: 'active' | 'used' | 'cancelled';
  purchased_at: string;
}

export async function fetchPackageModels(): Promise<{
  models: PackageModel[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    models: PackageModel[];
    available?: boolean;
    error?: string;
  }>('/api/admin/packages?view=models');
  return {
    models: data.models ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchPackagePurchases(): Promise<{
  purchases: PackagePurchase[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    purchases: PackagePurchase[];
    available?: boolean;
    error?: string;
  }>('/api/admin/packages?view=purchases');
  return {
    purchases: data.purchases ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function savePackageModel(model: Partial<PackageModel> & { id?: string }) {
  if (model.id) {
    await request('/api/admin/packages', {
      method: 'PUT',
      body: JSON.stringify({ action: 'model', ...model }),
    });
  } else {
    await request('/api/admin/packages', {
      method: 'POST',
      body: JSON.stringify({ action: 'model', ...model }),
    });
  }
}

export async function sellPackage(purchase: {
  package_model_id: string;
  customer_name: string;
  customer_phone: string;
  price_paid_cents?: number;
}) {
  await request('/api/admin/packages', {
    method: 'POST',
    body: JSON.stringify({ action: 'purchase', ...purchase }),
  });
}

export async function usePackageSession(purchaseId: string, bookingId: string) {
  await request('/api/admin/packages', {
    method: 'POST',
    body: JSON.stringify({ action: 'use', purchase_id: purchaseId, booking_id: bookingId }),
  });
}

// ---------------------------------------------------------------------------
// Estoque (exige login). available=false quando o SQL de pacotes/estoque
// ainda não foi aplicado no banco.
// ---------------------------------------------------------------------------
export interface StockProduct {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  min_quantity: number;
  cost_cents: number | null;
  is_active: boolean;
}

export interface StockMovement {
  id: string;
  product_id: string;
  product_name?: string;
  product_unit?: string;
  kind: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string | null;
  booking_id: string | null;
  created_at: string;
}

export interface ServiceStockUsage {
  service_id: string;
  product_id: string;
  quantity_per_service: number;
  service_name?: string;
  product_name?: string;
  product_unit?: string;
}

async function fetchStockView(view: 'products' | 'movements' | 'usage') {
  return request<{
    products?: StockProduct[];
    movements?: StockMovement[];
    usage?: ServiceStockUsage[];
    available?: boolean;
    error?: string;
  }>(`/api/admin/stock?view=${view}`);
}

export async function fetchStockProducts(): Promise<{
  products: StockProduct[];
  available: boolean;
  error?: string;
}> {
  const data = await fetchStockView('products');
  return {
    products: data.products ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchStockMovements(): Promise<StockMovement[]> {
  const data = await fetchStockView('movements');
  return data.movements ?? [];
}

export async function fetchServiceStockUsage(): Promise<ServiceStockUsage[]> {
  const data = await fetchStockView('usage');
  return data.usage ?? [];
}

export async function saveStockProduct(product: Partial<StockProduct> & { id?: string }) {
  if (product.id) {
    await request('/api/admin/stock', {
      method: 'PUT',
      body: JSON.stringify({ action: 'product', ...product }),
    });
  } else {
    await request('/api/admin/stock', {
      method: 'POST',
      body: JSON.stringify({ action: 'product', ...product }),
    });
  }
}

export async function saveStockMovement(movement: {
  product_id: string;
  kind: 'in' | 'out' | 'adjust';
  quantity: number;
  reason?: string;
}) {
  await request('/api/admin/stock', {
    method: 'POST',
    body: JSON.stringify({ action: 'movement', ...movement }),
  });
}

export async function saveServiceStockUsage(usage: {
  service_id: string;
  product_id: string;
  quantity_per_service: number;
}) {
  await request('/api/admin/stock', {
    method: 'POST',
    body: JSON.stringify({ action: 'usage', ...usage }),
  });
}

export async function deleteServiceStockUsage(serviceId: string, productId: string) {
  await request('/api/admin/stock', {
    method: 'POST',
    body: JSON.stringify({ action: 'usage-delete', service_id: serviceId, product_id: productId }),
  });
}

// ---------------------------------------------------------------------------
// Anamnese digital (exige login no admin; página pública por link/token).
// ---------------------------------------------------------------------------
export interface AnamneseQuestion {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'yes_no' | 'options';
  required: boolean;
  options?: string[];
}

export interface AnamneseTemplate {
  id: string;
  name: string;
  questions: AnamneseQuestion[];
  is_default: boolean;
}

export interface AnamneseResponse {
  id: string;
  booking_id: string;
  customer_name: string;
  customer_phone: string;
  booking_date: string;
  start_time: string;
  service_name: string;
  template_name: string;
  template_questions: AnamneseQuestion[];
  answers: Record<string, string>;
  signature_name: string;
  submitted_at: string;
}

export interface AnamneseBooking {
  id: string;
  customer_name: string;
  customer_phone: string;
  booking_date: string;
  start_time: string;
  status: string;
  service_name: string;
  token: string | null;
  submitted_at: string | null;
}

export interface AnamneseForm {
  submitted: boolean;
  booking: {
    customer_name: string;
    service_name: string;
    professional_name: string | null;
    booking_date: string;
    start_time: string;
  };
  template: { name: string; questions: AnamneseQuestion[] };
  answers: Record<string, string> | null;
  signature_name: string | null;
  submitted_at: string | null;
}

export async function fetchAnamneseTemplates(): Promise<{
  templates: AnamneseTemplate[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    templates: AnamneseTemplate[];
    available?: boolean;
    error?: string;
  }>('/api/admin/anamnese?view=templates');
  return {
    templates: data.templates ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchAnamneseResponses(): Promise<AnamneseResponse[]> {
  const data = await request<{ responses: AnamneseResponse[] }>(
    '/api/admin/anamnese?view=responses',
  );
  return data.responses ?? [];
}

export async function fetchAnamneseBookings(): Promise<AnamneseBooking[]> {
  const data = await request<{ bookings: AnamneseBooking[] }>(
    '/api/admin/anamnese?view=bookings',
  );
  return data.bookings ?? [];
}

export async function saveAnamneseTemplate(template: Partial<AnamneseTemplate> & { id?: string }) {
  if (template.id) {
    await request('/api/admin/anamnese', {
      method: 'PUT',
      body: JSON.stringify({ action: 'template', ...template }),
    });
  } else {
    await request('/api/admin/anamnese', {
      method: 'POST',
      body: JSON.stringify({ action: 'template', ...template }),
    });
  }
}

export async function deleteAnamneseTemplate(id: string) {
  await request('/api/admin/anamnese', {
    method: 'POST',
    body: JSON.stringify({ action: 'template-delete', id }),
  });
}

export async function generateAnamneseLink(
  bookingId: string,
  templateId?: string,
): Promise<{ token: string; url: string }> {
  const data = await request<{ token: string; url: string }>('/api/admin/anamnese', {
    method: 'POST',
    body: JSON.stringify({ action: 'link', booking_id: bookingId, template_id: templateId }),
  });
  return { token: data.token, url: data.url };
}

// Página pública da anamnese (sem login; o token é a chave).
export async function fetchAnamnese(token: string): Promise<AnamneseForm> {
  const data = await request<AnamneseForm>(`/api/anamnese?token=${encodeURIComponent(token)}`);
  return data;
}

export async function submitAnamnese(
  token: string,
  answers: Record<string, string>,
  signatureName: string,
) {
  await request('/api/anamnese', {
    method: 'POST',
    body: JSON.stringify({ token, answers, signature_name: signatureName }),
  });
}

// ---------------------------------------------------------------------------
// Recorrências (exige login). available=false quando o SQL de
// pacotes/estoque/anamnese/recorrência ainda não foi aplicado.
// ---------------------------------------------------------------------------
export interface Recurrence {
  id: string;
  service_id: string;
  professional_id: string | null;
  service_name?: string;
  professional_name?: string | null;
  customer_name: string;
  customer_phone: string;
  payment_method: 'pix' | 'card';
  frequency: 'weekly' | 'biweekly' | 'monthly';
  occurrences: number;
  start_date: string;
  start_time: string;
  status: 'active' | 'cancelled' | 'completed';
  total?: number;
  confirmed?: number;
  pending?: number;
  created_at: string;
}

export async function fetchRecurrences(): Promise<{
  recurrences: Recurrence[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    recurrences: Recurrence[];
    available?: boolean;
    error?: string;
  }>('/api/admin/recurrences?view=list');
  return {
    recurrences: data.recurrences ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchRecurrenceOccurrences(recurrenceId: string): Promise<BookingRow[]> {
  const data = await request<{ occurrences: BookingRow[] }>(
    `/api/admin/recurrences?view=occurrences&recurrence_id=${encodeURIComponent(recurrenceId)}`,
  );
  return data.occurrences ?? [];
}

export async function createRecurrence(input: {
  service_id: string;
  professional_id?: string;
  customer_name: string;
  customer_phone: string;
  frequency: 'weekly' | 'biweekly' | 'monthly';
  occurrences: number;
  start_date: string;
  start_time: string;
  payment_method: 'pix' | 'card';
}): Promise<{
  recurrence_id: string;
  created: { booking_id: string; date: string; time: string }[];
  skipped: { date: string; reason: string }[];
}> {
  const data = await request<{
    recurrence_id: string;
    created: { booking_id: string; date: string; time: string }[];
    skipped: { date: string; reason: string }[];
  }>('/api/admin/recurrences', {
    method: 'POST',
    body: JSON.stringify({ action: 'create', ...input }),
  });
  return data;
}

export async function cancelRecurrence(recurrenceId: string): Promise<{ cancelled: number }> {
  const data = await request<{ cancelled: number }>('/api/admin/recurrences', {
    method: 'POST',
    body: JSON.stringify({ action: 'cancel', recurrence_id: recurrenceId }),
  });
  return data;
}

// ---------------------------------------------------------------------------
// Financeiro completo: caixa, comissões, fechamento (exige login).
// ---------------------------------------------------------------------------
export interface CashMovement {
  id: string;
  kind: 'in' | 'out';
  category: string;
  description: string | null;
  amount_cents: number;
  movement_date: string;
  payment_method: 'pix' | 'card' | 'cash';
  professional_id: string | null;
  professional_name?: string | null;
  booking_id: string | null;
  created_at: string;
}

export interface Commission {
  id: string;
  professional_id: string;
  professional_name?: string;
  booking_id: string;
  booking_date: string;
  customer_name: string;
  service_name: string;
  rate_percent: number;
  amount_cents: number;
  status: 'pending' | 'paid';
  paid_at: string | null;
  created_at: string;
}

export interface CashClosure {
  id: string;
  start_date: string;
  end_date: string;
  expected_cents: number;
  counted_cents: number;
  difference_cents: number;
  note: string | null;
  created_at: string;
}

export interface FinanceSummary {
  total_in: number;
  total_out: number;
  balance: number;
  by_category: { kind: string; category: string; total: number }[];
  by_method: { payment_method: string; total: number }[];
  signals_received: number;
  to_receive_at_studio: number;
  pending_commissions: number;
}

export async function fetchFinanceSummary(from: string, to: string): Promise<{
  summary: FinanceSummary | null;
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    summary: FinanceSummary | null;
    available?: boolean;
    error?: string;
  }>(`/api/admin/finance?view=summary&from=${from}&to=${to}`);
  return {
    summary: data.summary,
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchCashMovements(from: string, to: string): Promise<CashMovement[]> {
  const data = await request<{ movements: CashMovement[] }>(
    `/api/admin/finance?view=movements&from=${from}&to=${to}`,
  );
  return data.movements ?? [];
}

export async function fetchCommissions(from: string, to: string): Promise<Commission[]> {
  const data = await request<{ commissions: Commission[] }>(
    `/api/admin/finance?view=commissions&from=${from}&to=${to}`,
  );
  return data.commissions ?? [];
}

export async function fetchCashClosures(): Promise<CashClosure[]> {
  const data = await request<{ closures: CashClosure[] }>('/api/admin/finance?view=closures');
  return data.closures ?? [];
}

export async function saveCashMovement(movement: {
  kind: 'in' | 'out';
  category: string;
  description?: string;
  amount_cents: number;
  movement_date?: string;
  payment_method?: 'pix' | 'card' | 'cash';
  professional_id?: string;
}) {
  await request('/api/admin/finance', {
    method: 'POST',
    body: JSON.stringify({ action: 'movement', ...movement }),
  });
}

export async function deleteCashMovement(id: string) {
  await request('/api/admin/finance', {
    method: 'POST',
    body: JSON.stringify({ action: 'movement-delete', id }),
  });
}

export async function setCommissionPaid(id: string, paid: boolean) {
  await request('/api/admin/finance', {
    method: 'POST',
    body: JSON.stringify({ action: paid ? 'commission-pay' : 'commission-unpay', id }),
  });
}

export async function saveCashClosure(closure: {
  start_date: string;
  end_date: string;
  counted_cents: number;
  note?: string;
}): Promise<{ expected_cents: number; difference_cents: number }> {
  const data = await request<{ expected_cents: number; difference_cents: number }>(
    '/api/admin/finance',
    {
      method: 'POST',
      body: JSON.stringify({ action: 'closure', ...closure }),
    },
  );
  return data;
}

// ---------------------------------------------------------------------------
// Clientes: bloqueio, faltosos, perdidos (exige login).
// ---------------------------------------------------------------------------
export interface BlockedClient {
  id: string;
  customer_phone: string;
  customer_name: string;
  reason: string | null;
  blocked_at: string;
}

export interface NoShowClient {
  customer_phone: string;
  customer_name: string;
  total: number;
  last_date: string;
  last_service: string;
}

export interface LostClient {
  customer_phone: string;
  customer_name: string;
  last_date: string;
  last_service: string;
  total_bookings: number;
}

export async function fetchBlockedClients(): Promise<{
  blocked: BlockedClient[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    blocked: BlockedClient[];
    available?: boolean;
    error?: string;
  }>('/api/admin/clients?view=blocked');
  return {
    blocked: data.blocked ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function fetchNoShowClients(days: number): Promise<NoShowClient[]> {
  const data = await request<{ noshow: NoShowClient[] }>(
    `/api/admin/clients?view=noshow&days=${days}`,
  );
  return data.noshow ?? [];
}

export async function fetchLostClients(days: number): Promise<LostClient[]> {
  const data = await request<{ lost: LostClient[] }>(
    `/api/admin/clients?view=lost&days=${days}`,
  );
  return data.lost ?? [];
}

export async function blockClient(input: {
  customer_phone: string;
  customer_name: string;
  reason?: string;
}) {
  await request('/api/admin/clients', {
    method: 'POST',
    body: JSON.stringify({ action: 'block', ...input }),
  });
}

export async function unblockClient(id: string) {
  await request('/api/admin/clients', {
    method: 'POST',
    body: JSON.stringify({ action: 'unblock', id }),
  });
}

// ---------------------------------------------------------------------------
// Clientes cadastradas: lista (tabela clients) e importação em lote via CSV.
// ---------------------------------------------------------------------------
export interface ClientRecord {
  id: string;
  name: string;
  /** Só dígitos, DDD + número. */
  phone: string;
  email: string | null;
  /** YYYY-MM-DD ou null. */
  birthday: string | null;
  status: string;
  total_bookings: number;
  source: string;
  created_at: string;
}

export async function fetchClients(): Promise<{
  clients: ClientRecord[];
  available: boolean;
  error?: string;
}> {
  const data = await request<{
    clients: ClientRecord[];
    available?: boolean;
    error?: string;
  }>('/api/admin/clients?view=list');
  return {
    clients: data.clients ?? [],
    available: data.available === true,
    error: data.error,
  };
}

export async function createClient(input: {
  name: string;
  phone: string;
  email?: string;
  birthday?: string;
}): Promise<{ duplicate?: boolean; id?: string }> {
  const data = await request<{ duplicate?: boolean; id?: string }>('/api/admin/clients', {
    method: 'POST',
    body: JSON.stringify({ action: 'create', ...input }),
  });
  return { duplicate: data.duplicate === true, id: data.id };
}

export async function importClients(rows: ClientCsvRow[]): Promise<{
  inserted: number;
  skipped: number;
  invalid: { line: number; reason: string }[];
}> {
  const data = await request<{
    inserted: number;
    skipped: number;
    invalid: { line: number; reason: string }[];
  }>('/api/admin/clients', {
    method: 'POST',
    body: JSON.stringify({ action: 'import', clients: rows }),
  });
  return {
    inserted: data.inserted ?? 0,
    skipped: data.skipped ?? 0,
    invalid: data.invalid ?? [],
  };
}
