// POST /api/admin/login — { password }
// Confere a senha com o hash bcrypt (ADMIN_PASSWORD_HASH) e cria o cookie
// de sessão assinado (7 dias). Sem e-mail, sem serviço externo.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createSessionCookie, verifyAdminPassword } from '../_lib/auth.js';
import { json, methodNotAllowed, readBody } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const { password } = readBody(req);
    const valid = await verifyAdminPassword(String(password || ''));
    if (!valid) {
      return json(res, 401, { success: false, error: 'Senha incorreta' });
    }
    res.setHeader('Set-Cookie', createSessionCookie());
    return json(res, 200, { success: true, authenticated: true });
  } catch (error: any) {
    return json(res, 500, { success: false, error: error?.message || 'Erro no login' });
  }
}
