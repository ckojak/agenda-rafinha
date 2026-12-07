// Cliente HTTP da API (Vercel Serverless Functions, mesmo domínio).
// O frontend NUNCA fala com o banco direto — tudo passa por /api/*.
// VITE_API_URL só precisa ser preenchido se a API estiver em outro domínio;
// vazio = caminhos relativos (o padrão quando frontend e API estão no
// mesmo projeto da Vercel).

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined || '').replace(/\/$/, '');

// WhatsApp público do estúdio (link da bio do Instagram @lash.rhafinhamorais).
export const STUDIO_WHATSAPP = '5521992185302';
export const STUDIO_WHATSAPP_URL = `https://wa.me/${STUDIO_WHATSAPP}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include', // envia o cookie de sessão do admin
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.success === false) {
    const error = new Error(data?.error || `Erro ${res.status}`) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return data as T;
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
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'no_show';
  deposit_status: 'pending' | 'paid' | 'refunded';
  payment_method: 'pix' | 'card';
  service_name: string;
  service_price_cents: number;
  deposit_amount_cents: number;
  booking_date: string;
  start_time: string;
  end_time: string;
  expires_at: string | null;
  mp_payment_id: string | null;
}

export interface BookingRow extends BookingStatus {
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  service_id: string;
  created_at: string;
  admin_notes: string | null;
}

// ---------------------------------------------------------------------------
// Público — catálogo, grade e disponibilidade
// ---------------------------------------------------------------------------
export async function fetchServices(): Promise<Service[]> {
  const data = await request<{ services: Service[] }>('/api/services');
  return data.services ?? [];
}

export async function fetchBusinessHours(): Promise<BusinessHour[]> {
  const data = await request<{ business_hours: BusinessHour[] }>('/api/business-hours');
  return data.business_hours ?? [];
}

export async function getDaySlots(
  dateISO: string,
  durationMinutes: number,
): Promise<{ open: boolean; slots: DaySlot[] }> {
  const data = await request<{ open: boolean; slots: DaySlot[] }>(
    `/api/slots?date=${encodeURIComponent(dateISO)}&duration=${durationMinutes}`,
  );
  return { open: data.open, slots: data.slots ?? [] };
}

export async function getBookingStatus(bookingId: string): Promise<BookingStatus | null> {
  try {
    const data = await request<BookingStatus>(
      `/api/booking-status?booking_id=${encodeURIComponent(bookingId)}`,
    );
    return data;
  } catch (err: any) {
    if (err?.status === 404) return null;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Público — criar agendamento + pagamento (o valor é calculado no servidor)
// ---------------------------------------------------------------------------
export interface CreateBookingPayload {
  service_id: string;
  booking_date: string;
  start_time: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  booking_id?: string; // retry: reutiliza a reserva já criada
}

export async function createPixBooking(payload: CreateBookingPayload) {
  return request<{
    booking_id: string;
    pix_qr_code_base64: string;
    pix_copy_paste: string;
    deposit_amount_cents: number;
    expires_at: string;
  }>('/api/create-booking-pix', { method: 'POST', body: JSON.stringify(payload) });
}

export async function createCardBooking(payload: CreateBookingPayload) {
  return request<{
    booking_id: string;
    init_point: string;
    deposit_amount_cents: number;
    expires_at: string;
  }>('/api/create-booking-card-checkout', { method: 'POST', body: JSON.stringify(payload) });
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

export async function updateBooking(
  bookingId: string,
  patch: Partial<{
    status: string;
    deposit_status: string;
    admin_notes: string;
    cancel_reason: string;
  }>,
) {
  await request('/api/admin/bookings', {
    method: 'PATCH',
    body: JSON.stringify({ id: bookingId, ...patch }),
  });
}

export async function fetchAllServices(): Promise<Service[]> {
  const data = await request<{ services: Service[] }>('/api/admin/services');
  return data.services ?? [];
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
