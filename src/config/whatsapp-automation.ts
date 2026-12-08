// ===========================================================================
// Automações de WhatsApp PLANEJADAS — ainda NÃO enviam sozinhas.
// O envio automático exige a API oficial do WhatsApp Business (cada
// profissional com o próprio número), modelos de mensagem aprovados pela
// Meta e um agendador no servidor. Enquanto isso, os lembretes são manuais
// (1 toque, wa.me) na aba Agenda, com os textos de src/config/reminders.ts.
// Este arquivo é a fonte única do que será automatizado e do que falta.
// ===========================================================================
import type { ReminderKind } from './reminders';

export interface PlannedAutomation {
  id: string;
  label: string;
  trigger: string;
  template: ReminderKind;
  /** 'manual' = já existe como lembrete manual; 'planejado' = só na automação. */
  status: 'manual' | 'planejado';
}

export const PLANNED_AUTOMATIONS: PlannedAutomation[] = [
  {
    id: 'confirmacao',
    label: 'Confirmação do agendamento',
    trigger: 'Na confirmação do pagamento do sinal',
    template: 'confirmacao',
    status: 'manual',
  },
  {
    id: 'amanha',
    label: 'Lembrete 24h antes',
    trigger: '1 dia antes do atendimento',
    template: 'amanha',
    status: 'manual',
  },
  {
    id: 'hoje',
    label: 'Lembrete 2h antes',
    trigger: '2 horas antes do atendimento',
    template: 'hoje',
    status: 'manual',
  },
  {
    id: 'cancelamento',
    label: 'Aviso de cancelamento',
    trigger: 'Quando o agendamento é cancelado',
    template: 'cancelamento',
    status: 'planejado',
  },
  {
    id: 'aniversario',
    label: 'Aniversário da cliente',
    trigger: 'No aniversário (dia/mês cadastrado na cliente)',
    template: 'aniversario',
    status: 'planejado',
  },
  {
    id: 'recuperacao',
    label: 'Recuperação de cliente sumida',
    trigger: '15 dias sem agendamento',
    template: 'recuperacao',
    status: 'planejado',
  },
];

export interface AutomationPrerequisite {
  label: string;
  detail: string;
  done: boolean;
}

export const AUTOMATION_PREREQUISITES: AutomationPrerequisite[] = [
  {
    label: 'Lembretes manuais por WhatsApp',
    detail: 'Botão na aba Agenda abre o WhatsApp com a mensagem pronta.',
    done: true,
  },
  {
    label: 'Conta WhatsApp Business da profissional na API oficial',
    detail: 'Cada profissional usa o próprio número conectado à API do WhatsApp Business.',
    done: false,
  },
  {
    label: 'Modelos de mensagem aprovados pela Meta',
    detail: 'Os textos abaixo precisam ser submetidos e aprovados como modelos.',
    done: false,
  },
  {
    label: 'Agendador no servidor',
    detail: 'Um cron que dispara nos horários (o plano atual do Vercel só permite 1 execução por dia).',
    done: false,
  },
  {
    label: 'Custo por conversa da Meta',
    detail: 'A Meta cobra por conversa/mensagem — o valor varia por categoria e país.',
    done: false,
  },
];
