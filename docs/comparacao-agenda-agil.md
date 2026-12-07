# Comparação — Agenda Ágil (Studio Brenda Beauty) x site da Rafinha

Levantamento feito em 07/12/2026, somente leitura, no painel admin da Agenda Ágil do Studio Brenda Beauty (WordPress + plugin LatePoint). Login autorizado pela própria Brenda. Nada foi criado, editado, cancelado ou apagado; nenhum dado pessoal de clientes foi copiado.

## Plano

- **Não foi possível confirmar o plano dentro do painel:** percorri Configurações, Recomendações e Indique e Ganhe e em nenhum lugar aparecem o nome do plano nem o preço.
- Fica só o que a Brenda informou: **Plano Ouro, R$ 89/mês** (não confirmado visualmente).
- O site oficial (agendaagil.com) anuncia plano único de **R$ 99,90/mês**.
- Indício indireto: o Indique e Ganhe fala em desconto na mensalidade e mostra 1 indicação ativa de 10 para ganhar um mês grátis.

## Recursos encontrados no painel

- **Painel:** faturamento do mês, atendimentos, horas trabalhadas, novos clientes, ticket médio, faturamento por dia (gráfico), próximos atendimentos e visualização do dia; permite ocultar valores.
- **Calendário:** visões Diário, Semanal, Mensal e Lista; blocos por horário com serviço, profissional e status (Confirmado, Pendente, Remarcado, Cancelado, Chegou, Falta); busca global, "Folga Rápida" e "Novo agendamento".
- **Agendamentos:** Todos, Recorrências (semanal, quinzenal ou mensal) e Indicadores; filtros por profissional/serviço/status/data e exportação em .csv.
- **Clientes:** lista, Top por faturamento, Top por frequência, Clientes sumidos e Clientes que furam a agenda; dá para bloquear um cliente de agendar sozinho sem apagar o cadastro.
- **Entradas de Caixa:** lista de entradas e Formas de pagamento (Dinheiro, Pix, Cartão de Débito, Cartão de Crédito, Transferência, Pacote, Link de pagamento).
- **Saídas de Caixa:** adicionar saída, lista e Classificações (aluguel, consumo, funcionários etc.), com contas parceladas e fixas.
- **Anamneses:** modelos de ficha e últimas preenchidas; a ficha é enviada por link para a cliente responder pelo celular e assinar.
- **Serviços:** 29 ativos e 2 inativos, em categorias (Cílios, Sobrancelhas, Unhas simples, Unhas de gel), cada um com duração, preço, profissional, horário padrão e cobrança Pix ativa ou não; Categorias e Precificação (reajuste em massa).
- **Pacotes:** pacotes vendidos e modelos de pacote (nenhum modelo cadastrado e nenhum vendido no momento); o sistema desconta as sessões automaticamente.
- **Estoque:** Produtos e Movimentações (nenhum produto cadastrado no momento); o sistema pode descontar o material gasto a cada atendimento.
- **Profissionais:** 3 profissionais, cada um com login próprio, serviços que atende, horários personalizados e comissões (percentual por profissional, com lançamento da comissão como saída).
- **Relatórios Financeiro:** Balanço, Faturamento por serviço, Entradas por forma de pagamento, Conciliação e Saídas por classificação, com visão anual por mês e por serviço.
- **Horários de Atendimento:** agenda semanal geral, horários personalizados por profissional, dias personalizados e feriados/folgas (inclusive folgas já marcadas em janeiro de 2027).
- **Página de Agendamento:** link público, QR code, cor da marca (verde), botões de WhatsApp, Instagram e Google Maps; a cliente pode ordenar os serviços exibidos.
- **Política da Empresa:** texto de regras aceito pela cliente antes de agendar (sinal obrigatório, remarcação com menos de 24h perde o sinal, só 1 remarcação, falta perde o sinal, tolerância de 10 minutos, sem acompanhantes).
- **Conexão WhatsApp:** conectada, com automações ligadas — confirmação de agendamento, lembrete 24h antes, lembrete 2h antes, cancelamento, aniversário e recuperação de cliente inativo (após 15 dias sem agendar); a profissional também recebe avisos de novo agendamento, cancelamento e lembrete 2h antes.
- **Localizações:** suporte a mais de um endereço.
- **Configurações:** Geral (intervalo de 90 min entre horários, limite de agendamentos simultâneos, antecedência mínima de 2h, agenda aberta até 14 dias, até 3 agendamentos futuros por cliente, cancelamento até 4h antes, login do cliente por WhatsApp, campo de CPF, portal sem senha), Dados Cadastrais, Pagamentos Online (Mercado Pago configurado), Template de Mensagens (lembrete 1 dia antes, lembrete do dia e novo agendamento; alterações de texto só via suporte) e Histórico de Atividades.
- **Outros:** Recomendações (6 de 7 concluídas, 86% — falta só personalizar a página com foto), Indique e Ganhe, Central de Ajuda com guias ilustrados, Suporte no WhatsApp e possibilidade de instalar o sistema como aplicativo no celular.
- **Portal do Cliente:** a cliente entra só com o telefone (sem senha) e vê/cancela seus agendamentos.

## Gaps — o que a Agenda Ágil tem e vale levar para o site da Rafinha

1. Lembretes automáticos no WhatsApp (confirmação, 24h e 2h antes), recuperação de cliente inativo e mensagem de aniversário. *(No nosso site hoje é manual via wa.me; automático precisa de API oficial do WhatsApp + modelos aprovados + cron — roadmap.)*
2. Política da empresa com aceite obrigatório antes de confirmar — a dela tem tolerância de **10 minutos** (a da Rafinha ainda está "[definir] minutos").
3. Portal da cliente sem senha (só telefone) para ver/cancelar agendamentos. *(O nosso já tem consulta por WhatsApp.)*
4. Agendamentos recorrentes.
5. Pacotes com desconto automático de sessões.
6. Controle de estoque com baixa automática por atendimento.
7. Financeiro completo (entradas, saídas, comissões por profissional, conciliação e relatórios por serviço e por forma de pagamento).
8. Fichas de anamnese digitais com assinatura.
9. Listas de recuperação (clientes sumidos e que furam a agenda) com atalho de WhatsApp; bloqueio de cliente.
10. Multi-profissional com agenda e comissão próprias.
11. Folgas/feriados e horários por profissional/serviço/local.
12. Página pública personalizável com QR code e botões de WhatsApp/Instagram/Maps.
13. App instalável no celular.

## Fluxo de agendamento (página pública, observado até a etapa de dados, sem concluir)

1. Escolher o serviço, por categoria, com duração e preço visíveis.
2. Escolher a profissional (ou "qualquer uma").
3. Calendário com dias disponíveis em verde e indisponíveis em vermelho, e horários livres em linha do tempo (ex.: 08/12 com apenas 11:30, 12:00 e 12:30).
4. Leitura e aceite obrigatório da Política da Empresa.
5. Dados da cliente (nome, sobrenome, WhatsApp com DDD +55, e-mail opcional e opt-in de lembretes por WhatsApp), com resumo lateral permanente (serviço, data/hora, profissional, valor e aceite da política).

Destaques: fluxo guiado em etapas num único modal; o sinal via Pix é por serviço (alguns serviços têm cobrança Pix ativa, outros não); limites embutidos (antecedência mínima de 2h, no máximo 3 agendamentos futuros por cliente, cancelamento até 4h antes).
