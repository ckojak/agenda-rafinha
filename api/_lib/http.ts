// ============================================================================
// Helpers HTTP das Serverless Functions (respostas JSON padronizadas).
// ============================================================================
import type { VercelRequest, VercelResponse } from '@vercel/node';

export function json(res: VercelResponse, status: number, body: unknown): void {
  res.status(status).json(body);
}

export function ok(res: VercelResponse, body: Record<string, unknown> = {}): void {
  json(res, 200, { success: true, ...body });
}

export function badRequest(res: VercelResponse, message: string): void {
  json(res, 400, { success: false, error: message });
}

export function methodNotAllowed(res: VercelResponse, allowed: string[]): void {
  res.setHeader('Allow', allowed.join(', '));
  json(res, 405, { success: false, error: 'Método não permitido' });
}

/** Lê o corpo JSON (a Vercel já faz o parse quando o content-type é JSON;
 *  este helper cobre também o caso de vir como string). */
export function readBody(req: VercelRequest): Record<string, any> {
  const body = (req as any).body;
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return {};
    }
  }
  return body as Record<string, any>;
}

/** URL base pública do site (usada nas URLs de retorno do Checkout Pro). */
export function frontendUrl(req: VercelRequest): string {
  const configured = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  if (configured) return configured;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  if (host) return `${proto}://${host}`;
  return 'http://localhost:5173';
}

/** URL base da implantação que está respondendo (preview ou produção).
 *  Usar para OAuth e webhook: o redirect/notification precisa apontar para
 *  a mesma implantação que criou o pagamento, senão o preview testaria
 *  contra a produção. */
export function requestBaseUrl(req: VercelRequest): string {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  if (host) return `${proto}://${host}`;
  return frontendUrl(req);
}
