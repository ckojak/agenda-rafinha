// ============================================================================
// Banco de dados — Neon Postgres (driver serverless via HTTP, ideal para
// Vercel Serverless Functions: sem conexão TCP persistente).
// A DATABASE_URL vem das variáveis de ambiente da Vercel (use a string com
// pooling, terminada em -pooler..., do painel do Neon).
// ============================================================================
import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL não configurada');
}

export const sql = neon(process.env.DATABASE_URL);

// Converte valores de data/hora do Postgres (strings) — o driver já devolve
// tudo como string/number; este helper só normaliza linhas de agendamento
// para o formato que o frontend espera.
export function toTimeString(value: unknown): string {
  return String(value ?? '').slice(0, 5);
}
