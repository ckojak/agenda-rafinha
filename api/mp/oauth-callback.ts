// ============================================================================
// GET /api/mp/oauth-callback?code=... — callback do OAuth "Conectar Mercado Pago".
// Troca o code por access_token + refresh_token e guarda na tabela
// mp_seller_connections (só o servidor lê). Depois volta ao painel.
// Segredos: Client ID e Client Secret vêm de variáveis de ambiente
// (MP_APP_CLIENT_ID / MP_APP_CLIENT_SECRET) — nunca do frontend nem do código.
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sql } from '../_lib/db.js';
import { requestBaseUrl } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const base = requestBaseUrl(req);
  const adminUrl = `${base}/admin?tab=pagamentos`;
  const code = String(req.query.code || '');
  const error = String(req.query.error || '');
  if (error || !code) {
    res.writeHead(302, { Location: `${adminUrl}&mp=erro` });
    res.end();
    return;
  }
  const clientId = process.env.MP_APP_CLIENT_ID;
  const clientSecret = process.env.MP_APP_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    res.writeHead(302, { Location: `${adminUrl}&mp=erro_config` });
    res.end();
    return;
  }
  try {
    const redirectUri = `${base}/api/mp/oauth-callback`;
    const tokenRes = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const data: any = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !data?.access_token) {
      throw new Error(data?.message || 'Falha ao trocar o código pelo token');
    }
    const expiresAt = new Date(Date.now() + Number(data.expires_in || 0) * 1000).toISOString();

    // Identifica a vendedora (id + apelido) com o token novo.
    let sellerId = '';
    let nickname: string | null = null;
    try {
      const meRes = await fetch('https://api.mercadopago.com/users/me', {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      const me: any = await meRes.json().catch(() => null);
      sellerId = String(me?.id || '');
      nickname = me?.nickname || null;
    } catch {
      /* segue sem o apelido — o token já está guardado */
    }
    if (!sellerId) throw new Error('Não foi possível identificar a conta Mercado Pago');

    // Profissional que está conectando: veio no `state` do OAuth.
    const state = String(req.query.state || '');
    const professionalId = /^[0-9a-f-]{36}$/i.test(state) ? state : null;
    if (professionalId) {
      const proRows = await sql(
        'SELECT id, name FROM public.professionals WHERE id = $1::uuid AND active = true',
        [professionalId],
      );
      if (!proRows[0]) {
        res.writeHead(302, { Location: `${adminUrl}&mp=erro_profissional` });
        res.end();
        return;
      }
      // A mesma conta MP em duas profissionais é PROIBIDA: se este seller_id
      // já está vinculado a outra profissional, recusa em vez de roubar.
      const clash = await sql(
        `SELECT p.name FROM public.mp_seller_connections c
         JOIN public.professionals p ON p.id = c.professional_id
         WHERE c.seller_id = $1::text AND c.professional_id <> $2::uuid`,
        [sellerId, professionalId],
      );
      if (clash[0]) {
        res.writeHead(302, { Location: `${adminUrl}&mp=erro_vinculo` });
        res.end();
        return;
      }
      // Upsert por profissional: reconectar atualiza a linha dela, mesmo
      // que ela troque de conta Mercado Pago.
      await sql(
        `INSERT INTO public.mp_seller_connections (seller_id, seller_nickname, access_token, refresh_token, expires_at, professional_id)
         VALUES ($1, $2, $3, $4, $5, $6::uuid)
         ON CONFLICT (professional_id) DO UPDATE
           SET seller_id = EXCLUDED.seller_id,
               seller_nickname = EXCLUDED.seller_nickname,
               access_token = EXCLUDED.access_token,
               refresh_token = EXCLUDED.refresh_token,
               expires_at = EXCLUDED.expires_at,
               updated_at = now()`,
        [sellerId, nickname, data.access_token, data.refresh_token, expiresAt, professionalId],
      );
    } else {
      // Sem profissional no state (fluxo antigo): upsert por seller_id.
      await sql(
        `INSERT INTO public.mp_seller_connections (seller_id, seller_nickname, access_token, refresh_token, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (seller_id) DO UPDATE
           SET seller_nickname = EXCLUDED.seller_nickname,
               access_token = EXCLUDED.access_token,
               refresh_token = EXCLUDED.refresh_token,
               expires_at = EXCLUDED.expires_at,
               updated_at = now()`,
        [sellerId, nickname, data.access_token, data.refresh_token, expiresAt],
      );
    }
    res.writeHead(302, { Location: `${adminUrl}&mp=conectado` });
    res.end();
  } catch (err) {
    console.error('[MP-OAUTH] erro no callback', err);
    res.writeHead(302, { Location: `${adminUrl}&mp=erro` });
    res.end();
  }
}
