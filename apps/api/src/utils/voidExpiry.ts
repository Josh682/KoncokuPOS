/**
 * Lazily expires any PENDING void_requests whose expires_at < now
 * and reverts affected transactions from VOID_PENDING back to COMPLETED.
 */
export async function expireStaleVoidRequests(
  db: D1Database,
  now = Date.now()
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE void_requests
         SET status = 'EXPIRED', resolved_at = ?
         WHERE status = 'PENDING' AND expires_at < ?`
      )
      .bind(now, now),
    db
      .prepare(
        `UPDATE transactions
         SET status = 'COMPLETED'
         WHERE status = 'VOID_PENDING'
           AND NOT EXISTS (
             SELECT 1 FROM void_requests
             WHERE transaction_id = transactions.id
               AND status = 'PENDING'
               AND expires_at >= ?
           )`
      )
      .bind(now),
  ]);
}
