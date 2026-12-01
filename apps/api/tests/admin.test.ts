/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { createAuthToken } from '../src/middleware/auth';
import { generateUUIDv7 } from '@koncoku/shared';
import type { Env } from '../src/types';

describe('Stage 5 Backend Owner Back-Office, Stock Opname, R2 Upload & Audit Reports', () => {
  let testDb: TestD1Database;
  let env: Env;
  let executionCtx: ExecutionContext;
  let ownerToken: string;
  let cashierToken: string;

  const mockBucketObjects = new Map<string, ArrayBuffer>();
  const mockBucket: any = {
    async put(key: string, value: ArrayBuffer) {
      mockBucketObjects.set(key, value);
      return { key };
    },
    async get(key: string) {
      const buf = mockBucketObjects.get(key);
      if (!buf) return null;
      return {
        body: buf,
        httpEtag: 'test-etag',
        writeHttpMetadata: () => {},
      };
    },
  };

  beforeEach(async () => {
    testDb = createTestDb();
    mockBucketObjects.clear();
    env = {
      DB: testDb.d1,
      BUCKET: mockBucket,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      R2_PUBLIC_BASE_URL: 'https://assets.koncoku.com',
      // Note: Do NOT allow anonymous checkout to strictly test role authorization
      ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST: 'false',
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };

    ownerToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000001',
        name: 'Owner Koncoku',
        role: 'OWNER',
      },
      env.SYSTEM_SECRET
    );

    cashierToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000002',
        name: 'Kasir Utama',
        role: 'CASHIER',
      },
      env.SYSTEM_SECRET
    );
  });

  const request = async (
    path: string,
    options: RequestInit = {}
  ): Promise<Response> => {
    const url = `http://localhost${path}`;
    const req = new Request(url, options);
    return app.fetch(req, env, executionCtx);
  };

  describe('1. Role Authorization (OWNER vs CASHIER) on /api/admin/*', () => {
    it('rejects unauthenticated requests to /api/admin/products with 401 UNAUTHORIZED', async () => {
      const res = await request('/api/admin/products');
      expect(res.status).toBe(401);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects CASHIER requests to /api/admin/products with 403 FORBIDDEN', async () => {
      const res = await request('/api/admin/products', {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(res.status).toBe(403);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('FORBIDDEN');
    });

    it('rejects CASHIER requests to /api/admin/inventory/adjust with 403 FORBIDDEN', async () => {
      const res = await request('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cashierToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: '01931000-0000-7000-8000-000000000050',
          change_type: 'RESTOCK',
          amount: 5,
        }),
      });
      expect(res.status).toBe(403);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('FORBIDDEN');
    });

    it('rejects CASHIER requests to /api/admin/reports/summary with 403 FORBIDDEN', async () => {
      const res = await request('/api/admin/reports/summary', {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(res.status).toBe(403);
    });

    it('allows OWNER to access /api/admin/products with full cost_price', async () => {
      const res = await request('/api/admin/products', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(Array.isArray(data.products)).toBe(true);
      expect(data.products.length).toBeGreaterThan(0);
      expect(data.products[0].cost_price).toBeDefined();
    });
  });

  describe('2. Catalog Version Invariant & Sync Mechanism', () => {
    it('increments catalog_version on product creation, toggle is_available, and restock', async () => {
      // 1. Initial catalog_version is 1
      const initialMeta = testDb.sqlite
        .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
        .get() as { meta_value: string };
      const v0 = parseInt(initialMeta.meta_value, 10);

      // Verify sync with v0 returns 304 Not Modified
      const syncRes1 = await request(`/api/catalog/sync?version=${v0}`, {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(syncRes1.status).toBe(304);

      // 2. Create a new product (POST /api/admin/products)
      const newSku = `COF-TEST-${Date.now().toString().slice(-4)}`;
      const createRes = await request('/api/admin/products', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sku: newSku,
          name: 'Kopi Susu Caramel Test',
          category: 'COFFEE',
          inventory_type: 'AVAILABILITY_ONLY',
          sell_price: 24000,
          cost_price: 8000,
          unit: 'cup',
          stock_qty: 0,
          is_available: 1,
        }),
      });

      expect(createRes.status).toBe(201);
      const createdData = (await createRes.json()) as any;
      const createdId = createdData.product.id;

      // Check system_meta incremented
      const v1 = parseInt(
        (testDb.sqlite
          .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
          .get() as any).meta_value,
        10
      );
      expect(v1).toBe(v0 + 1);

      // Cashier sync with v0 now returns 200 OK with new version
      const syncRes2 = await request(`/api/catalog/sync?version=${v0}`, {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(syncRes2.status).toBe(200);
      const syncData2 = (await syncRes2.json()) as any;
      expect(syncData2.version).toBe(v1);
      expect(syncData2.products.some((p: any) => p.id === createdId)).toBe(true);

      // 3. Toggle availability (PATCH /api/admin/products/:id)
      const patchRes = await request(`/api/admin/products/${createdId}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          is_available: 0,
        }),
      });
      expect(patchRes.status).toBe(200);
      const patchedData = (await patchRes.json()) as any;
      expect(patchedData.product.is_available).toBe(0);

      const v2 = parseInt(
        (testDb.sqlite
          .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
          .get() as any).meta_value,
        10
      );
      expect(v2).toBe(v1 + 1);

      // Cashier sync with v1 returns 200 OK
      const syncRes3 = await request(`/api/catalog/sync?version=${v1}`, {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(syncRes3.status).toBe(200);
      const syncData3 = (await syncRes3.json()) as any;
      expect(syncData3.version).toBe(v2);

      // 4. RESTOCK on tracked stock product (POST /api/admin/inventory/adjust)
      const acehBeansId = '01931000-0000-7000-8000-000000000050';
      const adjustRes = await request('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: acehBeansId,
          change_type: 'RESTOCK',
          amount: 5,
          notes: 'Restock mingguan dari roastery',
        }),
      });
      expect(adjustRes.status).toBe(200);

      const v3 = parseInt(
        (testDb.sqlite
          .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
          .get() as any).meta_value,
        10
      );
      expect(v3).toBe(v2 + 1);

      // Cashier sync with v3 returns 304 Not Modified
      const syncRes4 = await request(`/api/catalog/sync?version=${v3}`, {
        headers: { Authorization: `Bearer ${cashierToken}` },
      });
      expect(syncRes4.status).toBe(304);
    });
  });

  describe('3. Ledger RESTOCK & OPNAME_ADJUST Accuracy', () => {
    const beansId = '01931000-0000-7000-8000-000000000050'; // initial stock = 15

    it('records RESTOCK append-only log with positive qty_delta and accurate stock_after', async () => {
      const initialStock = (
        testDb.sqlite.prepare('SELECT stock_qty FROM products WHERE id = ?').get(beansId) as any
      ).stock_qty;

      const res = await request('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: beansId,
          change_type: 'RESTOCK',
          amount: 10,
          notes: 'Kiriman 10 pack beans baru',
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.success).toBe(true);
      expect(data.qty_delta).toBe(10);
      expect(data.stock_after).toBe(initialStock + 10);

      // Verify product table updated
      const updatedProduct = testDb.sqlite
        .prepare('SELECT stock_qty FROM products WHERE id = ?')
        .get(beansId) as any;
      expect(updatedProduct.stock_qty).toBe(initialStock + 10);

      // Verify inventory_logs table has append-only entry
      const log = testDb.sqlite
        .prepare(
          'SELECT * FROM inventory_logs WHERE product_id = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(beansId) as any;
      expect(log.change_type).toBe('RESTOCK');
      expect(log.qty_delta).toBe(10);
      expect(log.stock_after).toBe(initialStock + 10);
      expect(log.notes).toBe('Kiriman 10 pack beans baru');
      expect(log.created_by).toBe('01931000-0000-7000-8000-000000000001');
    });

    it('records OPNAME_ADJUST append-only log with calculated delta and sets exact physical stock', async () => {
      const currentStock = (
        testDb.sqlite.prepare('SELECT stock_qty FROM products WHERE id = ?').get(beansId) as any
      ).stock_qty;

      // Say physical count reveals stock is actually 8
      const actualCount = 8;
      const expectedDelta = actualCount - currentStock;

      const res = await request('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: beansId,
          change_type: 'OPNAME_ADJUST',
          amount: actualCount,
          notes: 'Stock opname audit fisik akhir shift',
        }),
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.stock_after).toBe(actualCount);
      expect(data.qty_delta).toBe(expectedDelta);

      // Verify product table updated
      const updatedProduct = testDb.sqlite
        .prepare('SELECT stock_qty FROM products WHERE id = ?')
        .get(beansId) as any;
      expect(updatedProduct.stock_qty).toBe(actualCount);

      // Verify inventory_logs row
      const log = testDb.sqlite
        .prepare(
          'SELECT * FROM inventory_logs WHERE product_id = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(beansId) as any;
      expect(log.change_type).toBe('OPNAME_ADJUST');
      expect(log.qty_delta).toBe(expectedDelta);
      expect(log.stock_after).toBe(actualCount);
    });

    it('rejects inventory adjust on AVAILABILITY_ONLY products with 400', async () => {
      const espressoId = '01931000-0000-7000-8000-000000000010'; // AVAILABILITY_ONLY
      const res = await request('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: espressoId,
          change_type: 'RESTOCK',
          amount: 5,
        }),
      });

      expect(res.status).toBe(400);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('CANNOT_ADJUST_AVAILABILITY_ONLY');
    });
  });

  describe('4. Cloudflare R2 Upload (POST /api/admin/upload-image)', () => {
    it('accepts valid image/webp under 40KB and saves to R2 bucket', async () => {
      const fakeWebpBytes = new Uint8Array(2048); // 2KB WebP buffer with RIFF....WEBP header
      fakeWebpBytes.set([0x52, 0x49, 0x46, 0x46], 0);
      fakeWebpBytes.set([0x57, 0x45, 0x42, 0x50], 8);
      const blob = new Blob([fakeWebpBytes], { type: 'image/webp' });
      const formData = new FormData();
      formData.append('image', blob, 'test.webp');

      const res = await request('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
        },
        body: formData,
      });

      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.url).toBeDefined();
      expect(data.key).toMatch(/^products\/.+\.webp$/);
      expect(mockBucketObjects.has(data.key)).toBe(true);
    });

    it('rejects spoofed non-RIFF payload even when MIME is image/webp', async () => {
      const spoofedBytes = new Uint8Array(512);
      spoofedBytes.set([0x89, 0x50, 0x4e, 0x47], 0); // PNG signature disguised as image/webp
      const blob = new Blob([spoofedBytes], { type: 'image/webp' });
      const formData = new FormData();
      formData.append('image', blob, 'spoof.webp');

      const res = await request('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
        },
        body: formData,
      });

      expect(res.status).toBe(400);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('INVALID_IMAGE_FORMAT');
    });

    it('rejects image exceeding 40KB (40960 bytes) with 400 IMAGE_TOO_LARGE', async () => {
      const oversizedBytes = new Uint8Array(45000); // 45KB > 40KB
      const blob = new Blob([oversizedBytes], { type: 'image/webp' });
      const formData = new FormData();
      formData.append('image', blob, 'oversized.webp');

      const res = await request('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
        },
        body: formData,
      });

      expect(res.status).toBe(400);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('IMAGE_TOO_LARGE');
    });

    it('rejects non-webp images with 400 INVALID_IMAGE_FORMAT', async () => {
      const pngBytes = new Uint8Array(2000);
      const blob = new Blob([pngBytes], { type: 'image/png' });
      const formData = new FormData();
      formData.append('image', blob, 'test.png');

      const res = await request('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
        },
        body: formData,
      });

      expect(res.status).toBe(400);
      const data = (await res.json()) as any;
      expect(data.error.code).toBe('INVALID_IMAGE_FORMAT');
    });
  });

  describe('5. Audit Reports & Profit Calculation (GET /api/admin/reports/summary)', () => {
    it('strictly calculates COMPLETED transactions and excludes VOIDED transactions from omzet and HPP', async () => {
      const now = Date.now();

      // Insert 1 COMPLETED transaction: total_amount = 50000, total_cost_amount = 20000, CASH
      const tx1Id = generateUUIDv7();
      testDb.sqlite
        .prepare(
          `INSERT INTO transactions (
             id, idempotency_key, invoice_number, cashier_id, payment_method,
             total_amount, total_cost_amount, cash_received, change_amount, status, created_at
           ) VALUES (?, ?, 'KCK-261109-0001', '01931000-0000-7000-8000-000000000002', 'CASH',
                     50000, 20000, 50000, 0, 'COMPLETED', ?)`
        )
        .run(tx1Id, generateUUIDv7(), now - 10000);

      // Insert 1 COMPLETED transaction: total_amount = 80000, total_cost_amount = 35000, QRIS
      const tx2Id = generateUUIDv7();
      testDb.sqlite
        .prepare(
          `INSERT INTO transactions (
             id, idempotency_key, invoice_number, cashier_id, payment_method,
             total_amount, total_cost_amount, cash_received, change_amount, status, created_at
           ) VALUES (?, ?, 'KCK-261109-0002', '01931000-0000-7000-8000-000000000002', 'QRIS',
                     80000, 35000, 80000, 0, 'COMPLETED', ?)`
        )
        .run(tx2Id, generateUUIDv7(), now - 5000);

      // Insert 1 VOIDED transaction: total_amount = 120000, total_cost_amount = 60000, TRANSFER
      const txVoidId = generateUUIDv7();
      testDb.sqlite
        .prepare(
          `INSERT INTO transactions (
             id, idempotency_key, invoice_number, cashier_id, payment_method,
             total_amount, total_cost_amount, cash_received, change_amount, status, voided_at, created_at
           ) VALUES (?, ?, 'KCK-261109-0003', '01931000-0000-7000-8000-000000000002', 'TRANSFER',
                     120000, 60000, 120000, 0, 'VOIDED', ?, ?)`
        )
        .run(txVoidId, generateUUIDv7(), now - 1000, now - 2000);

      const res = await request('/api/admin/reports/summary', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.status).toBe(200);
      const summary = (await res.json()) as any;

      // Expected Omzet = 50,000 + 80,000 = 130,000 (Voided 120,000 excluded!)
      expect(summary.total_transactions).toBe(2);
      expect(summary.total_omzet).toBe(130000);

      // Expected HPP = 20,000 + 35,000 = 55,000
      expect(summary.total_cost).toBe(55000);

      // Expected Gross Profit = 130,000 - 55,000 = 75,000
      expect(summary.gross_profit).toBe(75000);

      // Payment breakdown
      expect(summary.payment_breakdown.CASH.count).toBe(1);
      expect(summary.payment_breakdown.CASH.total).toBe(50000);
      expect(summary.payment_breakdown.QRIS.count).toBe(1);
      expect(summary.payment_breakdown.QRIS.total).toBe(80000);
      expect(summary.payment_breakdown.TRANSFER.count).toBe(0); // The TRANSFER tx was voided!

      // Voided transactions
      expect(summary.total_void_transactions).toBe(1);
      expect(summary.total_void_amount).toBe(120000);
    });
  });
});
