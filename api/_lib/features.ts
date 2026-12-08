// Detecção de tabelas opcionais (funções novas que dependem de SQL ainda
// não aplicado). Sem a tabela, a API devolve aviso em vez de quebrar — o
// fluxo atual continua igual. Sem cache: a checagem é barata e evita que
// uma migração aplicada demore a "pegar" por causa de cache em memória.
import { sql } from './db.js';

export async function tableExists(table: string): Promise<boolean> {
  const rows = await sql(
    `SELECT COUNT(*)::int AS n
       FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = $1::text`,
    [table],
  );
  return Number(rows[0]?.n ?? 0) >= 1;
}

// Verifica se uma coluna existe numa tabela do schema public.
export async function columnExists(table: string, column: string): Promise<boolean> {
  const rows = await sql(
    `SELECT COUNT(*)::int AS n
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1::text AND column_name = $2::text`,
    [table, column],
  );
  return Number(rows[0]?.n ?? 0) >= 1;
}

/** Mensagem padrão quando a função precisa de um SQL ainda não aplicado. */
export function needsMigrationMessage(sqlFile: string): string {
  return `Aplique o SQL de ${sqlFile} no banco para liberar esta função.`;
}
