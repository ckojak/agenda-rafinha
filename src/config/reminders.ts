// ============================================================================
// Modelos de mensagem de WhatsApp (lembretes manuais, 1 toque).
// O envio NÃO é automático: o botão abre o wa.me com a mensagem pronta e a
// administradora toca em enviar no WhatsApp. Edite os textos aqui — o
// painel usa sempre a versão atual deste arquivo.
// Variáveis: {nome} {servico} {data} {hora} {endereco}
//   {data} vem no formato brasileiro (ex.: 09/12/2026).
//   {endereco} vem de src/config/brand.ts (BRAND.address).
// ============================================================================
import { BRAND } from './brand';

export const REMINDER_TEMPLATES = {
  confirmacao:
    'Olá, {nome}! Seu agendamento está confirmado: {servico}, {data} às {hora}. Endereço: {endereco}. Qualquer dúvida é só responder aqui. Lash Rhafinha Morais',
  amanha:
    'Olá, {nome}! Lembrando do seu horário amanhã, {data} às {hora} ({servico}). Responda SIM para confirmar. Lembre que remarcação com menos de 24 horas perde o sinal.',
  hoje: 'Oi, {nome}! Seu horário é hoje às {hora}. Está tudo certo para você vir? Te esperamos!',
  aniversario:
    'Parabéns, {nome}! 🎉 A Lash Rhafinha Morais te deseja um feliz aniversário! Que tal comemorar com um olhar renovado? Responda aqui e agende seu horário. 💛',
  cancelamento:
    'Olá, {nome}! Seu agendamento de {servico} no dia {data} às {hora} foi cancelado. Para remarcar, responda aqui. Lash Rhafinha Morais',
  recuperacao:
    'Olá, {nome}! Sentimos sua falta no estúdio — faz um tempo que você não vem fazer {servico}. Que tal agendar um horário? Responda aqui. Lash Rhafinha Morais',
} as const;

export type ReminderKind = 'confirmacao' | 'amanha' | 'hoje' | 'aniversario' | 'cancelamento' | 'recuperacao';

export interface ReminderVars {
  nome: string;
  servico: string;
  data: string;
  hora: string;
}

export function fillReminderTemplate(kind: ReminderKind, vars: ReminderVars): string {
  const rep = (s: string, from: string, to: string) => s.split(from).join(to);
  let out: string = REMINDER_TEMPLATES[kind];
  out = rep(out, '{nome}', vars.nome);
  out = rep(out, '{servico}', vars.servico);
  out = rep(out, '{data}', vars.data);
  out = rep(out, '{hora}', vars.hora);
  out = rep(out, '{endereco}', BRAND.address || 'Jardim Primavera, Duque de Caxias');
  return out;
}

/** Link wa.me com a mensagem pronta. O telefone vem só com dígitos (DDD + número). */
export function whatsappReminderUrl(phoneDigits: string, message: string): string {
  const digits = phoneDigits.replace(/\D/g, '');
  return `https://wa.me/55${digits}?text=${encodeURIComponent(message)}`;
}
