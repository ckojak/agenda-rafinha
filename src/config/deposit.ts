// Depósito configurável por serviço (ideia da Brenda) — lado do cliente.
// A configuração vem da API (campos opcionais no Service): enquanto o SQL
// de db/migrations/2026-12-07-deposit-config.sql não for aplicado, os
// campos não existem e tudo cai no padrão (sinal de 50%, sem 100%).
// A conta aqui é a mesma do servidor (api/_lib/deposit.ts) e da função
// create_booking — o valor final é sempre recalculado no servidor.
export type PaymentKind = 'deposit' | 'full';

export interface DepositConfig {
  deposit_type: 'percent' | 'fixed';
  deposit_percent: number;
  deposit_fixed_cents: number | null;
  allow_full_payment: boolean;
}

export const DEFAULT_DEPOSIT_CONFIG: DepositConfig = {
  deposit_type: 'percent',
  deposit_percent: 50,
  deposit_fixed_cents: null,
  allow_full_payment: false,
};

/** Lê a configuração de sinal de um serviço (com defaults quando ausente). */
export function depositConfigOf(
  service: {
    deposit_type?: string | null;
    deposit_percent?: number | null;
    deposit_fixed_cents?: number | null;
    allow_full_payment?: boolean | null;
  } | null | undefined,
): DepositConfig {
  if (!service) return DEFAULT_DEPOSIT_CONFIG;
  return {
    deposit_type: service.deposit_type === 'fixed' ? 'fixed' : 'percent',
    deposit_percent:
      typeof service.deposit_percent === 'number' &&
      service.deposit_percent > 0 &&
      service.deposit_percent <= 100
        ? service.deposit_percent
        : 50,
    deposit_fixed_cents:
      typeof service.deposit_fixed_cents === 'number' && service.deposit_fixed_cents > 0
        ? service.deposit_fixed_cents
        : null,
    allow_full_payment: service.allow_full_payment === true,
  };
}

/** Valor a pagar agora (sinal ou integral), em centavos. */
export function calcAmountNowCents(
  priceCents: number,
  cfg: DepositConfig,
  kind: PaymentKind,
): number {
  if (kind === 'full') return priceCents;
  if (cfg.deposit_type === 'fixed' && cfg.deposit_fixed_cents && cfg.deposit_fixed_cents > 0) {
    return Math.min(cfg.deposit_fixed_cents, priceCents);
  }
  const percent = cfg.deposit_percent > 0 && cfg.deposit_percent <= 100 ? cfg.deposit_percent : 50;
  return Math.floor((priceCents * percent + 99) / 100);
}
