# Gaps da Agenda Ágil para copiar — exploração 08/12/2026

Painel da Brenda (Studio Brenda Beauty, LatePoint) explorado somente leitura.
O que o nosso site já tem não está aqui. Ordem de prioridade do relatório.

## P1 — Receita e retenção
1. **Indicadores de comparecimento, falta e recuperação** — taxa de comparecimento, falta e cancelamento (cliente vs. interno), receita perdida por faltas/cancelamentos e quanto foi recuperado. Bloco **Pagamento online**: % concluídos vs. abandono de checkout, receita perdida por abandono, quanto recuperado e quanto aguarda pagamento, com gráfico mensal empilhado (aguardando/pago/cancelado/vencido).
2. **Conciliação / contas a receber por data do atendimento** — cartões Faturamento, Recebido, Em atraso e A receber; filtro por profissional; separação Realizado/Previsto. É a visão de inadimplência que nosso financeiro não tem.
3. **Prontuário livre por cliente** — campo de texto livre para registro/evolução, separado da anamnese (que é formulário). Idealmente por atendimento também.
4. **Calculadora de precificação** — custos fixos mensais (aluguel, contas, funcionários, contador/sistemas, pró-labore, impostos fixos, outros) + custos variáveis por atendimento (imposto %, taxa da maquininha %) + lucro desejado % por serviço, que sugere o preço.
5. **Relatórios anuais em matriz mês a mês** — Por serviço (valor e quantidade, filtro por profissional e ano); Por forma de pagamento (Pix, cartão, dinheiro, Mercado Pago, boleto); Balanço (entradas, saídas, resultado, alternando Por atendimento / Por pagamento — competência vs. caixa).

## P2 — Operação do dia a dia
6. **Painel mais rico** — R$/hora, atendimentos, horas trabalhadas, novos clientes e ticket médio, todos com variação % vs. período anterior; seletor de período, filtro por profissional e serviço, botão "Ver balanço", olho para ocultar valores; gráfico de linha; "Próximos Atendimentos" com contagem regressiva ("em 12 minutos"); "Visualização do dia" — linha do tempo por profissional com linha vermelha "agora" e blocos coloridos por serviço.
7. **Calendário mensal como mapa de calor de ocupação** — linhas = dias, colunas = profissionais, barras coloridas por serviço; marcação de folga/fechado. Visão Lista cronológica com "Tempo restante" até cada atendimento. Visão Semanal em grade 7 dias × horas. No dia: filtro por profissional, botão "Expandir" (tela cheia), blocos com cor por serviço e selo "Confirmado pelo cliente".
8. **Detalhe do agendamento mais completo** — status do agendamento e status de confirmação do cliente separados; campo "Serviço Adicional"; botões de mensagens WhatsApp (confirmação, lembrete 1 dia antes, lembrete do dia, editar modelos); cartão do cliente com total de atendimentos e acesso a cadastro, atendimentos, prontuário e anamnese; valor editável; bloco "Saldo e pagamentos" (pagamentos totais, saldo devedor) e "Adicionar pagamento" (registro manual por agendamento); "Visualizar histórico" (quem e quando criou/alterou); "Criar recorrência" dentro do agendamento.
9. **Histórico de atividades global** — trilha de auditoria com filtros por tipo de ação, mostrando diferenças campo a campo (antes/depois) e quem fez cada ação.
10. **Serviços: add-ons, grupo e agenda própria** — serviços adicionais junto ao principal; atendimento em grupo (capacidade máxima por horário); agenda própria por serviço (dias/horários e folgas específicos); materiais consumidos (baixa automática de estoque por atendimento); cobrança de sinal só de clientes novos; intervalo de exibição dos horários (5–120 min); visibilidade (público x só admin/profissional); cor por serviço (usada no calendário todo); foto/descrição no fluxo público; "Cobrança Pix: ativo/inativo" por serviço.

## P3 — Cliente, automação e apresentação
11. **Automação de WhatsApp — desenho a copiar** — interruptores separados para o cliente (Confirmação, Lembrete 24h, Lembrete 2h, Cancelamento, Aniversário, Recuperação de cliente inativo configurável 15–90 dias) e notificações **à profissional** (novo agendamento e cancelamento, via WhatsApp). Templates com variáveis (código de confirmação, serviço, datas, valores, dados da cliente/profissional/local). Envio automático nesta conta exige contato com o suporte da plataforma.
12. **Portal "Ver meus agendamentos"** — cliente consulta/cancela com login sem senha (código por WhatsApp ou e-mail). Opt-in "Concordo em receber lembretes por WhatsApp" ("Não enviamos Spam") e e-mail opcional.
13. **Ficha da cliente mais completa** — foto, endereço completo (CEP, logradouro, número, bairro, estado, cidade), CPF, aniversário, observações. Lista com filtro por mês de aniversário, telefone com link direto para o WhatsApp, abas "Top por faturamento", "Top por frequência", "Clientes sumidos" e "Clientes que furam a agenda". Histórico "Atendimentos" separa futuros e passados.
14. **Campos personalizados condicionais no fluxo** — política como campo personalizado com exibição condicional; no fluxo público a política aparece em etapa própria ("Avisos"), em cartão rolável, com checkbox; **resumo lateral persistente** (serviço, data/hora, profissional, preço e total) acompanha todas as etapas.
15. **Fluxo público** — começa por categorias com foto e contagem de serviços; serviços em cartões com foto, descrição e preço; opção "Selecionar qualquer um" na escolha da profissional; dias disponíveis em verde e indisponíveis em cinza; horários como botões numa linha do tempo do dia; botões de WhatsApp, Localização (Google Maps) e Instagram.
16. **Página de agendamento configurável** — foto/logo, cor da marca, botões de WhatsApp/Maps/Instagram, **gerador de QR Code para imprimir na recepção** e modelos de mensagens de boas-vindas.
17. **Multi-localização** — mais de uma unidade, cada uma com profissionais vinculados e endereço.
18. **Regras de agendamento que não temos** — primeiro e último agendamento possível (antecedência mínima e horizonte máximo, ex.: 3 meses); "Bloquear apenas novos clientes" (sinal só de quem nunca agendou); "Escolher o profissional como primeira etapa" (inverte o fluxo); intervalo global entre horários; "Folga Rápida" no cabeçalho para bloquear um período rapidamente.
19. **Onboarding gamificado** — checklist de configuração com % de conclusão (ex.: 86%, 6/7), itens descartáveis.
20. **Busca global e personalização de tabelas** — "Buscar cliente, profissional ou serviço" no topo; "Personalizar tabela" (escolher colunas), ordenação por coluna e exportação CSV; coluna "QUANDO" com tempo relativo ("em 14 dias", "Agora", "Finalizado").

## Não encontrado no painel
- Cupons/descontos, cartões-presente, lista de espera e avaliações: nenhum menu ou recurso equivalente.
- Aplicativo móvel próprio: nenhuma referência.
- "Indique e Ganhe" é o programa da plataforma (estúdio indica outros estúdios) — não é rastreamento de indicação entre clientes do estúdio. Faturamento mensal (monthly billing) também sem equivalente visível.
