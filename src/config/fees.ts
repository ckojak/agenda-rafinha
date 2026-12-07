// Taxa de serviço — cobrada junto com o sinal, ANTES do pagamento.
//
// VALORES REAIS (confirmados no site oficial do Mercado Pago em 07/12/2026):
//   Pix: 0,99% na hora. Cartão à vista: 4,98% recebendo na hora.
// O SQL de db/migrations/2026-12-07-policy-fee.sql já foi aplicado
// (07/12), então a taxa é gravada em bookings.fee_amount_cents.
//
// MODELO (decisão do Carlos, 07/12 — "Modelo B"): o cliente paga a taxa
// por cima do sinal. A taxa cobre o percentual do Mercado Pago sobre o
// TOTAL (sinal + taxa) + o ganho nosso (fixed). No split, a taxa inteira
// volta para a conta do administrador via application_fee (Pix) /
// marketplace_fee (cartão); a vendedora recebe o sinal menos a taxa do MP.
//   taxa = (sinal × percent/100 + fixed) / (1 − percent/100)
//   valor cobrado = sinal + taxa
//   O restante no estúdio continua sendo preço − sinal (a taxa não abate
//   o preço).
//
// percent: taxa do Mercado Pago sobre o total (%). fixed: ganho nosso em R$.
// Ex.: sinal R$ 90,00 no Pix → taxa R$ 1,91 (total R$ 91,91); no cartão →
// taxa R$ 5,77 (total R$ 95,77).
export const serviceFee = {
  pix: { percent: 0.99, fixed: 1 },
  card: { percent: 4.98, fixed: 1 },
} as const;

/** Taxa em centavos para um sinal (em centavos) e um meio de pagamento. */
export function calcFeeCents(depositCents: number, method: 'pix' | 'card'): number {
  const fee = serviceFee[method];
  const rate = fee.percent / 100;
  const value = (depositCents * rate + fee.fixed * 100) / (1 - rate);
  return Math.max(0, Math.round(value));
}
