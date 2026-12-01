import fs from 'node:fs';
import path from 'node:path';

export interface SqliteStatementLike {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): unknown;
}

export interface SqliteSyncLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
}

export interface ApplyMigrationsOptions {
  migrationsDir: string;
  seed?: boolean;
  seedPath?: string;
}

/**
 * Applies numbered SQL migrations (`0001_*.sql`, `0002_*.sql`, ...) idempotently
 * on local SQLite databases (dev server & Vitest integration tests).
 */
export function applyMigrations(
  sqlite: SqliteSyncLike,
  opts: ApplyMigrationsOptions
): string[] {
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);'
  );

  const appliedRows = sqlite
    .prepare('SELECT name FROM _local_migrations')
    .all() as Array<{ name: string }>;
  const appliedSet = new Set(appliedRows.map((r) => r.name));

  const hasSystemMeta = Boolean(
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='system_meta'")
      .get()
  );

  const isFreshDb = appliedSet.size === 0 && !hasSystemMeta;

  // Legacy local DB created before _local_migrations tracking already has 0001 applied
  if (appliedSet.size === 0 && hasSystemMeta) {
    sqlite
      .prepare('INSERT INTO _local_migrations (name, applied_at) VALUES (?, ?)')
      .run('0001_init_schema.sql', Date.now());
    appliedSet.add('0001_init_schema.sql');
  }

  const migrationFiles = fs
    .readdirSync(opts.migrationsDir)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort();

  const fkState = sqlite.prepare('PRAGMA foreign_keys').get() as
    | { foreign_keys?: number }
    | undefined;
  const wasFkEnabled = Boolean(fkState?.foreign_keys);

  const newlyApplied: string[] = [];

  for (const file of migrationFiles) {
    if (appliedSet.has(file)) {
      continue;
    }
    const sql = fs.readFileSync(path.join(opts.migrationsDir, file), 'utf8');
    if (wasFkEnabled) {
      sqlite.exec('PRAGMA foreign_keys = OFF;');
    }
    sqlite.exec('BEGIN TRANSACTION;');
    try {
      sqlite.exec(sql);
      sqlite
        .prepare('INSERT INTO _local_migrations (name, applied_at) VALUES (?, ?)')
        .run(file, Date.now());
      sqlite.exec('COMMIT;');
      const fkViolations = sqlite.prepare('PRAGMA foreign_key_check').all();
      if (fkViolations.length > 0) {
        throw new Error(`FOREIGN KEY constraint failed after migration ${file}`);
      }
      newlyApplied.push(file);
    } catch (err) {
      try {
        sqlite.exec('ROLLBACK;');
      } catch {
        // ignore if already rolled back
      }
      throw err;
    } finally {
      if (wasFkEnabled) {
        sqlite.exec('PRAGMA foreign_keys = ON;');
      }
    }
  }

  if (opts.seed && isFreshDb) {
    const candidateSeedPaths = [
      opts.seedPath,
      path.resolve(opts.migrationsDir, '../seeds/seed.sql'),
      path.join(opts.migrationsDir, 'seed.sql'),
    ].filter((value): value is string => Boolean(value));

    const resolvedSeedPath = candidateSeedPaths.find((candidate) => fs.existsSync(candidate));
    if (resolvedSeedPath) {
      sqlite.exec(fs.readFileSync(resolvedSeedPath, 'utf8'));
    }
  }

  return newlyApplied;
}
