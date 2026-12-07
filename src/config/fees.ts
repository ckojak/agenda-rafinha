// Taxa de serviço — cobrada junto com o sinal, ANTES do pagamento.
//
// TUDO ZERADO POR PADRÃO: com percent 0 e fixed 0, o fluxo se comporta
// exatamente como antes (total = sinal, sem linha de taxa no resumo).
//
// ATENÇÃO: só preencha os valores DEPOIS que o SQL de
// db/migrations/2026-12-07-policy-fee.sql for aprovado e aplicado e a
// cobrança for ligada — senão a taxa aparece no resumo mas não é cobrada.
// A cobrança em si (Pix/cartão + confirmação automática) é feita no
// servidor, que lê esta mesma configuração.
//
// percent: porcentagem sobre o sinal (ex.: 5 = 5%). fixed: valor fixo em R$.
// taxa = sinal × percent/100 + fixed, arredondada em 2 casas.
// O valor cobrado = sinal + taxa. O restante no estúdio continua sendo
// preço − sinal (a taxa não abate o preço).
export const serviceFee = {
  pix: { percent: 0, fixed: 0 },
  card: { percent: 0, fixed: 0 },
} as const;

/** Taxa em centavos para um sinal (em centavos) e um meio de pagamento. */
export function calcFeeCents(depositCents: number, method: 'pix' | 'card'): number {
  const fee = serviceFee[method];
  const value = (depositCents * fee.percent) / 100 + fee.fixed * 100;
  return Math.max(0, Math.round(value));
}
