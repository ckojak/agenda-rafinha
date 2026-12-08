// CPF da cliente (espelha o formulário da Agenda Ágil) — lado do servidor.
// A coluna customer_cpf vive em bookings (ver
// db/migrations/2026-12-08-cpf-cliente.sql). Enquanto o SQL não for
// aplicado, a coluna não existe e o CPF informado no formulário não é
// gravado — mas o agendamento continua funcionando normal: cpfAvailable()
// detecta a coluna e os endpoints só usam o novo caminho quando ela existe.
import { sql } from './db.js';

/** true quando a coluna customer_cpf já existe em bookings (SQL aplicado). */
export async function cpfAvailable(): Promise<boolean> {
  const rows = await sql`
    SELECT COUNT(*)::int AS n
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'bookings'
      AND column_name = 'customer_cpf'
  `;
  return Number(rows[0]?.n ?? 0) >= 1;
}
