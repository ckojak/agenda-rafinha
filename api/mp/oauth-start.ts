// ============================================================================
// GET /api/mp/oauth-start — início do OAuth "Conectar Mercado Pago".
// Redireciona a administradora para a tela de autorização do Mercado Pago.
// O Client ID vem de variável de ambiente (MP_APP_CLIENT_ID) — nunca do
// frontend. A redirect_uri é a própria implantação que responde (preview
// ou produção), para o callback voltar para cá.
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { json, requestBaseUrl } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const clientId = process.env.MP_APP_CLIENT_ID;
  if (!clientId) {
    return json(res, 500, {
      success: false,
      error: 'MP_APP_CLIENT_ID não configurado na Vercel',
    });
  }
  // Profissional que está conectando a conta dela: o id viaja no `state`
  // do OAuth e o Mercado Pago o devolve intacto no callback.
  const professionalId = String(req.query.professional_id || '');
  if (professionalId && !/^[0-9a-f-]{36}$/i.test(professionalId)) {
    return json(res, 400, { success: false, error: 'Profissional inválida' });
  }
  const redirectUri = `${requestBaseUrl(req)}/api/mp/oauth-callback`;
  const url =
    'https://auth.mercadopago.com/authorization' +
    `?client_id=${encodeURIComponent(clientId)}` +
    '&response_type=code&platform_id=mp' +
    (professionalId ? `&state=${encodeURIComponent(professionalId)}` : '') +
    `&redirect_uri=${encodeURIComponent(redirectUri)}`;
  res.writeHead(302, { Location: url });
  res.end();
}
