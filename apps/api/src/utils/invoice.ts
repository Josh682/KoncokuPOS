/**
 * Format invoice number KCK-YYMMDD-XXXX based on WIB timezone (Asia/Jakarta)
 */
export function getWibDateString(date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '26';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}${month}${day}`;
}

/**
 * Builds an idempotent SQL upsert for `invoice_counters` to run INSIDE an atomic D1 batch
 * so failed/aborted transactions roll back sequence increments automatically.
 */
export function buildInvoiceCounterBatchStatement(
  db: D1Database,
  dateStr: string
): D1PreparedStatement {
  const globPattern = `KCK-${dateStr}-[0-9][0-9][0-9][0-9]`;
  return db
    .prepare(
      `INSERT INTO invoice_counters (date_key, last_seq)
       VALUES (
         ?,
         COALESCE(
           (SELECT MAX(CAST(SUBSTR(invoice_number, 12, 4) AS INTEGER))
            FROM transactions
            WHERE invoice_number GLOB ?),
           0
         ) + 1
       )
       ON CONFLICT(date_key) DO UPDATE SET last_seq = last_seq + 1`
    )
    .bind(dateStr, globPattern);
}

/**
 * Inline SQL expression computing `KCK-YYMMDD-XXXX` from `invoice_counters` inside the same batch.
 */
export const INVOICE_NUMBER_FROM_COUNTER_SQL =
  "('KCK-' || ? || '-' || printf('%04d', (SELECT last_seq FROM invoice_counters WHERE date_key = ?)))";

export async function generateUniqueInvoiceNumber(db: D1Database, date = new Date()): Promise<string> {
  const dateStr = getWibDateString(date);
  const prefix = `KCK-${dateStr}-`;
  const globPattern = `KCK-${dateStr}-[0-9][0-9][0-9][0-9]`;

  const counterRow = await db
    .prepare(
      `INSERT INTO invoice_counters (date_key, last_seq)
       VALUES (
         ?,
         COALESCE(
           (SELECT MAX(CAST(SUBSTR(invoice_number, 12, 4) AS INTEGER))
            FROM transactions
            WHERE invoice_number GLOB ?),
           0
         ) + 1
       )
       ON CONFLICT(date_key) DO UPDATE SET last_seq = last_seq + 1
       RETURNING last_seq`
    )
    .bind(dateStr, globPattern)
    .first<{ last_seq: number }>();

  const nextSeq = counterRow?.last_seq ?? 1;
  const candidate = `${prefix}${nextSeq.toString().padStart(4, '0')}`;

  const exists = await db
    .prepare('SELECT 1 FROM transactions WHERE invoice_number = ?')
    .bind(candidate)
    .first();

  if (!exists) {
    return candidate;
  }

  // Fallback suffix if an imported/manual invoice collided
  const rand = crypto.randomUUID().slice(0, 6).toUpperCase();
  return `${prefix}${rand}`;
}
