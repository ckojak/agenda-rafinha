// ============================================================================
// Login do painel admin — sem serviço externo.
// Senha guardada como hash bcrypt na variável ADMIN_PASSWORD_HASH e sessão
// em cookie HttpOnly assinado com HMAC (SESSION_SECRET).
//
// Cookie: rafinha_admin=<exp>.<hmac>
//   exp  = timestamp de expiração (ms), 7 dias a partir do login
//   hmac = HMAC-SHA256(SESSION_SECRET, `rafinha-admin:${exp}`)
// Nada de dado sensível dentro do cookie — só a expiração e a assinatura.
// ============================================================================
import bcrypt from 'bcryptjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export const SESSION_COOKIE = 'rafinha_admin';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET não configurado');
  return secret;
}

function sign(exp: number): string {
  return createHmac('sha256', getSessionSecret())
    .update(`rafinha-admin:${exp}`)
    .digest('hex');
}

function parseCookies(req: VercelRequest): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function isAuthenticated(req: VercelRequest): boolean {
  try {
    const raw = parseCookies(req)[SESSION_COOKIE];
    if (!raw) return false;
    const [expStr, sig] = raw.split('.');
    const exp = Number(expStr);
    if (!expStr || !sig || !Number.isFinite(exp) || exp < Date.now()) return false;
    const expected = sign(exp);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function createSessionCookie(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const value = `${exp}.${sign(exp)}`;
  const secure = process.env.VERCEL_ENV ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; SameSite=Lax${secure}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.VERCEL_ENV ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!hash) throw new Error('ADMIN_PASSWORD_HASH não configurado');
  if (!password) return false;
  return bcrypt.compare(password, hash);
}

/** Responde 401 se não houver sessão válida. Retorna true quando autorizado. */
export function requireAdmin(req: VercelRequest, res: VercelResponse): boolean {
  if (!isAuthenticated(req)) {
    res.status(401).json({ success: false, error: 'Não autenticado — faça login no painel admin' });
    return false;
  }
  return true;
}
