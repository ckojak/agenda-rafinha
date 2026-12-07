# Roteiro de teste — Split 1:1 do Mercado Pago (sandbox)

Branch: `split-mp`. **Nada aqui vai para produção antes do teste no preview.**
O objetivo: o sinal cai direto na conta Mercado Pago da Rhafinha; a taxa de
serviço (se maior que zero) volta para a conta do administrador via
`application_fee` (Pix) ou `marketplace_fee` (cartão, Checkout Pro).

## 0. Antes de começar — o que precisa existir

1. **SQL aplicado no Neon** (SQL Editor ou psql), nesta ordem:
   - `db/migrations/2026-12-07-policy-fee.sql` (coluna `fee_amount_cents`)
   - `db/migrations/2026-12-07-mp-seller.sql` (tabela `mp_seller_connections`)
   - `db/migrations/2026-12-07-payout.sql` (repasse — Parte 6, opcional aqui)
2. **Variáveis de ambiente na Vercel — ambiente Preview** (não só Production):
   - `MP_APP_CLIENT_ID` — Client ID da aplicação "PremierPass e Tv Oculta"
     (Mercado Pago Developers → Suas aplicações → a aplicação → Client ID)
   - `MP_APP_CLIENT_SECRET` — Client Secret da mesma aplicação
   - As que já existem continuam: `RAFINHA_MERCADOPAGO_ACCESS_TOKEN` (fallback),
     `RAFINHA_MERCADOPAGO_WEBHOOK_SECRET`, `FRONTEND_URL`, `DATABASE_URL`
3. **Redirect URI registrado na aplicação do Mercado Pago:**
   depois do primeiro deploy do preview, copie a URL do preview
   (ex.: `https://agenda-rafinha-git-split-mp-XXXX-ckojak.vercel.app`) e cadastre
   `https://<preview>/api/mp/oauth-callback` em Developers → Suas aplicações →
   a aplicação → Redirect URIs. Sem isso o OAuth recusa o callback.
4. **Usuários de teste (sandbox)** — Mercado Pago Developers → Usuários de teste:
   - Um usuário **vendedor** (vai ser a "Rafinha" no teste)
   - Um usuário **comprador** (vai ser a cliente que paga)
   Anote os logins/senhas dos dois.
5. **Taxa de teste:** na branch, em `src/config/fees.ts`, coloque
   temporariamente `pix: { percent: 0, fixed: 1 }` e `card: { percent: 0, fixed: 1 }`
   (R$ 1,00 de taxa para ver o split acontecer). Faça commit + push e aguarde o
   redeploy do preview. **Zerar antes de ir para produção.**

## 1. Conectar a conta da vendedora

1. Abra o link do preview e entre no painel (`/admin`) com a senha de sempre.
2. Abra a aba **Pagamentos**. Deve aparecer "Não conectado" e o botão
   **Conectar Mercado Pago**.
3. Clique no botão. Você vai para a tela de autorização do Mercado Pago.
4. Faça login com o usuário **vendedor** de teste e autorize a aplicação.
5. Você volta para o painel na aba Pagamentos com "Mercado Pago conectado!" e o
   apelido da conta de teste.
   - Se voltar com erro, confira: redirect URI cadastrado (item 0.3), Client ID
     e Secret no ambiente Preview, e a tabela criada (item 0.1).

## 2. Teste Pix (split)

1. No preview, faça um agendamento (ex.: Design com Henna, R$ 40,00 → sinal
   R$ 20,00 + taxa R$ 1,00 = **R$ 21,00**).
2. Na tela de pagamento, confira o resumo: "Sinal do serviço R$ 20,00",
   "Taxa de serviço R$ 1,00", "Total a pagar agora R$ 21,00".
3. Pague o Pix com a conta do usuário **comprador** de teste.
4. Confira:
   - A tela vira "Horário confirmado!" sozinha (confirmação automática).
   - Na conta do **vendedor** de teste: entrou **R$ 20,00** (o sinal).
   - Na conta do **administrador** (a aplicação): entrou **R$ 1,00** (a taxa).
   - No painel do preview, aba Agenda: o agendamento está Confirmado.
   - No painel, aba Financeiro: o pagamento aparece com sinal R$ 20,00,
     taxa R$ 1,00 e total R$ 21,00.

## 3. Teste cartão (split)

1. Faça outro agendamento e escolha **Cartão**.
2. Pague com um cartão de teste do Mercado Pago (ex.: Visa 4235 6475 0000 0000,
   qualquer validade futura e CVV 123 — dados de teste do MP).
3. Confira: confirmação automática, sinal na conta do vendedor e taxa na conta
   do administrador, como no Pix.

## 4. Teste de fallback (sem conexão)

1. No Neon, apague a linha da conexão:
   `DELETE FROM public.mp_seller_connections;`
2. Faça um agendamento no preview e pague o Pix.
3. Confira: o pagamento funciona do jeito antigo (sinal cai na conta do
   administrador, sem taxa separada) e a aba Pagamentos mostra
   "Não conectado" com o alerta "Reconectar Mercado Pago".
4. Reconecte (item 1) para voltar ao split.

## 5. Teste de renovação do token (opcional)

1. No Neon, force a expiração:
   `UPDATE public.mp_seller_connections SET expires_at = now() - interval '1 hour';`
2. Faça um agendamento e pague.
3. Confira: o pagamento funciona (o token foi renovado sozinho) e o
   `expires_at` na tabela voltou para o futuro.
4. Se a renovação falhar, o painel mostra "Não conectado" — reconecte.

## 6. Pontos de atenção antes de ir para produção

- [ ] A assinatura do webhook validou nos pagamentos split? (Se o webhook
      devolver 401 nos pagamentos da vendedora, avise: a verificação usa o
      secret da aplicação e pode precisar de ajuste para o modo marketplace.)
- [ ] A taxa de teste foi **zerada** em `src/config/fees.ts`?
- [ ] A redirect URI de **produção** (`https://agenda-rafinha.vercel.app/api/mp/oauth-callback`)
      foi cadastrada na aplicação do Mercado Pago?
- [ ] A Rafinha conectou a conta **real** dela (não a de teste) em produção?
- [ ] O SQL foi aplicado no banco de produção (é o mesmo Neon do preview)?

Só depois de todos os itens acima: merge da branch `split-mp` em `main`.
