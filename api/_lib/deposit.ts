// Depósito configurável por serviço (ideia da Brenda) — lado do servidor.
// A configuração vive nas colunas de services (ver
// db/migrations/2026-12-07-deposit-config.sql). Enquanto o SQL não for
// aplicado, as colunas não existem e tudo se comporta como hoje (sinal de
// 50%, sem opção de 100%): depositConfigAvailable() detecta as colunas e os
// endpoints só usam o novo caminho quando elas existem. A conta aqui é a
// mesma do frontend (src/config/deposit.ts) e da função create_booking.
import { sql } from './db.js';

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

/** Lê a configuração de sinal de uma linha de services (com defaults). */
export function depositConfigOf(row: any): DepositConfig {
  if (!row) return DEFAULT_DEPOSIT_CONFIG;
  return {
    deposit_type: row.deposit_type === 'fixed' ? 'fixed' : 'percent',
    deposit_percent:
      Number.isInteger(row.deposit_percent) && row.deposit_percent > 0 && row.deposit_percent <= 100
        ? row.deposit_percent
        : 50,
    deposit_fixed_cents:
      Number.isInteger(row.deposit_fixed_cents) && row.deposit_fixed_cents > 0
        ? row.deposit_fixed_cents
        : null,
    allow_full_payment: row.allow_full_payment === true,
  };
}

/** true quando as colunas de depósito já existem (SQL aplicado). */
export async function depositConfigAvailable(): Promise<boolean> {
  const rows = await sql`
    SELECT COUNT(*)::int AS n
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'services'
      AND column_name IN ('deposit_type', 'deposit_percent', 'deposit_fixed_cents', 'allow_full_payment')
  `;
  return Number(rows[0]?.n ?? 0) >= 4;
}

/** true quando a coluna payment_kind já existe em bookings. */
export async function paymentKindAvailable(): Promise<boolean> {
  const rows = await sql`
    SELECT COUNT(*)::int AS n
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'bookings'
      AND column_name = 'payment_kind'
  `;
  return Number(rows[0]?.n ?? 0) >= 1;
}
