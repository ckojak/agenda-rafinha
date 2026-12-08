// CSV de clientes no formato do Agenda Ágil (exportação do Agenda Ágil e
// importação/exportação do site). Cabeçalho exato:
// ID,Nome,Telefone,E-mail,"Total de Agendamentos","Data de aniversário",Status,"Registrado em"
//
// Peculiaridades do formato:
// - Telefone vem com apóstrofo inicial ('+5521979934676) — artefato do Excel
//   para forçar texto — e com código do país +55.
// - "Registrado em" vem como "7 Dec, 2026" (mês em inglês, campo com
//   vírgula entre aspas).
// - "Data de aniversário" vem como DD/MM/YYYY e pode estar vazia.

export interface ClientCsvRow {
  name: string;
  /** Só dígitos, DDD + número (10 ou 11 dígitos). */
  phone: string;
  email: string;
  /** YYYY-MM-DD ou null. */
  birthday: string | null;
  status: string;
  total_bookings: number;
  /** YYYY-MM-DD ou null (data original de cadastro no sistema de origem). */
  registered_at: string | null;
}

export interface ClientCsvInvalid {
  /** Número da linha no arquivo (1 = cabeçalho). */
  line: number;
  reason: string;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Parser CSV mínimo (RFC 4180): campos entre aspas, vírgula dentro de
 *  aspas, "" escapado, CRLF ou LF, BOM no início. Devolve linhas; linhas
 *  totalmente vazias são descartadas. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted && field === '') {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      continue;
    }
    if (ch === '\r') continue;
    if (ch === '\n') {
      row.push(field);
      field = '';
      fieldStarted = false;
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      continue;
    }
    field += ch;
    fieldStarted = true;
  }
  if (field !== '' || fieldStarted || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

/** Normaliza telefone: tira apóstrofo inicial (artefato do Excel), tira
 *  tudo que não é dígito, tira o +55 e o 0 inicial. Devolve só dígitos
 *  (DDD + número) ou null quando não tem 10 ou 11 dígitos. */
export function normalizePhone(raw: string): string | null {
  let digits = String(raw || '').replace(/^'+/, '').replace(/\D/g, '');
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length > 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length < 10 || digits.length > 11) return null;
  return digits;
}

/** "06/02/1978" -> "1978-02-06". Devolve null quando vazio ou inválido. */
export function parseBirthday(raw: string): string | null {
  const m = String(raw || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const day = Number(d);
  const month = Number(mo);
  const year = Number(y);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "7 Dec, 2026" (mês em inglês) -> "2026-12-07". Devolve null quando
 *  vazio ou inválido. */
export function parseRegisteredAt(raw: string): string | null {
  const m = String(raw || '').trim().match(/^(\d{1,2})\s+([A-Za-z]{3}),?\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS_EN.findIndex((abbr) => abbr.toLowerCase() === m[2].toLowerCase()) + 1;
  if (month === 0) return null;
  const day = Number(m[1]);
  const year = Number(m[3]);
  if (day < 1 || day > 31 || year < 1900 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "1978-02-06" -> "06/02/1978" (formato do CSV). Aceita timestamp ISO. */
export function formatBirthday(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return '';
  return `${d}/${m}/${y}`;
}

/** "2026-12-07" -> "7 Dec, 2026" (formato do CSV, mês em inglês). Aceita timestamp ISO. */
export function formatRegisteredAt(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  const month = Number(m);
  if (!y || !month || !d || month < 1 || month > 12) return '';
  return `${Number(d)} ${MONTHS_EN[month - 1]}, ${y}`;
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Lê o CSV do Agenda Ágil e separa linhas válidas de inválidas (sem nome
 *  ou sem telefone válido). Não deduplica: isso é feito na prévia, contra
 *  os telefones já cadastrados. */
export function parseClientsCsv(text: string): {
  rows: ClientCsvRow[];
  invalid: ClientCsvInvalid[];
  totalLines: number;
} {
  const lines = parseCsv(text);
  const rows: ClientCsvRow[] = [];
  const invalid: ClientCsvInvalid[] = [];
  // A primeira linha é o cabeçalho (ID,Nome,Telefone,...); sem ele, a
  // primeira linha de dados seria tratada como cliente e cairia em inválida
  // por não ter telefone válido.
  const start = lines.length > 0 && lines[0][1]?.trim() === 'Nome' ? 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const lineNo = i + 1;
    const cols = lines[i];
    const name = (cols[1] ?? '').trim();
    const phone = normalizePhone(cols[2] ?? '');
    if (name.length < 2) {
      invalid.push({ line: lineNo, reason: 'sem nome' });
      continue;
    }
    if (!phone) {
      invalid.push({ line: lineNo, reason: 'telefone inválido' });
      continue;
    }
    const total = Number.parseInt((cols[4] ?? '').trim(), 10);
    rows.push({
      name,
      phone,
      email: (cols[3] ?? '').trim(),
      birthday: parseBirthday(cols[5] ?? ''),
      status: (cols[6] ?? '').trim() || 'Ativo',
      total_bookings: Number.isFinite(total) && total > 0 ? total : 0,
      registered_at: parseRegisteredAt(cols[7] ?? ''),
    });
  }
  return { rows, invalid, totalLines: lines.length - start };
}

/** Gera o CSV no mesmo formato do Agenda Ágil (mesmas 8 colunas, mesmo
 *  cabeçalho, byte a byte), para a profissional levar a base para onde quiser. */
export function clientsToCsv(rows: (ClientCsvRow & { id?: string })[]): string {
  const out: string[] = ['ID,Nome,Telefone,E-mail,"Total de Agendamentos","Data de aniversário",Status,"Registrado em"'];
  for (const r of rows) {
    out.push(
      [
        r.id ?? '',
        r.name,
        `'+55${r.phone}`,
        r.email,
        String(r.total_bookings),
        formatBirthday(r.birthday),
        r.status,
        formatRegisteredAt(r.registered_at),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${out.join('\r\n')}\r\n`;
}
