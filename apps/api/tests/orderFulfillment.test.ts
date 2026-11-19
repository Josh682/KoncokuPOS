/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { generateUUIDv7 } from '@koncoku/shared';
import type { Env } from '../src/types';

describe('Order Fulfillment & Processing Status Integration Tests', () => {
  let testDb: TestD1Database;
  let env: Env;
  let executionCtx: ExecutionContext;

  beforeEach(() => {
    testDb = createTestDb();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      NOTIFICATION_PROVIDER: 'mock',
      ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST: 'true',
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };
  });

  const request = async (
    path: string,
    options: RequestInit = {}
  ): Promise<Response> => {
    const url = `http://localhost${path}`;
    const req = new Request(url, options);
    return app.fetch(req, env, executionCtx);
  };

  it('newly submitted transaction has order_status PROCESSING and order_completed_at null', async () => {
    const payload = {
      idempotency_key: generateUUIDv7(),
      payment_method: 'CASH',
      cash_received: 50000,
      items: [
        {
          product_id: '01931000-0000-7000-8000-000000000011', // Caffe Latte
          qty: 1,
          notes: 'Ice, Low Sugar',
        },
      ],
    };

    const res = await request('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const receipt = (await res.json()) as any;
    expect(receipt.invoice_number).toBeTruthy();

    // Query DB directly to check order_status
    const tx = testDb.sqlite
      .prepare('SELECT order_status, order_completed_at FROM transactions WHERE invoice_number = ?')
      .get(receipt.invoice_number) as any;

    expect(tx.order_status).toBe('PROCESSING');
    expect(tx.order_completed_at).toBeNull();
  });

  it('GET /api/transactions returns order_status, order_completed_at, and items_summary', async () => {
    // 1. Submit order
    const payload = {
      idempotency_key: generateUUIDv7(),
      payment_method: 'QRIS',
      payment_reference: '1234',
      items: [
        {
          product_id: '01931000-0000-7000-8000-000000000011', // Caffe Latte
          qty: 2,
          notes: 'Ice, Normal Sugar',
        },
      ],
    };

    await request('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    // 2. Fetch list
    const res = await request('/api/transactions');
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.transactions.length).toBeGreaterThan(0);

    const first = data.transactions[0];
    expect(first.order_status).toBe('PROCESSING');
    expect(first.order_completed_at).toBeNull();
    expect(first.items_summary).toContain('Caffe Latte');
    expect(first.items_summary).toContain('Ice, Normal Sugar');
  });

  it('PATCH /api/transactions/:id/complete-order marks order COMPLETED and records timestamp and duration', async () => {
    // 1. Submit order
    const payload = {
      idempotency_key: generateUUIDv7(),
      payment_method: 'CASH',
      cash_received: 50000,
      items: [
        {
          product_id: '01931000-0000-7000-8000-000000000010', // Espresso
          qty: 1,
        },
      ],
    };

    const createRes = await request('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const receipt = (await createRes.json()) as any;

    const row = testDb.sqlite
      .prepare('SELECT id FROM transactions WHERE invoice_number = ?')
      .get(receipt.invoice_number) as any;

    // 2. Complete order
    const completeRes = await request(`/api/transactions/${row.id}/complete-order`, {
      method: 'PATCH',
    });

    expect(completeRes.status).toBe(200);
    const completeData = (await completeRes.json()) as any;
    expect(completeData.success).toBe(true);
    expect(completeData.order_status).toBe('COMPLETED');
    expect(completeData.order_completed_at).toBeTypeOf('number');
    expect(completeData.duration_minutes).toBeGreaterThanOrEqual(1);

    // Verify in DB
    const updated = testDb.sqlite
      .prepare('SELECT order_status, order_completed_at FROM transactions WHERE id = ?')
      .get(row.id) as any;
    expect(updated.order_status).toBe('COMPLETED');
    expect(updated.order_completed_at).toBeTruthy();
  });

  it('rejects completing an order that has been voided', async () => {
    // Create a transaction and manually set status = VOIDED
    const txId = generateUUIDv7();
    testDb.sqlite
      .prepare(
        `INSERT INTO transactions (
           id, idempotency_key, invoice_number, cashier_id, payment_method,
           total_amount, total_cost_amount, status, order_status, created_at
         ) VALUES (?, ?, ?, '01931000-0000-7000-8000-000000000002', 'CASH', 20000, 10000, 'VOIDED', 'PROCESSING', ?)`
      )
      .run(txId, generateUUIDv7(), 'KCK-VOID-TEST-01', Date.now());

    const res = await request(`/api/transactions/${txId}/complete-order`, {
      method: 'PATCH',
    });

    expect(res.status).toBe(400);
    const err = (await res.json()) as any;
    expect(err.error.message).toContain('dibatalkan');
  });

  it('persists customer_name_snapshot when customer is provided without WhatsApp phone', async () => {
    const payload = {
      idempotency_key: generateUUIDv7(),
      payment_method: 'QRIS',
      payment_reference: '5678',
      customer: {
        name: 'Bima Pratama',
      },
      items: [
        {
          product_id: '01931000-0000-7000-8000-000000000011', // Caffe Latte
          qty: 1,
        },
      ],
    };

    const res = await request('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const receipt = (await res.json()) as any;
    expect(receipt.customer_name_snapshot).toBe('Bima Pratama');
    expect(receipt.customer_phone_snapshot).toBeNull();

    const listRes = await request('/api/transactions');
    const listData = (await listRes.json()) as any;
    const savedTx = listData.transactions.find(
      (t: any) => t.invoice_number === receipt.invoice_number
    );
    expect(savedTx).toBeDefined();
    expect(savedTx.customer_name_snapshot).toBe('Bima Pratama');
    expect(savedTx.customer_id).toBeUndefined();

    // Ensure no customer CRM row was created with null phone
    const customerCount = testDb.sqlite
      .prepare('SELECT COUNT(*) as cnt FROM customers WHERE name = ?')
      .get('Bima Pratama') as { cnt: number };
    expect(customerCount.cnt).toBe(0);
  });
});
