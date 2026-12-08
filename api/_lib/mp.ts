// ============================================================================
// Mercado Pago — helpers compartilhados (validação de assinatura do webhook
// e chamada à API). Mesma lógica do mercadopago-webhook do Premier Pass.
// ============================================================================
import { createHmac } from 'node:crypto';

export function getMpAccessToken(): string {
  const token = process.env.RAFINHA_MERCADOPAGO_ACCESS_TOKEN;
  if (!token) {
    // Detalhe técnico só no log do servidor: quem chama recebe uma mensagem
    // amigável — o nome da variável nunca chega na tela da cliente.
    console.error('[MP] RAFINHA_MERCADOPAGO_ACCESS_TOKEN não configurado');
    throw new Error('Pagamento indisponível no momento. Tente novamente em instantes ou fale com o estúdio pelo WhatsApp.');
  }
  return token;
}

export function mpApiBase(): string {
  return 'https://api.mercadopago.com';
}

export function webhookNotificationUrl(): string {
  const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  if (frontend) return `${frontend}/api/mercadopago-webhook`;
  // Sem FRONTEND_URL configurado, quem chama completa com a origem da requisição.
  return '/api/mercadopago-webhook';
}

/**
 * Valida a assinatura x-signature do webhook do Mercado Pago (HMAC-SHA256).
 * Manifest: `id:<dataId>;request-id:<xRequestId>;ts:<ts>;`
 * (mesma regra do webhook do Premier Pass).
 */
export function verifyWebhookSignature(
  xSignature: string | null,
  xRequestId: string | null,
  dataId: string,
  secret: string,
): boolean {
  if (!xSignature || !xRequestId) return false;
  try {
    const parts: Record<string, string> = {};
    xSignature.split(',').forEach((part) => {
      const [key, value] = part.split('=');
      if (key && value) parts[key.trim()] = value.trim();
    });
    const ts = parts['ts'];
    const v1 = parts['v1'];
    if (!ts || !v1) return false;
    const manifest = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
    const calculated = createHmac('sha256', secret).update(manifest).digest('hex');
    return calculated.length === v1.length &&
      Buffer.from(calculated, 'utf8').equals(Buffer.from(v1, 'utf8'));
  } catch {
    return false;
  }
}

export async function mpFetch(path: string, init?: RequestInit): Promise<any> {
  const response = await fetch(`${mpApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getMpAccessToken()}`,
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
