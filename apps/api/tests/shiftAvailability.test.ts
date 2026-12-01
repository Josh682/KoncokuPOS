/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { createAuthToken } from '../src/middleware/auth';
import type { Env } from '../src/types';

describe('Cashier Shift Availability & Stock Control (/api/catalog/products/:id/availability)', () => {
  let testDb: TestD1Database;
  let env: Env;
  let executionCtx: ExecutionContext;
  let cashierToken: string;
  let ownerToken: string;

  beforeEach(async () => {
    testDb = createTestDb();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST: 'false',
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };

    cashierToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000002',
        name: 'Kasir Opening',
        role: 'CASHIER',
      },
      env.SYSTEM_SECRET
    );

    ownerToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000001',
        name: 'Owner Koncoku',
        role: 'OWNER',
      },
      env.SYSTEM_SECRET
    );
  });

  const request = async (path: string, options: RequestInit = {}): Promise<Response> => {
    const req = new Request(`http://localhost${path}`, options);
    return app.fetch(req, env, executionCtx);
  };

  it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const res = await request(
      '/api/catalog/products/01931000-0000-7000-8000-000000000011/availability',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_available: 0 }),
      }
    );

    expect(res.status).toBe(401);
  });

  it('allows CASHIER to toggle AVAILABILITY_ONLY menu Kosong/Tersedia, bumps catalog_version, and omits cost_price', async () => {
    const productId = '01931000-0000-7000-8000-000000000011'; // Caffe Latte (AVAILABILITY_ONLY)

    const initialMeta = testDb.sqlite
      .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
      .get() as { meta_value: string };
    const startVersion = parseInt(initialMeta.meta_value, 10);

    // 1. Cashier marks Caffe Latte as Kosong (0)
    const disableRes = await request(`/api/catalog/products/${productId}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ is_available: 0 }),
    });

    expect(disableRes.status).toBe(200);
    const disableData = (await disableRes.json()) as any;
    expect(disableData.product.is_available).toBe(0);
    expect(disableData.product.cost_price).toBeUndefined(); // Zero-Trust HPP protection

    // Verify catalog_version bumped so sync returns 200 instead of 304
    const syncRes = await request(`/api/catalog/sync?version=${startVersion}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as any;
    expect(syncBody.version).toBe(startVersion + 1);

    // Verify checkout rejects unavailable menu
    const checkoutRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: '01931000-0000-7000-8000-000000000777',
        payment_method: 'QRIS',
        payment_reference: '1234',
        customer: { name: 'Pelanggan Pagi' },
        items: [{ product_id: productId, qty: 1 }],
      }),
    });
    expect(checkoutRes.status).toBe(409);

    // 2. Cashier marks Caffe Latte back to Tersedia (1)
    const enableRes = await request(`/api/catalog/products/${productId}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ is_available: 1 }),
    });
    expect(enableRes.status).toBe(200);
    const enableData = (await enableRes.json()) as any;
    expect(enableData.product.is_available).toBe(1);
  });

  it('allows CASHIER to set shift stock on TRACKED_STOCK items with append-only inventory_logs entry', async () => {
    const snackId = '01931000-0000-7000-8000-000000000040'; // Butter Croissant (TRACKED_STOCK)

    // Set opening shift stock to 15 pcs
    const res = await request(`/api/catalog/products/${snackId}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ is_available: 1, stock_qty: 15 }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.product.stock_qty).toBe(15);
    expect(body.product.is_available).toBe(1);
    expect(body.product.cost_price).toBeUndefined();

    // Check append-only ledger log recorded with cashier ID
    const log = testDb.sqlite
      .prepare(
        `SELECT change_type, stock_after, notes, created_by
         FROM inventory_logs
         WHERE product_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(snackId) as any;

    expect(log).toBeDefined();
    expect(log.change_type).toBe('OPNAME_ADJUST');
    expect(log.stock_after).toBe(15);
    expect(log.created_by).toBe('01931000-0000-7000-8000-000000000002');
    expect(log.notes).toContain('Kasir Opening');

    // Also allow OWNER to use the same shift endpoint
    const ownerRes = await request(`/api/catalog/products/${snackId}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ is_available: 0, stock_qty: 0 }),
    });
    expect(ownerRes.status).toBe(200);

    // Trying to re-enable with stock_qty still 0 without providing stock_qty > 0 returns 400
    const reactivateWithoutStockRes = await request(
      `/api/catalog/products/${snackId}/availability`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierToken}`,
        },
        body: JSON.stringify({ is_available: 1 }),
      }
    );
    expect(reactivateWithoutStockRes.status).toBe(400);
  });

  it('keeps /api/admin/* strictly OWNER-only even after adding cashier availability endpoint', async () => {
    const res = await request('/api/admin/products', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(res.status).toBe(403);
  });
});
