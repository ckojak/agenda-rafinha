# Lash Rhafinha Morais — Site de Agendamento

Site de agendamento online para o estúdio de extensão de cílios da **Rafinha Moraes**
([@lash.rhafinhamorais](https://www.instagram.com/lash.rhafinhamorais) — Jardim Primavera,
Duque de Caxias/RJ).

A cliente escolhe o serviço, o dia e o horário, informa nome e WhatsApp e paga
**50% de sinal** — via **Pix** (QR Code + copia-e-cola na própria página) ou **cartão**
(paga na tela do Mercado Pago e volta). Quando o pagamento é confirmado, o horário
trava automaticamente. Sem sinal, a reserva expira em 30 minutos e o horário é
liberado de novo.

> **Nada de Supabase aqui.** O banco é **Neon Postgres** (plano gratuito) e o backend
> são **Vercel Serverless Functions** no mesmo repositório. O padrão de pagamento
> (Pix + Checkout Pro + webhook) foi adaptado do checkout do **Premier Pass**.

---

## O que o site faz

### Para a cliente (página inicial `/`)
1. Escolhe o serviço (preço, duração e valor do sinal de 50% à mostra).
2. Escolhe o dia (só dias de atendimento; fechado aparece apagado).
3. Escolhe o horário — só aparecem os livres; ocupado aparece como
   **"indisponível"**, sem mostrar o nome de quem agendou.
4. Informa nome, WhatsApp e e-mail (opcional).
5. Paga o sinal de 50%:
   - **Pix:** QR Code + copia-e-cola exibidos na hora, na própria página.
     A tela fica aguardando e confirma sozinha quando o Pix cai.
   - **Cartão:** abre a tela do Mercado Pago, a cliente digita os dados lá,
     paga e volta para a página de retorno (`/retorno`), que confirma o status.
6. Horário confirmado — os outros 50% são pagos no dia, no estúdio.

### Para a administradora (painel `/admin`, com senha)
- **Agenda:** agendamentos do dia, com cliente, serviço, horário, quem já pagou
  e quem está pendente. Pode confirmar pagamento manualmente, cancelar,
  marcar falta e marcar como concluído (concluir baixa sozinho 1 sessão de
  pacote e o material do estoque, quando configurados).
- **Serviços:** cadastra e edita serviços (nome, preço, duração, ativo, sinal
  configurável por serviço e opção de pagar 100%). O preço muda na hora no
  site — **nada de preço fixo no código**.
- **Pacotes:** modelos de pacote de sessões, venda para a cliente e sessões
  restantes (baixa automática ao concluir o atendimento).
- **Estoque:** produtos, entradas/saídas/ajustes e o que cada serviço consome
  por atendimento (baixa automática ao concluir).
- **Anamnese:** modelos de questionário, link único por agendamento (a cliente
  preenche e assina antes de vir) e respostas enviadas.
- **Recorrências:** séries semanais, quinzenais ou mensais; cada ocorrência é
  um agendamento pendente pago pela cliente em "Ver meus agendamentos".
- **Profissionais:** cadastra profissionais (cada serviço pertence a uma),
  ordem de exibição e taxa de comissão por atendimento concluído.
- **Horários:** edita os dias e horários de atendimento.
- **Financeiro:** sinais recebidos no período, confirmados e aguardando,
  faturamento, ticket médio, ranking por serviço, gráfico e export CSV.
- **Caixa:** entradas/saídas avulsas do estúdio, comissões geradas ao concluir
  atendimentos, fechamento de caixa (esperado vs. contado) e export CSV.
- **Clientes:** QR da página pública (para imprimir ou por na bio), bloqueio
  de cliente para agendamento online, listas de faltosos e de clientes
  perdidas (com atalho de WhatsApp para recuperar).
- **Automação de WhatsApp:** em breve — hoje os lembretes são manuais de
  1 toque na aba Agenda; a aba mostra o que será automatizado e o que falta
  para ligar (API oficial do WhatsApp + modelos aprovados + agendador).

Regras do agendamento (validadas no servidor): mínimo de **2h de
antecedência**, no máximo **3 agendamentos futuros por cliente** e cancelamento
pela própria cliente até **4h antes** do horário, em "Ver meus agendamentos".

---

## Como funciona o pagamento

### Pix (QR Code na página)
1. O frontend chama `POST /api/create-booking-pix`.
2. A API cria a reserva no banco (`create_booking`) — com trava de concorrência
   por dia e o sinal calculado **no servidor** (50% do preço do serviço).
3. A API chama `POST https://api.mercadopago.com/v1/payments` com
   `payment_method_id: 'pix'` e devolve `qr_code`, `qr_code_base64` (imagem) e
   o copia-e-cola. `X-Idempotency-Key` = id do agendamento.
4. O webhook do Mercado Pago avisa `POST /api/mercadopago-webhook`, que busca
   o pagamento direto na API do MP, **confere o valor** e marca o agendamento
   como confirmado.

> **Detalhe importante (lição do Premier Pass):** a chamada do Pix **NÃO** envia
> `date_of_expiration`. Com esse campo, o Pix expirava em ~60s em produção.
> Sem ele, o Mercado Pago aplica o prazo padrão dele. O prazo que vale aqui é
> o da **reserva** (30 min, configurável) — é ele que libera o horário.

### Cartão (Checkout Pro com redirecionamento)
1. O frontend chama `POST /api/create-booking-card-checkout`.
2. A API cria a reserva e uma **preferência** no Mercado Pago
   (`POST /checkout/preferences`, `installments: 12` — juros do comprador,
   conforme a configuração da conta da vendedora).
3. O frontend redireciona para o `init_point`. A cliente digita os dados do
   cartão **na tela do Mercado Pago**, paga e volta para `/retorno`.
4. O mesmo webhook confirma o agendamento.

### Split por profissional (desde 08/12/2026)
Cada profissional conecta a **própria conta Mercado Pago** (aba Pagamentos do
painel → "Conectar Mercado Pago" na linha dela; ela autoriza com o login do
MP dela — o Carlos não consegue conectar por ela). O sinal dos agendamentos
dela cai **direto na conta dela**; a plataforma fica com R$ 2,00 por
pagamento via `application_fee` (Pix) / `marketplace_fee` (cartão), e a taxa
é dividida 50/50 entre cliente e profissional (ver `src/config/fees.ts`).
- **Sem conexão** (ou token recusado): cai no fallback — o dinheiro vai para
  a conta do administrador (`RAFINHA_MERCADOPAGO_ACCESS_TOKEN`), a cliente
  paga a taxa cheia e o repasse é manual na aba Financeiro. A venda não trava.
- **Mesma conta em duas profissionais: proibido** — o callback recusa com
  `mp=erro_vinculo` em vez de roubar a conexão.
- O webhook procura o pagamento no token de **cada** vendedora conectada
  antes de cair para o do administrador.
- **"Parcelado comprador" é por conta:** cada profissional configura na
  PRÓPRIA conta MP (Custos > Taxas e parcelas > Parcelamento) antes de
  receber no cartão — senão ela absorve os juros do parcelamento.
- O botão "Confirmar no WhatsApp" vai para o número da profissional do
  agendamento (campo WhatsApp no cadastro dela, aba Profissionais). Sem
  número cadastrado, aponta para o WhatsApp do estúdio. O número nunca
  aparece na lista pública de profissionais.

### O que é salvo — e o que NUNCA é salvo
| Salvo | Onde |
|---|---|
| Nome, WhatsApp e e-mail da cliente | `bookings` |
| Serviço, data, hora, valor do sinal, status | `bookings` |
| Id do pagamento e da preferência no MP | `bookings` / `payments` |
| Bandeira do cartão (ex.: `visa`) e últimos 4 dígitos | `payments` |
| Todas as notificações do webhook | `webhook_logs` |

**NUNCA salvo:** número do cartão, CVV, validade. Os dados do cartão só existem
na tela do Mercado Pago — não passam por este servidor.

### Anti-fraude e consistência
- **Valor calculado no servidor:** o frontend nunca decide quanto cobrar.
- **Webhook com validação de assinatura:** HMAC-SHA256 do `x-signature` com
  `RAFINHA_MERCADOPAGO_WEBHOOK_SECRET`. Sem o segredo, segue com alerta —
  porque o dado que vale vem da API do MP, não do corpo da notificação.
- **Conferência de valor:** pagamento aprovado com valor menor que o sinal é
  rejeitado como `underpaid` e **não** confirma o horário.
- **Idempotência:** `X-Idempotency-Key` = id do agendamento; retry do frontend
  reutiliza a reserva e o Pix já gerado; webhook repetido não duplica nada.
- **Trava de concorrência:** `create_booking` usa advisory lock por dia +
  índice único parcial `(booking_date, start_time)` para reservas ativas.
- **Reserva com expiração:** pendente sem pagamento por mais de **30 minutos**
  (variável `PENDING_HOLD_MINUTES`) vira `expired` e libera o horário. A
  limpeza acontece de forma oportunista em cada consulta/criação e pelo cron
  `GET /api/cron/release-expired` (veja o passo de deploy).

---

## Estrutura do repositório

```
agenda-rafinha/
├── src/                    # Frontend React + Vite + Tailwind (mobile-first)
│   ├── lib/api.ts          # Cliente HTTP da API (/api/*)
│   ├── lib/format.ts       # Formatação pt-BR
│   ├── config/             # Textos e regras em código: brand, policy,
│   │                       # privacy, reminders, fees, deposit,
│   │                       # booking-limits, whatsapp-automation
│   ├── components/
│   │   ├── Header.tsx
│   │   ├── BrandPhoto.tsx
│   │   ├── Snowfall.tsx
│   │   └── ErrorBoundary.tsx
│   └── pages/
│       ├── BookingPage.tsx # fluxo da cliente
│       ├── ReturnPage.tsx  # retorno do Checkout Pro
│       ├── AnamnesePage.tsx # /anamnese?token=... (pública, por link)
│       ├── PrivacyPage.tsx # /privacidade
│       └── AdminPage.tsx   # login + painel da admin (todas as abas)
├── api/                    # Vercel Serverless Functions (Node + TypeScript)
│   │                       # Limite do plano Hobby: 12 funções — hoje são 11
│   │                       # + api/anamnese.ts (12ª). Novas rotas públicas
│   │                       # precisam caber em arquivos existentes.
│   ├── _lib/
│   │   ├── db.ts           # cliente Neon (DATABASE_URL)
│   │   ├── auth.ts         # sessão por cookie assinado (SESSION_SECRET)
│   │   ├── mp.ts           # helpers do Mercado Pago + assinatura do webhook
│   │   ├── mp-seller.ts    # split: token da vendedora (só na split-mp)
│   │   ├── http.ts         # respostas JSON padronizadas
│   │   ├── deposit.ts      # sinal configurável por serviço
│   │   ├── limits.ts       # limites de agendamento (servidor)
│   │   └── features.ts     # detecção de tabelas opcionais (information_schema)
│   ├── services.ts         # GET /api/services (catálogo público)
│   ├── professionals.ts    # GET /api/professionals
│   ├── business-hours.ts   # GET /api/business-hours
│   ├── slots.ts            # GET /api/slots?date&duration&professional_id
│   ├── booking-status.ts   # GET /api/booking-status?booking_id
│   ├── my-bookings.ts      # GET/POST /api/my-bookings (consulta e cancelamento)
│   ├── create-booking-pix.ts
│   ├── create-booking-card-checkout.ts
│   ├── mercadopago-webhook.ts
│   ├── anamnese.ts         # GET/POST /api/anamnese (pública, por token)
│   ├── cron/release-expired.ts
│   ├── mp/oauth-start.ts   # split: início do OAuth (só na split-mp)
│   ├── mp/oauth-callback.ts
│   └── admin/[resource].ts # 1 função para TODOS os endpoints admin:
│                           # login | logout | session | bookings | services |
│                           # professionals | business-hours | reminders |
│                           # packages | stock | anamnese | recurrences |
│                           # finance | clients
├── db/
│   ├── schema.sql          # tabelas + funções (services, bookings, payments...)
│   ├── seed.sql            # serviços e horários iniciais (preços reais 07/12)
│   └── migrations/         # uma migração por mudança; NUNCA aplicar sem
│                           # a confirmação do Carlos (regra dele)
├── docs/
│   ├── comparacao-agenda-agil.md  # o que falta para chegar nos 99,9%
│   └── checkup-2026-12-07.md     # auditoria + status das funções
├── scripts/hash-password.mjs  # gera o hash bcrypt da senha da admin
├── .env.example            # todas as variáveis (sem valores reais)
├── vercel.json             # SPA fallback (sem afetar /api/*)
└── README.md
```

> **Branches:** `main` é a produção. `multi-profissional` (multi + fix do admin
> em branco) e `split-mp` (split de pagamentos) aguardam aprovação de merge.
> `features-agenda-agil` (a partir da multi) tem as funções do Agenda Ágil —
> ver a seção abaixo. **Nunca fazer merge sem a aprovação explícita do Carlos.**

## Funções do Agenda Ágil implementadas (branch `features-agenda-agil`)

Na ordem aprovada pelo Carlos. O código degrada com graça quando o SQL ainda
não foi aplicado (detecta as tabelas por `information_schema` e avisa no painel);
sem o SQL, a função fica indisponível mas nada quebra.

| Função | SQL (não aplicado — aguardar confirmação) |
|---|---|
| Depósito configurável por serviço + pagar 100% | `db/migrations/2026-12-07-deposit-config.sql` |
| Limites (2h, máx. 3 futuros, cancelar até 4h antes) | — (sem SQL novo) |
| Pacotes, estoque, anamnese, recorrência | `db/migrations/2026-12-07-pacotes-estoque-anamnese.sql` |
| Financeiro completo (caixa, comissões, fechamento) | `db/migrations/2026-12-07-financeiro-completo.sql` |
| Bloqueio de cliente, faltosos, perdidos, QR | `db/migrations/2026-12-07-clientes-bloqueio-qr.sql` |
| Lembretes automáticos de WhatsApp | — (só placeholder; exige API oficial + modelos + agendador) |

**Atenção:** o preview da Vercel usa o **mesmo banco de produção** — qualquer
reserva criada no preview é real. Só reservas de teste **sem pagar**.

---

## Passo a passo do deploy

### 1. Criar o banco no Neon (grátis)
1. Crie uma conta em [neon.tech](https://neon.tech) e um projeto (região
   `US East (N. Virginia)` ou a mais próxima; plano **Free**).
2. No painel do projeto, copie a **connection string** com pooling
   (termina em `-pooler....neon.tech` — é a indicada para Serverless Functions).
   Ela vira a `DATABASE_URL`.
3. Rode o schema e o seed (substitua pela sua string):
   ```bash
   psql "$DATABASE_URL" -f db/schema.sql
   psql "$DATABASE_URL" -f db/seed.sql
   ```
   Ou cole o conteúdo dos dois arquivos no **SQL Editor** do painel do Neon.

### 2. Credenciais do Mercado Pago (conta do Carlos + split por profissional)
O pagamento roda em **split por profissional**: cada profissional conecta a
própria conta Mercado Pago (aba Pagamentos) e o sinal cai direto na conta
dela. A conta do **Carlos (dono do site)** continua existindo como fallback:
se a profissional ainda não conectou, o dinheiro cai na conta MP dele e ele
repassa para ela. A taxa da plataforma (R$ 2,00 por pagamento) volta para a
conta dele via `application_fee`/`marketplace_fee`.
1. No painel do MP do Carlos: **Suas integrações > Credenciais > Credenciais
   de produção** — copie o **Access Token** (começa com `APP_USR-`).
   Ele vira `RAFINHA_MERCADOPAGO_ACCESS_TOKEN`.
2. Ainda no MP: **Suas integrações > Webhooks** — crie uma assinatura para a URL
   `https://SEU-DOMINIO/api/mercadopago-webhook` (veja o passo 4 para o domínio)
   e copie o **segredo** da assinatura. Ele vira
   `RAFINHA_MERCADOPAGO_WEBHOOK_SECRET`.
   > Se a URL do webhook for configurada antes do deploy, use a URL da Vercel
   > depois do passo 4 e volte aqui para corrigir.

### 3. Criar o repositório no GitHub
```bash
cd agenda-rafinha
git init
git add .
git commit -m "Site de agendamento Lash Rhafinha Morais"
# crie o repositório vazio no GitHub e:
git remote add origin https://github.com/SEU-USUARIO/agenda-rafinha.git
git push -u origin main
```
> **Nunca** suba o `.env` com valores reais. O `.gitignore` já o exclui.

### 4. Conectar na Vercel e cadastrar as variáveis
1. Em [vercel.com](https://vercel.com), **Add New > Project**, importe o
   repositório do GitHub. Framework: **Vite**. O deploy já sobe o frontend e
   as funções de `/api` automaticamente.
2. Em **Project Settings > Environment Variables**, cadastre (todas em
   **Production**; marque também **Preview** se quiser testar):
   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | connection string do Neon (com pooling) |
   | `RAFINHA_MERCADOPAGO_ACCESS_TOKEN` | Access Token de produção do MP |
   | `RAFINHA_MERCADOPAGO_WEBHOOK_SECRET` | segredo do webhook do MP |
   | `ADMIN_PASSWORD_HASH` | hash bcrypt da senha (veja o passo 5) |
   | `SESSION_SECRET` | string longa e aleatória (veja o passo 5) |
   | `FRONTEND_URL` | `https://SEU-DOMINIO` (a URL da Vercel) |
   | `PENDING_HOLD_MINUTES` | `30` (opcional) |
   | `CRON_SECRET` | segredo do cron (opcional, veja o passo 6) |
3. Faça um **redeploy** (Deployments > ⋯ > Redeploy) para as variáveis valerem.

### 5. Criar a senha da administradora
```bash
npm install
npm run hash-password -- "escolha-uma-senha-forte"
```
Copie o hash exibido (começa com `$2b$...`) para `ADMIN_PASSWORD_HASH` na Vercel.
Gere o segredo da sessão:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Cole o resultado em `SESSION_SECRET`. Depois do redeploy, entre em
`https://SEU-DOMINIO/admin` com essa senha.

> **Troca de senha:** gere um novo hash, atualize a variável na Vercel e faça
> redeploy. As sessões antigas continuam válidas até expirarem (7 dias) — para
> invalidar na hora, troque também o `SESSION_SECRET`.

### 6. (Opcional, recomendado) Cron de liberação de reservas
A limpeza de reservas expiradas já acontece sozinha a cada consulta de horários
e a cada criação de reserva. Para liberar mais rápido, agende o endpoint
`GET /api/cron/release-expired` a cada 5 minutos:
- **Vercel Cron** (plano Hobby: 1 execução por dia — pouco; Pro: a cada minuto):
  crie `vercel.json` com a entrada de cron apontando para o endpoint e cadastre
  `CRON_SECRET` (o cron da Vercel envia `Authorization: Bearer <CRON_SECRET>`
  quando configurado via variável — ou use um agendador externo).
- **Agendador externo gratuito** (ex.: cron-job.org): crie um job `GET` para
  `https://SEU-DOMINIO/api/cron/release-expired` a cada 5 minutos, com o header
  `Authorization: Bearer <CRON_SECRET>`.

### 7. Testar antes de divulgar
1. Com as chaves de **teste** do Mercado Pago (`TEST-...`), faça um agendamento
   de teste com Pix e outro com cartão (use os cartões de teste do MP).
2. Confira no painel `/admin` se o agendamento aparece como confirmado e o
   sinal como pago.
3. Troque as chaves de teste pelas de **produção** na Vercel e faça o redeploy.
4. Coloque o link do site na **bio do Instagram** (@lash.rhafinhamorais).

---

## Desenvolvimento local

```bash
npm install
cp .env.example .env   # preencha com os valores de TESTE (nunca produção)
npm run dev            # http://localhost:5173
```

Para testar as funções de API localmente, use a **Vercel CLI**:
```bash
npx vercel dev   # sobe frontend + /api com as variáveis do .env
```

Checagens de tipos:
```bash
npm run build            # frontend (tsc + vite build)
npm run typecheck:api    # funções de /api
```

---

## O que ainda falta o dono providenciar

- [x] **Tabela real de preços** da Rafinha — recebida 07/12 (imagem da tabela dela) e já aplicada no `seed.sql`: Volume Brasileiro R$ 140, Manutenção Brasileiro R$ 100, Volume Egípcio R$ 160, Manutenção Egípcio R$ 115, Mega Volume R$ 220 (sem manutenção), Design com Henna R$ 40. Durações são estimativas (120/90/150/90/180/45 min) — confirmar com ela e ajustar no painel admin.
- [ ] **Dias e horários reais de atendimento** — o seed usa seg–sáb 09:00–18:00
      e domingo fechado (placeholder). Confirmar e ajustar no painel admin.
- [x] **De qual conta Mercado Pago vêm as chaves** — decidido 07/12: conta do
      **Carlos** (a Rafinha não tem MP). O dinheiro cai na conta dele e ele
      repassa para ela; o checkout mostra o nome dele.
- [ ] **Domínio** (opcional): hoje o site usa o domínio da Vercel
      (`*.vercel.app`). Um domínio próprio (ex.: `lashrafinha.com.br`) deixa o
      link da bio mais profissional — dá para comprar e apontar na Vercel depois.
- [ ] **Foto/logo do estúdio** (opcional): hoje o cabeçalho usa a inicial "R".
      Se ela mandar a logo, é só trocar no `Header.tsx`.

---

## Custos

| Item | Custo |
|---|---|
| Neon Postgres (Free) | R$ 0 |
| Vercel (Hobby) | R$ 0 |
| Mercado Pago | só a taxa por transação aprovada (Pix/cartão) |
| Domínio próprio (opcional) | ~R$ 40/ano |

Nenhuma mensalidade de sistema de agenda — diferente da Agenda Ágil
(R$ 99,90/mês, referência da Brenda).
