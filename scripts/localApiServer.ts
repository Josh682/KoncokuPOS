/* eslint-disable @typescript-eslint/no-explicit-any */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
import { app } from '../apps/api/src/index';
import { MockNotificationProvider } from '../apps/api/src/providers/notification';
import type { Env } from '../apps/api/src/types';
import { applyMigrations } from './lib/applyMigrations';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const dbFile = path.resolve(__dirname, '../koncoku-local.db');

export function createLocalDatabase(dbFilePath: string) {
  const sqlite = new DatabaseSync(dbFilePath);
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const migrationsDir = path.resolve(__dirname, '../apps/api/migrations');
  applyMigrations(sqlite, { migrationsDir, seed: true });

  // Ensure order_status and order_completed_at exist on very old local SQLite databases
  try {
    sqlite.exec("ALTER TABLE transactions ADD COLUMN order_status TEXT NOT NULL DEFAULT 'PROCESSING';");
  } catch {
    // column already exists
  }
  try {
    sqlite.exec('ALTER TABLE transactions ADD COLUMN order_completed_at INTEGER;');
  } catch {
    // column already exists
  }

  // Dev-only backfill: if an existing koncoku-local.db was upgraded from 0001 without password_hash,
  // set default dev hashes for seed accounts ('owner' / 'owner123', 'kasir' / '1234').
  try {
    sqlite
      .prepare(
        `UPDATE users
         SET password_hash = 'pbkdf2_sha256$10000$0123456789abcdef0123456789abcdef$c14a49faa856e49477067724577c7e5348fd9cfccf645bddde7248c50aa2d57e'
         WHERE id = '01931000-0000-7000-8000-000000000001' AND password_hash = ''`
      )
      .run();
    sqlite
      .prepare(
        `UPDATE users
         SET password_hash = 'pbkdf2_sha256$10000$fedcba9876543210fedcba9876543210$e5e87f116e44ff738ec7d9c096788c51abd42755327bdd66943c19e96d0f5ef3'
         WHERE id = '01931000-0000-7000-8000-000000000002' AND password_hash = ''`
      )
      .run();
  } catch {
    // ignore
  }

  const d1: any = {
    prepare(query: string) {
      let boundValues: unknown[] = [];
      const prepared = {
        bind(...values: unknown[]) {
          boundValues = values.map((v) => (v === undefined ? null : v));
          return prepared;
        },
        async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
          const stmt = sqlite.prepare(query);
          const row = stmt.get(...boundValues) as Record<string, unknown> | undefined;
          if (!row) return null;
          return (colName ? row[colName] : row) as T;
        },
        async all<T = Record<string, unknown>>(): Promise<any> {
          const stmt = sqlite.prepare(query);
          const results = stmt.all(...boundValues) as T[];
          return {
            results,
            success: true,
            meta: {} as any,
          };
        },
        async run(): Promise<any> {
          const stmt = sqlite.prepare(query);
          const info = stmt.run(...boundValues);
          return {
            success: true,
            meta: {
              changes: info.changes,
              last_row_id: Number(info.lastInsertRowid),
              duration: 0,
              served_by: 'local-sqlite',
            } as any,
          };
        },
        _executeInternal(): { success: boolean; meta: any; results: any[] } {
          const stmt = sqlite.prepare(query);
          const info = stmt.run(...boundValues);
          return {
            success: true,
            meta: {
              changes: info.changes,
              last_row_id: Number(info.lastInsertRowid),
            },
            results: [],
          };
        },
      };
      return prepared as any;
    },
    async batch(statements: any[]): Promise<any[]> {
      sqlite.exec('BEGIN TRANSACTION;');
      try {
        const results: any[] = [];
        for (const s of statements) {
          const r = s._executeInternal();
          results.push(r);
        }
        sqlite.exec('COMMIT;');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
    },
    async exec(query: string): Promise<any> {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
  };

  const inMemoryStorage = new Map<string, ArrayBuffer>();
  const mockBucket: any = {
    async put(key: string, value: ArrayBuffer) {
      inMemoryStorage.set(key, value);
      return { key };
    },
    async get(key: string) {
      const buf = inMemoryStorage.get(key);
      if (!buf) return null;
      return {
        body: buf,
        httpEtag: 'local-dev-etag',
        writeHttpMetadata: () => {},
      };
    },
  };

  const env: Env = {
    DB: d1,
    BUCKET: mockBucket,
    SYSTEM_SECRET: 'koncoku_dev_jwt_secret_key_2026',
    NOTIFICATION_PROVIDER: 'mock',
    NOTIFICATION_PROVIDER_INSTANCE: new MockNotificationProvider(),
  };

  return { d1, sqlite, env };
}

const { env } = createLocalDatabase(dbFile);

const server = http.createServer((req, res) => {
  const protocol = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host || `localhost:${PORT}`;
  const url = new URL(req.url || '/', `${protocol}://${host}`);

  const chunks: Buffer[] = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', async () => {
    const body =
      chunks.length > 0 && req.method !== 'GET' && req.method !== 'HEAD'
        ? Buffer.concat(chunks)
        : undefined;

    const webHeaders = new Headers();
    for (const [key, val] of Object.entries(req.headers)) {
      if (val !== undefined) {
        if (Array.isArray(val)) {
          val.forEach((v) => webHeaders.append(key, String(v)));
        } else {
          webHeaders.set(key, String(val));
        }
      }
    }

    const webReq = new Request(url.toString(), {
      method: req.method,
      headers: webHeaders,
      body,
      // @ts-expect-error Node duplex option
      duplex: 'half',
    });

    const executionCtx: any = {
      waitUntil: (p: Promise<any>) => {
        p.catch((err) => console.warn('Background task notice:', err));
      },
      passThroughOnException: () => {},
    };

    try {
      const webRes = await app.fetch(webReq, env, executionCtx);
      res.statusCode = webRes.status;
      webRes.headers.forEach((val, key) => {
        res.setHeader(key, val);
      });
      const arrayBuf = await webRes.arrayBuffer();
      res.end(Buffer.from(arrayBuf));
    } catch (err) {
      console.error('[API Server Error]:', err);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: String(err) } }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n☕ Koncoku POS Local API Server running at http://127.0.0.1:${PORT}`);
  console.log(`📦 Database: ${dbFile}\n`);
});
