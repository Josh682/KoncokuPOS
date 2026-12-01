/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { createAuthToken } from '../src/middleware/auth';
import { MockNotificationProvider } from '../src/providers/notification';
import { generateUUIDv7 } from '@koncoku/shared';
import type { Env } from '../src/types';

describe('Stage 8 (M8.1) — Discounts, Catalog Sync v2, Custom Menu, Order/Membership Type & QRIS 4-Digit', () => {
  let testDb: TestD1Database;
  let mockNotification: MockNotificationProvider;
  let env: Env;
  let executionCtx: ExecutionContext;
  let ownerToken: string;
  let cashierToken: string;

  const espressoId = '01931000-0000-7000-8000-000000000010'; // sell: 18000, cost: 5000, AVAILABILITY_ONLY
  const latteId = '01931000-0000-7000-8000-000000000011'; // sell: 28000, cost: 9000, AVAILABILITY_ONLY
  const beansId = '01931000-0000-7000-8000-000000000050'; // sell: 95000, cost: 55000, TRACKED_STOCK (15)

  beforeEach(async () => {
    testDb = createTestDb();
    mockNotification = new MockNotificationProvider();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      NOTIFICATION_PROVIDER: 'mock',
      NOTIFICATION_PROVIDER_INSTANCE: mockNotification,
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
        username: 'owner',
        name: 'Owner Koncoku',
        role: 'OWNER',
      },
      env.SYSTEM_SECRET
    );
    cashierToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000002',
        username: 'kasir',
        name: 'Kasir Utama',
        role: 'CASHIER',
      },
      env.SYSTEM_SECRET
    );
  });

  const request = (path: string, options: RequestInit = {}) =>
    app.fetch(new Request(`http://localhost${path}`, options), env, executionCtx);

  it('enforces OWNER RBAC on /api/admin/discounts and bumps catalog_version on CRUD + syncs via /api/catalog/sync', async () => {
    const cashierRes = await request('/api/admin/discounts', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(cashierRes.status).toBe(403);

    const now = Date.now();
    const createRes = await request('/api/admin/discounts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Promo Latte 20%',
        scope: 'PRODUCT',
        product_id: latteId,
        discount_type: 'PERCENTAGE',
        discount_value: 20,
        start_at: now - 3600_000,
        end_at: now + 3600_000,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    expect(created.discount.name).toBe('Promo Latte 20%');

    // Verify GET /api/catalog/sync includes active discount & membership_type
    const syncRes = await request('/api/catalog/sync?version=0', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as any;
    expect(syncBody.version).toBe(2);
    expect(syncBody.discounts).toHaveLength(1);
    expect(syncBody.discounts[0].id).toBe(created.discount.id);

    // Patch discount value
    const patchRes = await request(`/api/admin/discounts/${created.discount.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ discount_value: 25 }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as any;
    expect(patched.discount.discount_value).toBe(25);

    // Hard delete because never used in transactions yet
    const delRes = await request(`/api/admin/discounts/${created.discount.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as any;
    expect(delBody.mode).toBe('HARD_DELETED');
  });

  it('stacks PRODUCT discount FIRST then CART discount SECOND, persists order_type/membership_type, and soft-deactivates used discounts', async () => {
    const now = Date.now();

    // 1. Create PRODUCT discount: Rp 3.000 off Latte (28.000 -> 25.000)
    const prodDiscRes = await request('/api/admin/discounts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Potongan Latte 3rb',
        scope: 'PRODUCT',
        product_id: latteId,
        discount_type: 'FIXED',
        discount_value: 3000,
        start_at: now - 3600_000,
        end_at: now + 3600_000,
      }),
    });
    expect(prodDiscRes.status).toBe(201);

    // 2. Create CART discount: 10% off entire cart after menu discount
    const cartDiscRes = await request('/api/admin/discounts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Promo Opening 10%',
        scope: 'CART',
        discount_type: 'PERCENTAGE',
        discount_value: 10,
        start_at: now - 3600_000,
        end_at: now + 3600_000,
      }),
    });
    expect(cartDiscRes.status).toBe(201);
    const cartDisc = ((await cartDiscRes.json()) as any).discount;

    // 3. Checkout: 2x Latte (gross 56000, -6000 item disc = 50000) + 1x Espresso (18000) = 74000 gross / 68000 net-items
    // Stacked CART discount 10% of 68000 = 6800 -> Total Discount = 12800 -> Total = 61200
    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        order_type: 'TAKEAWAY',
        payment_method: 'QRIS',
        payment_reference: '7890',
        customer: {
          name: 'Kedai Sebelah',
          phone: '081299887766',
          membership_type: 'KOMPENI',
        },
        items: [
          { product_id: latteId, qty: 2 },
          { product_id: espressoId, qty: 1 },
        ],
      }),
    });
    expect(txRes.status).toBe(200);
    const receipt = (await txRes.json()) as any;
    expect(receipt.order_type).toBe('TAKEAWAY');
    expect(receipt.customer_membership_snapshot).toBe('KOMPENI');
    expect(receipt.subtotal_before_discount).toBe(74000);
    expect(receipt.discount_amount).toBe(12800);
    expect(receipt.discount_id).toBe(cartDisc.id);
    expect(receipt.total_amount).toBe(61200);
    expect(receipt.items[0].base_price_snapshot).toBe(28000);
    expect(receipt.items[0].discount_amount_snapshot).toBe(6000); // 2 * 3000
    expect(receipt.items[0].sell_price_snapshot).toBe(25000);

    // Check customer saved as KOMPENI
    const customerRow = testDb.sqlite
      .prepare('SELECT membership_type, total_spent FROM customers WHERE phone = ?')
      .get('6281299887766') as { membership_type: string; total_spent: number };
    expect(customerRow.membership_type).toBe('KOMPENI');
    expect(customerRow.total_spent).toBe(61200);

    // Deleting used CART discount must soft-deactivate instead of failing FK
    const delCartDiscRes = await request(`/api/admin/discounts/${cartDisc.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delCartDiscRes.status).toBe(200);
    expect(((await delCartDiscRes.json()) as any).mode).toBe('SOFT_DEACTIVATED');

    // 3b. Now with ONLY PRODUCT discount active (CART discount deactivated), still records gross & item discount
    const prodOnlyRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        order_type: 'DINE_IN',
        payment_method: 'CASH',
        cash_received: 50000,
        items: [{ product_id: latteId, qty: 2 }],
      }),
    });
    expect(prodOnlyRes.status).toBe(200);
    const prodOnlyReceipt = (await prodOnlyRes.json()) as any;
    expect(prodOnlyReceipt.subtotal_before_discount).toBe(56000);
    expect(prodOnlyReceipt.discount_amount).toBe(6000);
    expect(prodOnlyReceipt.total_amount).toBe(50000);
  });

  it('rejects QRIS without 4-digit reference with 400 QRIS_REFERENCE_REQUIRED', async () => {
    const missingRefRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        items: [{ product_id: espressoId, qty: 1 }],
      }),
    });
    expect(missingRefRes.status).toBe(400);
    const err1 = (await missingRefRes.json()) as any;
    expect(err1.error.code).toBe('QRIS_REFERENCE_REQUIRED');

    const badRefRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '12A4',
        items: [{ product_id: espressoId, qty: 1 }],
      }),
    });
    expect(badRefRes.status).toBe(400);
    const err2 = (await badRefRes.json()) as any;
    expect(err2.error.code).toBe('QRIS_REFERENCE_REQUIRED');
  });

  it('processes 1-cart Custom Menu items alongside tracked catalog products and supports Void safely', async () => {
    const initialProductCount = (
      testDb.sqlite.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }
    ).c;

    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'CASH',
        cash_received: 150000,
        items: [
          { product_id: beansId, qty: 1 }, // 95.000, TRACKED_STOCK (15 -> 14)
          {
            is_custom_item: true,
            custom_name: 'Kopi Susu Custom Sirup Maple',
            custom_price: 32000,
            qty: 1,
            notes: 'Less Ice',
          },
        ],
      }),
    });

    expect(txRes.status).toBe(200);
    const receipt = (await txRes.json()) as any;
    expect(receipt.total_amount).toBe(127000);
    expect(receipt.change_amount).toBe(23000);
    expect(receipt.items).toHaveLength(2);
    expect(receipt.items[1].product_id).toBeNull();
    expect(receipt.items[1].sku_snapshot).toBe('CUSTOM');
    expect(receipt.items[1].is_custom_item).toBe(1);

    // Custom Menu must NEVER be added to catalog products table
    const afterProductCount = (
      testDb.sqlite.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }
    ).c;
    expect(afterProductCount).toBe(initialProductCount);

    // Public receipt endpoint returns mixed custom + catalog items cleanly without HPP
    const pubRes = await request(`/api/receipts/${receipt.invoice_number}`);
    expect(pubRes.status).toBe(200);
    const pubReceipt = (await pubRes.json()) as any;
    expect(pubReceipt.items[1].product_id).toBeNull();
    expect(pubReceipt).not.toHaveProperty('total_cost_amount');

    // Void transaction and ensure tracked beans stock returns (14 -> 15) without crashing on custom item
    const txRow = testDb.sqlite
      .prepare('SELECT id FROM transactions WHERE invoice_number = ?')
      .get(receipt.invoice_number) as { id: string };

    const voidReqRes = await request('/api/void/request', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transaction_id: txRow.id,
        reason: 'Batal pesanan custom & beans',
      }),
    });
    expect(voidReqRes.status).toBe(201);
    const otp = mockNotification.sentVoidApprovals[0]!.plainOtpCode;
    const voidReqId = ((await voidReqRes.json()) as any).voidRequestId;

    const verifyRes = await request('/api/void/verify-otp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ void_request_id: voidReqId, otp_code: otp }),
    });
    expect(verifyRes.status).toBe(200);

    const afterBeans = testDb.sqlite
      .prepare('SELECT stock_qty FROM products WHERE id = ?')
      .get(beansId) as { stock_qty: number };
    expect(afterBeans.stock_qty).toBe(15);
  });
});
