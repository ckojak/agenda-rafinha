// ============================================================================
// Conexão Mercado Pago da vendedora — Split por profissional.
// Cada profissional conecta a PRÓPRIA conta Mercado Pago (OAuth) e o sinal
// dos agendamentos dela cai direto na conta dela; a taxa da plataforma
// (R$ 2,00) volta via application_fee/marketplace_fee. Sem conexão, ou se
// o token for recusado, o pagamento cai no fluxo antigo (token do
// administrador) e o repasse é manual.
// Os tokens OAuth ficam SÓ no servidor, na tabela mp_seller_connections
// (nenhuma rota do frontend a lê). O painel só recebe status.
// Renovação automática: se o token expira em menos de 15 min, o refresh
// é feito antes de usar. Se o refresh falhar (revogado), devolve null e
// o pagamento cai no fluxo antigo (token do administrador).
// Sem a tabela (SQL ainda não aplicado), tudo devolve null — o fluxo
// antigo continua funcionando normalmente.
// ============================================================================
import { sql } from './db.js';

export interface SellerConnection {
  id: string;
  seller_id: string;
  seller_nickname: string | null;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  professional_id: string | null;
}

/**
 * Conexão de UMA profissional (a mais recente dela), ou — sem argumento —
 * a conexão mais recente de todas (compatibilidade com o fluxo antigo).
 */
export async function getSellerConnection(professionalId?: string | null): Promise<SellerConnection | null> {
  const rows = professionalId
    ? await sql(
        `SELECT id, seller_id, seller_nickname, access_token, refresh_token, expires_at, professional_id
         FROM public.mp_seller_connections
         WHERE professional_id = $1::uuid
         ORDER BY updated_at DESC
         LIMIT 1`,
        [professionalId],
      )
    : await sql(
        `SELECT id, seller_id, seller_nickname, access_token, refresh_token, expires_at, professional_id
         FROM public.mp_seller_connections
         ORDER BY updated_at DESC
         LIMIT 1`,
      );
  return (rows[0] as SellerConnection | undefined) ?? null;
}

/** Todas as conexões de vendedoras (para o webhook e para o painel). */
export async function getAllSellerConnections(): Promise<SellerConnection[]> {
  try {
    const rows = await sql(
      `SELECT id, seller_id, seller_nickname, access_token, refresh_token, expires_at, professional_id
       FROM public.mp_seller_connections
       ORDER BY updated_at DESC`,
    );
    return rows as SellerConnection[];
  } catch {
    return []; // tabela ainda não existe
  }
}

/**
 * IDs das profissionais com conta Mercado Pago conectada (linhas em
 * mp_seller_connections). É o mesmo critério que o servidor usa para
 * decidir split vs fallback ao gerar o Pix/cartão — o frontend exibe a
 * taxa do modo correspondente. Sem a tabela, devolve vazio (fallback,
 * igual ao servidor).
 */
export async function getConnectedProfessionalIds(): Promise<Set<string>> {
  try {
    const rows = await sql`
      SELECT DISTINCT professional_id
      FROM public.mp_seller_connections
      WHERE professional_id IS NOT NULL
    `;
    return new Set((rows ?? []).map((r: any) => String(r.professional_id)));
  } catch {
    return new Set();
  }
}

async function refreshSellerToken(conn: SellerConnection): Promise<SellerConnection | null> {
  const clientId = process.env.MP_APP_CLIENT_ID;
  const clientSecret = process.env.MP_APP_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  try {
    const res = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: conn.refresh_token,
      }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) {
      console.log('[MP-SELLER] refresh recusado — token revogado ou inválido');
      return null;
    }
    const expiresAt = new Date(Date.now() + Number(data.expires_in || 0) * 1000).toISOString();
    await sql(
      `UPDATE public.mp_seller_connections
       SET access_token = $2, refresh_token = $3, expires_at = $4, updated_at = now()
       WHERE id = $1::uuid`,
      [conn.id, data.access_token, data.refresh_token, expiresAt],
    );
    return {
      ...conn,
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: expiresAt,
    };
  } catch (err) {
    console.log('[MP-SELLER] erro no refresh', err);
    return null;
  }
}

/** Token válido da vendedora (renovado se estiver perto de expirar), ou null. */
export async function getSellerAccessToken(professionalId?: string | null): Promise<{ token: string; sellerId: string } | null> {
  let conn: SellerConnection | null = null;
  try {
    conn = await getSellerConnection(professionalId);
  } catch {
    return null; // tabela ainda não existe
  }
  if (!conn) return null;
  const expires = new Date(conn.expires_at).getTime();
  if (Number.isFinite(expires) && expires - Date.now() < 15 * 60 * 1000) {
    const refreshed = await refreshSellerToken(conn);
    if (!refreshed) return null;
    conn = refreshed;
  }
  return { token: conn.access_token, sellerId: conn.seller_id };
}

/** Chamada à API do Mercado Pago com um token específico (da vendedora). */
export async function mpFetchAs(token: string, path: string, init?: RequestInit): Promise<any> {
  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const result: any = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      result?.message || result?.cause?.[0]?.description || `Mercado Pago recusou (${response.status})`;
    const error = new Error(message) as Error & { status?: number; mpResult?: unknown };
    error.status = response.status;
    error.mpResult = result;
    throw error;
  }
  return result;
}
