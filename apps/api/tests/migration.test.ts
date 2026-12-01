import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { applyMigrations } from '../../../scripts/lib/applyMigrations';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');

describe('D1 SQLite Database Migrations & Constraints Integrity', () => {
  let db: InstanceType<typeof DatabaseSync>;

  const migrationsDir = path.resolve(__dirname, '../migrations');
  const schemaPath = path.resolve(migrationsDir, '0001_init_schema.sql');
  const seedPath = path.resolve(migrationsDir, '../seeds/seed.sql');

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const seedSql = fs.readFileSync(seedPath, 'utf8');

  beforeEach(() => {
    // In-memory SQLite database
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
  });

  it('successfully applies 0001_init_schema.sql, 0002_v2_features.sql, and seed.sql', () => {
    const migrationSqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'));
    expect(migrationSqlFiles.every((file) => /^\d{4}_.*\.sql$/.test(file))).toBe(true);

    expect(() => {
      applyMigrations(db, { migrationsDir, seed: true });
    }).not.toThrow();

    // Verify system_meta catalog_version
    const metaStmt = db.prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'");
    const meta = metaStmt.get() as { meta_value: string };
    expect(meta.meta_value).toBe('1');

    // Verify seeded users (Owner & Cashier) with usernames
    const usersStmt = db.prepare('SELECT id, username, name, role, is_active FROM users ORDER BY role ASC');
    const users = usersStmt.all() as Array<{ id: string; username: string; name: string; role: string; is_active: number }>;
    expect(users).toHaveLength(2);
    expect(users.find((u) => u.role === 'OWNER')?.username).toBe('owner');
    expect(users.find((u) => u.role === 'CASHIER')?.username).toBe('kasir');

    // Verify all 11 core tables exist
    const tablesStmt = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_local_migrations' ORDER BY name"
    );
    const tables = (tablesStmt.all() as Array<{ name: string }>).map((t) => t.name);
    expect(tables).toEqual([
      'attendance_logs',
      'customers',
      'discounts',
      'due_date_logs',
      'expenses',
      'inventory_logs',
      'invoice_counters',
      'owner_password_otp_requests',
      'product_images',
      'products',
      'receivable_payments',
      'system_meta',
      'transaction_items',
      'transactions',
      'users',
      'void_requests',
    ]);

    // Verify seeded products across all 7 categories
    const countStmt = db.prepare('SELECT COUNT(DISTINCT category) as cat_count FROM products');
    const result = countStmt.get() as { cat_count: number };
    expect(result.cat_count).toBe(7);

    // Verify both TRACKED_STOCK and AVAILABILITY_ONLY exist
    const typesStmt = db.prepare('SELECT DISTINCT inventory_type FROM products');
    const types = (typesStmt.all() as Array<{ inventory_type: string }>).map((t) => t.inventory_type);
    expect(types).toContain('TRACKED_STOCK');
    expect(types).toContain('AVAILABILITY_ONLY');
  });

  describe('Database CHECK & FOREIGN KEY Constraints Enforcement', () => {
    beforeEach(() => {
      applyMigrations(db, { migrationsDir, seed: false });
    });

    it('rejects product with invalid category', () => {
      expect(() => {
        db.exec(`
          INSERT INTO products (id, sku, name, category, inventory_type, sell_price, cost_price, stock_qty, unit, is_available, version, updated_at)
          VALUES ('p1', 'SKU-ERR-1', 'Invalid Product', 'INVALID_CATEGORY', 'TRACKED_STOCK', 10000, 5000, 10, 'pcs', 1, 1, 1000);
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects product with invalid inventory_type', () => {
      expect(() => {
        db.exec(`
          INSERT INTO products (id, sku, name, category, inventory_type, sell_price, cost_price, stock_qty, unit, is_available, version, updated_at)
          VALUES ('p2', 'SKU-ERR-2', 'Invalid Type', 'COFFEE', 'UNLIMITED_STOCK', 10000, 5000, 10, 'pcs', 1, 1, 1000);
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects product with negative sell_price', () => {
      expect(() => {
        db.exec(`
          INSERT INTO products (id, sku, name, category, inventory_type, sell_price, cost_price, stock_qty, unit, is_available, version, updated_at)
          VALUES ('p3', 'SKU-ERR-3', 'Negative Price', 'COFFEE', 'AVAILABILITY_ONLY', -5000, 5000, 0, 'pcs', 1, 1, 1000);
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects user with invalid role', () => {
      expect(() => {
        db.exec(`
          INSERT INTO users (id, username, name, role, password_hash, pin_hash, is_active, created_at)
          VALUES ('u1', 'superadmin', 'Super Admin', 'SUPER_ADMIN', 'hash', '', 1, 1000);
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects transaction with invalid payment method', () => {
      db.exec(seedSql);
      expect(() => {
        db.exec(`
          INSERT INTO transactions (
            id, idempotency_key, invoice_number, cashier_id, payment_method,
            total_amount, total_cost_amount, status, created_at
          ) VALUES (
            'tx1', 'idemp-1', 'INV-001', '01931000-0000-7000-8000-000000000002', 'BITCOIN',
            50000, 30000, 'COMPLETED', 1000
          );
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects transaction with invalid status', () => {
      db.exec(seedSql);
      expect(() => {
        db.exec(`
          INSERT INTO transactions (
            id, idempotency_key, invoice_number, cashier_id, payment_method,
            total_amount, total_cost_amount, status, created_at
          ) VALUES (
            'tx2', 'idemp-2', 'INV-002', '01931000-0000-7000-8000-000000000002', 'QRIS',
            50000, 30000, 'CANCELLED_UNOFFICIAL', 1000
          );
        `);
      }).toThrow(/constraint/i);
    });

    it('rejects transaction_item with non-positive qty (0 or negative)', () => {
      db.exec(seedSql);
      // Create valid transaction first
      db.exec(`
        INSERT INTO transactions (
          id, idempotency_key, invoice_number, cashier_id, payment_method,
          total_amount, total_cost_amount, status, created_at
        ) VALUES (
          'tx3', 'idemp-3', 'INV-003', '01931000-0000-7000-8000-000000000002', 'CASH',
          28000, 9000, 'COMPLETED', 1000
        );
      `);

      expect(() => {
        db.exec(`
          INSERT INTO transaction_items (
            id, transaction_id, product_id, sku_snapshot, is_custom_item, product_name_snapshot, category_snapshot,
            qty, base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal
          ) VALUES (
            'ti1', 'tx3', '01931000-0000-7000-8000-000000000011', 'COF-LAT-01', 0, 'Caffe Latte', 'COFFEE',
            0, 28000, 0, 28000, 9000, 0
          );
        `);
      }).toThrow(/constraint/i);
    });

    it('enforces foreign key constraint on cashier_id in transactions', () => {
      expect(() => {
        db.exec(`
          INSERT INTO transactions (
            id, idempotency_key, invoice_number, cashier_id, payment_method,
            total_amount, total_cost_amount, status, created_at
          ) VALUES (
            'tx4', 'idemp-4', 'INV-004', 'non-existent-cashier-id', 'CASH',
            28000, 9000, 'COMPLETED', 1000
          );
        `);
      }).toThrow(/foreign key/i);
    });
  });

  describe('0002_v2_features.sql Upgrade, Data Preservation & New Constraints', () => {
    it('upgrades a legacy 0001 DB preserving existing transaction_items and transactions cleanly', () => {
      // Simulate existing DB created purely with 0001_init_schema.sql
      db.exec(schemaSql);
      db.exec(`
        INSERT INTO system_meta (meta_key, meta_value, updated_at) VALUES ('catalog_version', '3', 1000);
        INSERT INTO users (id, name, role, pin_hash, is_active, created_at)
        VALUES ('01931000-0000-7000-8000-000000000002', 'Kasir Lama', 'CASHIER', 'oldhash', 1, 1000);
        INSERT INTO products (id, sku, name, category, inventory_type, sell_price, cost_price, stock_qty, unit, is_available, version, updated_at)
        VALUES ('prod-1', 'COF-ESP-01', 'Espresso', 'COFFEE', 'AVAILABILITY_ONLY', 18000, 5000, 0, 'cup', 1, 1, 1000);
        INSERT INTO transactions (id, idempotency_key, invoice_number, cashier_id, payment_method, total_amount, total_cost_amount, status, created_at)
        VALUES ('tx-legacy', 'idemp-legacy', 'KCK-261114-0001', '01931000-0000-7000-8000-000000000002', 'CASH', 36000, 10000, 'COMPLETED', 2000);
        INSERT INTO transaction_items (id, transaction_id, product_id, product_name_snapshot, category_snapshot, qty, sell_price_snapshot, cost_price_snapshot, subtotal)
        VALUES ('ti-legacy', 'tx-legacy', 'prod-1', 'Espresso', 'COFFEE', 2, 18000, 5000, 36000);
      `);

      const applied = applyMigrations(db, { migrationsDir, seed: false });
      expect(applied).toEqual([
        '0002_v2_features.sql',
        '0003_expense_void.sql',
        '0004_attendance_logout.sql',
        '0005_receivables_and_due_date.sql',
        '0006_receivable_payment_qris.sql',
        '0007_production_hardening.sql',
        '0008_auth_token_version.sql',
        '0009_product_images.sql',
        '0010_owner_password_otp.sql',
      ]);

      // Running a second time is idempotent no-op
      const appliedAgain = applyMigrations(db, { migrationsDir, seed: false });
      expect(appliedAgain).toEqual([]);

      // Verify legacy user received default username
      const legacyUser = db.prepare('SELECT username FROM users WHERE id = ?').get('01931000-0000-7000-8000-000000000002') as { username: string };
      expect(legacyUser.username).toBe('kasir');

      // Verify legacy transaction preserved and subtotal_before_discount backfilled
      const legacyTx = db.prepare('SELECT order_type, subtotal_before_discount, discount_amount FROM transactions WHERE id = ?').get('tx-legacy') as {
        order_type: string;
        subtotal_before_discount: number;
        discount_amount: number;
      };
      expect(legacyTx.order_type).toBe('DINE_IN');
      expect(legacyTx.subtotal_before_discount).toBe(36000);
      expect(legacyTx.discount_amount).toBe(0);

      // Verify legacy transaction_item preserved with sku_snapshot & base_price_snapshot
      const legacyItem = db.prepare('SELECT product_id, sku_snapshot, is_custom_item, base_price_snapshot, subtotal FROM transaction_items WHERE id = ?').get('ti-legacy') as {
        product_id: string;
        sku_snapshot: string;
        is_custom_item: number;
        base_price_snapshot: number;
        subtotal: number;
      };
      expect(legacyItem.product_id).toBe('prod-1');
      expect(legacyItem.sku_snapshot).toBe('COF-ESP-01');
      expect(legacyItem.is_custom_item).toBe(0);
      expect(legacyItem.base_price_snapshot).toBe(18000);
      expect(legacyItem.subtotal).toBe(36000);
    });

    it('enforces v2 uniqueness, triggers, and check constraints', () => {
      applyMigrations(db, { migrationsDir, seed: true });

      // Case-insensitive username uniqueness
      expect(() => {
        db.exec(`
          INSERT INTO users (id, username, name, role, password_hash, pin_hash, is_active, created_at)
          VALUES ('u-dup', 'KASIR', 'Kasir Duplikat', 'CASHIER', 'h', '', 1, 1000);
        `);
      }).toThrow(/unique|constraint/i);

      // Trigger rejects blank username
      expect(() => {
        db.exec(`
          INSERT INTO users (id, username, name, role, password_hash, pin_hash, is_active, created_at)
          VALUES ('u-blank', '   ', 'Blank Username', 'CASHIER', 'h', '', 1, 1000);
        `);
      }).toThrow(/USERNAME_REQUIRED/);

      // Invalid customer membership_type
      expect(() => {
        db.exec(`
          INSERT INTO customers (id, phone, name, membership_type, visit_count, total_spent, last_visit_at, created_at)
          VALUES ('c1', '6281234567890', 'Budi', 'VIP_GOLD', 1, 0, 1000, 1000);
        `);
      }).toThrow(/constraint/i);

      // Discount constraints: end_at > start_at, PRODUCT requires product_id, PERCENTAGE <= 100
      expect(() => {
        db.exec(`
          INSERT INTO discounts (id, name, scope, product_id, discount_type, discount_value, start_at, end_at, is_active, created_at, updated_at)
          VALUES ('d1', 'Bad Scope', 'PRODUCT', NULL, 'FIXED', 5000, 1000, 2000, 1, 1000, 1000);
        `);
      }).toThrow(/constraint/i);

      expect(() => {
        db.exec(`
          INSERT INTO discounts (id, name, scope, product_id, discount_type, discount_value, start_at, end_at, is_active, created_at, updated_at)
          VALUES ('d2', 'Bad Pct', 'CART', NULL, 'PERCENTAGE', 120, 1000, 2000, 1, 1000, 1000);
        `);
      }).toThrow(/constraint/i);

      // Custom item allowed when product_id IS NULL and sku_snapshot = 'CUSTOM', rejected otherwise
      db.exec(`
        INSERT INTO transactions (id, idempotency_key, invoice_number, cashier_id, payment_method, total_amount, total_cost_amount, status, created_at)
        VALUES ('tx-cust', 'idemp-cust', 'INV-CUST', '01931000-0000-7000-8000-000000000002', 'CASH', 50000, 0, 'COMPLETED', 1000);
        INSERT INTO transaction_items (id, transaction_id, product_id, sku_snapshot, is_custom_item, product_name_snapshot, category_snapshot, qty, base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal)
        VALUES ('ti-cust', 'tx-cust', NULL, 'CUSTOM', 1, 'Kue Tart Spesial', 'CUSTOM', 1, 50000, 0, 50000, 0, 50000);
      `);

      expect(() => {
        db.exec(`
          INSERT INTO transaction_items (id, transaction_id, product_id, sku_snapshot, is_custom_item, product_name_snapshot, category_snapshot, qty, base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal)
          VALUES ('ti-bad', 'tx-cust', NULL, 'UNKNOWN', 0, 'Non Custom Null', 'COFFEE', 1, 10000, 0, 10000, 0, 10000);
        `);
      }).toThrow(/constraint/i);

      // Expenses rejects amount <= 0
      expect(() => {
        db.exec(`
          INSERT INTO expenses (id, idempotency_key, description, category, amount, payment_method, created_by, created_by_name_snapshot, created_at)
          VALUES ('e1', 'exp-1', 'Es Batu', 'OPERATIONAL', 0, 'CASH', '01931000-0000-7000-8000-000000000002', 'Kasir Utama', 1000);
        `);
      }).toThrow(/constraint/i);

      // Receivables: TEMPO transaction + partial payments + overpayment trigger guard
      db.exec(`
        INSERT INTO transactions (id, idempotency_key, invoice_number, cashier_id, payment_method, due_date, total_amount, total_cost_amount, status, created_at)
        VALUES ('tx-tempo', 'idemp-tempo', 'INV-TEMPO-1', '01931000-0000-7000-8000-000000000002', 'TEMPO', '2026-11-30', 2000000, 1200000, 'COMPLETED', 1000);
        INSERT INTO receivable_payments (id, transaction_id, idempotency_key, amount, payment_date, payment_method, notes, created_by, created_by_name_snapshot, created_at)
        VALUES ('rp-1', 'tx-tempo', 'idemp-rp-1', 800000, '2026-11-28', 'TRANSFER', 'Transfer tahap 1', '01931000-0000-7000-8000-000000000002', 'Kasir Utama', 2000);
      `);

      expect(() => {
        db.exec(`
          INSERT INTO receivable_payments (id, transaction_id, idempotency_key, amount, payment_date, payment_method, notes, created_by, created_by_name_snapshot, created_at)
          VALUES ('rp-over', 'tx-tempo', 'idemp-rp-over', 1200001, '2026-11-29', 'CASH', 'Kelebihan', '01931000-0000-7000-8000-000000000002', 'Kasir Utama', 3000);
        `);
      }).toThrow(/PAYMENT_EXCEEDS_REMAINING/);
    });
  });
});
