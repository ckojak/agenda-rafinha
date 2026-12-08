// Taxa de serviço — MODELO 50/50 (decisão do Carlos, 07/12):
// a taxa total (custo do Mercado Pago + ganho nosso) é dividida meio a
// meio entre a cliente e a profissional.
//   - A cliente paga METADE da taxa por cima do sinal.
//   - A profissional absorve a outra metade (descontada do sinal que ela
//     recebe, via application_fee / marketplace_fee).
//   - O ganho nosso é fixo (R$ 2,00 por pagamento) e vem via
//     application_fee (Pix) / marketplace_fee (cartão) — só no split.
// Taxas do MP (site oficial, 07/12): Pix 0,99% na hora; cartão 4,98% na hora.
//   taxa total = 2 × (sinal × %MP + ganho) / (2 − %MP)
//   taxa da cliente = taxa total / 2
//   valor cobrado = sinal + taxa da cliente
//   O restante no estúdio continua sendo preço − sinal (a taxa não abate
//   o preço).
//
// percent: taxa do Mercado Pago sobre o total (%). fixed: ganho nosso em R$.
// Ex.: sinal R$ 90,00 → Pix: taxa total R$ 2,91, cliente paga R$ 1,46
// (total R$ 91,46); cartão: taxa total R$ 6,65, cliente paga R$ 3,33
// (total R$ 93,33). Nos dois casos a gente fica com R$ 2,00 e ela
// absorve ~a outra metade (R$ 1,45 no Pix, R$ 3,32 no cartão).
//
// FALLBACK (sem conexão da vendedora): não há split — o total cai na conta
// do administrador e só o sinal é repassado. Aí a cliente paga a TAXA
// CHEIA (calcFullFeeCents), para o administrador ficar com o ganho de
// R$ 2,00 e a profissional receber o sinal inteiro. É o único caso em que
// a cliente paga a taxa cheia.
export const serviceFee = {
  pix: { percent: 0.99, fixed: 2 },
  card: { percent: 4.98, fixed: 2 },
} as const;

/** Taxa TOTAL em centavos (custo MP + ganho nosso). */
export function calcTotalFeeCents(depositCents: number, method: 'pix' | 'card'): number {
  const fee = serviceFee[method];
  const rate = fee.percent / 100;
  const value = (2 * (depositCents * rate + fee.fixed * 100)) / (2 - rate);
  return Math.max(0, Math.round(value));
}

/** Taxa que a CLIENTE paga no split: metade da taxa total. */
export function calcFeeCents(depositCents: number, method: 'pix' | 'card'): number {
  return Math.round(calcTotalFeeCents(depositCents, method) / 2);
}

/** Taxa CHEIA em centavos (fallback, sem split): (sinal × %MP + ganho) / (1 − %MP). */
export function calcFullFeeCents(depositCents: number, method: 'pix' | 'card'): number {
  const fee = serviceFee[method];
  const rate = fee.percent / 100;
  const value = (depositCents * rate + fee.fixed * 100) / (1 - rate);
  return Math.max(0, Math.round(value));
}

/** Taxa exibida antes do pagamento: metade (split) quando a profissional tem
 *  conta MP conectada; cheia (fallback) quando não tem. É a mesma taxa que o
 *  servidor cobra ao gerar o Pix/cartão — a tela nunca pode mostrar outro
 *  valor. */
export function calcDisplayFeeCents(depositCents: number, method: 'pix' | 'card', mpConnected: boolean): number {
  return mpConnected ? calcFeeCents(depositCents, method) : calcFullFeeCents(depositCents, method);
}

/** Ganho nosso por pagamento, em centavos (vai via application_fee / marketplace_fee). */
export function calcMarketplaceFeeCents(method: 'pix' | 'card'): number {
  return Math.round(serviceFee[method].fixed * 100);
}
