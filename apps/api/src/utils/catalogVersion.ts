import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';

/**
 * Builds the atomic SQLite/D1 statement incrementing `system_meta.catalog_version`.
 * Supports an optional trailing WHERE clause + bindings (e.g. conditional EXISTS guards on void).
 */
export function bumpCatalogVersionStatement(
  db: D1Database,
  nowMs: number,
  extraWhere?: { sql: string; binds: unknown[] }
): D1PreparedStatement {
  const clause = extraWhere ? ` AND ${extraWhere.sql}` : '';
  const binds = extraWhere ? [nowMs, ...extraWhere.binds] : [nowMs];
  return db
    .prepare(
      `UPDATE system_meta
       SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
           updated_at = ?
       WHERE meta_key = 'catalog_version'${clause}`
    )
    .bind(...binds);
}
