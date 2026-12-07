// GET /api/admin/session — diz se há sessão válida (o frontend usa para
// decidir entre mostrar o login ou o painel).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isAuthenticated } from '../_lib/auth.js';
import { json, methodNotAllowed } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  return json(res, 200, { success: true, authenticated: isAuthenticated(req) });
}
