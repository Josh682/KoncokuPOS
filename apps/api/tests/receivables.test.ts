/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { generateUUIDv7 } from '@koncoku/shared';
import type { Env } from '../src/types';

describe('Penjualan Tempo, Tanggal Jatuh Tempo, & Daftar Piutang Backend Tests', () => {
  let testDb: TestD1Database;
  let env: Env;
  let executionCtx: ExecutionContext;
  let cashierToken: string;
  let ownerToken: string;

  const request = async (path: string, options: RequestInit = {}): Promise<Response> => {
    const req = new Request(`http://localhost${path}`, options);
    return app.fetch(req, env, executionCtx);
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    // Freeze at 2026-11-28 10:00:00 WIB (03:00:00 UTC)
    vi.setSystemTime(new Date('2026-11-28T03:00:00.000Z'));

    testDb = createTestDb();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      NOTIFICATION_PROVIDER: 'mock',
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };

    const cashierRes = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kasir', password: '1234' }),
    });
    cashierToken = ((await cashierRes.json()) as any).token;

    const ownerRes = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner123' }),
    });
    ownerToken = ((await ownerRes.json()) as any).token;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a TEMPO invoice with due_date, rejects missing due_date/customer, and executes PT Maju Bersama workflow', async () => {
    // 1. Reject TEMPO without due_date
    const missingDueRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'TEMPO',
        customer: { name: 'PT Maju Bersama', membership_type: 'KOMPENI' },
        items: [{ is_custom_item: true, custom_name: 'Roasted Beans 10kg', custom_price: 2000000, qty: 1 }],
      }),
    });
    expect(missingDueRes.status).toBe(400);

    // 2. Create TEMPO invoice Rp 2.000.000 with due_date 2026-11-30
    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'TEMPO',
        due_date: '2026-11-30',
        customer: {
          name: 'PT Maju Bersama',
          phone: '081234567890',
          membership_type: 'KOMPENI',
        },
        items: [{ is_custom_item: true, custom_name: 'Roasted Beans 10kg', custom_price: 2000000, qty: 1 }],
      }),
    });
    expect(txRes.status).toBe(200);
    const txReceipt = (await txRes.json()) as any;
    expect(txReceipt.payment_method).toBe('TEMPO');
    expect(txReceipt.due_date).toBe('2026-11-30');
    expect(txReceipt.paid_amount).toBe(0);
    expect(txReceipt.remaining_amount).toBe(2000000);

    // 3. List receivables -> shows 1 unpaid invoice, due in 2 days (Belum jatuh tempo)
    const listRes1 = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(listRes1.status).toBe(200);
    const list1 = (await listRes1.json()) as any;
    expect(list1.today_wib).toBe('2026-11-28');
    expect(list1.summary.total_unpaid).toBe(2000000);
    expect(list1.summary.due_this_week).toBe(2000000);
    expect(list1.summary.total_overdue).toBe(0);
    expect(list1.items).toHaveLength(1);
    const txId = list1.items[0].transaction_id;
    expect(list1.items[0].status_info.label).toBe('Belum jatuh tempo');

    // 4. Record partial payment Rp 800.000 via TRANSFER
    const payIdemp1 = generateUUIDv7();
    const payRes1 = await request(`/api/receivables/${txId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: payIdemp1,
        amount: 800000,
        payment_date: '2026-11-28',
        payment_method: 'TRANSFER',
        notes: 'Ref BCA #8821',
      }),
    });
    expect(payRes1.status).toBe(201);
    const pay1Data = (await payRes1.json()) as any;
    expect(pay1Data.paid_amount).toBe(800000);
    expect(pay1Data.remaining_amount).toBe(1200000);
    expect(pay1Data.status_info.label).toBe('Sebagian dibayar — belum jatuh tempo');

    // Idempotency replay with same key returns existing payment without duplicating balance
    const replayRes = await request(`/api/receivables/${txId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: payIdemp1,
        amount: 800000,
        payment_date: '2026-11-28',
        payment_method: 'TRANSFER',
      }),
    });
    expect(replayRes.status).toBe(200);
    expect(((await replayRes.json()) as any).paid_amount).toBe(800000);

    // 5. Reject overpayment > remaining Rp 1.200.000
    const overPayRes = await request(`/api/receivables/${txId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        amount: 1500000,
        payment_date: '2026-11-28',
        payment_method: 'CASH',
      }),
    });
    expect(overPayRes.status).toBe(400);
    const overErr = (await overPayRes.json()) as any;
    expect(overErr.error.code).toBe('PAYMENT_EXCEEDS_REMAINING');
    expect(overErr.error.message).toContain('Rp 1.200.000');

    // Reject voiding TEMPO invoice once partial payment has been recorded
    const voidRes = await request('/api/void/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        transaction_id: txId,
        reason: 'Coba batal setelah bayar',
      }),
    });
    expect(voidRes.status).toBe(409);
    expect(((await voidRes.json()) as any).error.code).toBe('RECEIVABLE_HAS_PAYMENTS');

    // 6. Advance date to 2026-12-01 (1 day past due) -> automatic overdue status
    vi.setSystemTime(new Date('2026-12-01T03:00:00.000Z'));

    // Re-login after 3-day jump since cashier JWT has 12h TTL & owner JWT needs fresh iat
    const cashierRelogin = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kasir', password: '1234' }),
    });
    cashierToken = ((await cashierRelogin.json()) as any).token;

    const listResOverdue = await request('/api/receivables?filter=OVERDUE', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(listResOverdue.status).toBe(200);
    const listOverdue = (await listResOverdue.json()) as any;
    expect(listOverdue.summary.total_overdue).toBe(1200000);
    expect(listOverdue.items[0].status_info.label).toBe('Sebagian dibayar — terlambat 1 hari');

    // Public receipt reflects due date, remaining balance, and NEVER exposes HPP
    const pubRes = await request(`/api/receipts/${txReceipt.invoice_number}`);
    expect(pubRes.status).toBe(200);
    const pubData = (await pubRes.json()) as any;
    expect(pubData.due_date).toBe('2026-11-30');
    expect(pubData.paid_amount).toBe(800000);
    expect(pubData.remaining_amount).toBe(1200000);
    expect(JSON.stringify(pubData)).not.toContain('cost_price');

    // 7. Update due_date with audit log (Owner extends due date to 2026-12-05)
    const patchDueRes = await request(`/api/receivables/${txId}/due-date`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        due_date: '2026-12-05',
        reason: 'Kesepakatan reschedule',
      }),
    });
    expect(patchDueRes.status).toBe(200);
    const patchDueData = (await patchDueRes.json()) as any;
    expect(patchDueData.due_date).toBe('2026-12-05');
    expect(patchDueData.status_info.label).toBe('Sebagian dibayar — belum jatuh tempo');
    expect(patchDueData.log.old_due_date).toBe('2026-11-30');
    expect(patchDueData.log.changed_by_name_snapshot).toBe('Owner Koncoku');

    // 8. Pay remaining Rp 1.200.000 -> Lunas and moves to PAID archive
    const finalPayRes = await request(`/api/receivables/${txId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        amount: 1200000,
        payment_date: '2026-12-01',
        payment_method: 'CASH',
        notes: 'Pelunasan tunai',
      }),
    });
    expect(finalPayRes.status).toBe(201);
    const finalPayData = (await finalPayRes.json()) as any;
    expect(finalPayData.remaining_amount).toBe(0);
    expect(finalPayData.status_info.label).toBe('Lunas');

    const activeListRes = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(((await activeListRes.json()) as any).items).toHaveLength(0);

    const paidListRes = await request('/api/receivables?filter=PAID', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const paidList = (await paidListRes.json()) as any;
    expect(paidList.items).toHaveLength(1);
    expect(paidList.items[0].status_info.label).toBe('Lunas');

    // Check detail includes both chronological payments and audit log
    const detailRes = await request(`/api/receivables/${txId}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as any;
    expect(detail.payments).toHaveLength(2);
    expect(detail.payments[0].amount).toBe(800000);
    expect(detail.payments[1].amount).toBe(1200000);
    expect(detail.due_date_logs).toHaveLength(1);
    expect(detail.due_date_logs[0].new_due_date).toBe('2026-12-05');
  });

  it('orders active receivables by priority (overdue oldest first -> due today -> nearest future) and filters correctly', async () => {
    const createTempo = async (customerName: string, dueDate: string, price: number) => {
      const res = await request('/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierToken}`,
        },
        body: JSON.stringify({
          idempotency_key: generateUUIDv7(),
          payment_method: 'TEMPO',
          due_date: dueDate,
          customer: { name: customerName, membership_type: 'KOMPENI' },
          items: [{ is_custom_item: true, custom_name: 'Beans', custom_price: price, qty: 1 }],
        }),
      });
      expect(res.status).toBe(200);
    };

    await createTempo('Kedai Masa Depan', '2026-12-10', 300000);
    await createTempo('Kedai Telat 5 Hari', '2026-11-23', 500000);
    await createTempo('Kedai Minggu Ini', '2026-12-03', 400000);
    await createTempo('Kedai Hari Ini', '2026-11-28', 250000);
    await createTempo('Kedai Telat 1 Hari', '2026-11-27', 150000);

    const allRes = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const allData = (await allRes.json()) as any;
    expect(allData.items.map((i: any) => i.customer_name)).toEqual([
      'Kedai Telat 5 Hari',
      'Kedai Telat 1 Hari',
      'Kedai Hari Ini',
      'Kedai Minggu Ini',
      'Kedai Masa Depan',
    ]);

    expect(allData.summary.total_unpaid).toBe(1600000);
    expect(allData.summary.total_overdue).toBe(650000);
    expect(allData.summary.due_this_week).toBe(650000); // 250k + 400k

    const dueSoonRes = await request('/api/receivables?filter=DUE_SOON', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const dueSoonData = (await dueSoonRes.json()) as any;
    expect(dueSoonData.items.map((i: any) => i.customer_name)).toEqual([
      'Kedai Hari Ini',
      'Kedai Minggu Ini',
    ]);

    const notDueRes = await request('/api/receivables?filter=NOT_DUE_YET', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const notDueData = (await notDueRes.json()) as any;
    expect(notDueData.items.map((i: any) => i.customer_name)).toEqual([
      'Kedai Minggu Ini',
      'Kedai Masa Depan',
    ]);
  });

  it('records initial down-payment (DP) via QRIS/TRANSFER on TEMPO checkout and rejects TEMPO for KONCO', async () => {
    // 1. Reject TEMPO for KONCO
    const koncoRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        is_tempo: true,
        payment_method: 'CASH',
        due_date: '2026-12-05',
        down_payment_amount: 0,
        customer: { name: 'Budi Retail', membership_type: 'KONCO' },
        items: [{ is_custom_item: true, custom_name: 'Kopi 1kg', custom_price: 500000, qty: 1 }],
      }),
    });
    expect(koncoRes.status).toBe(400);

    // 2. KOMPENI Tempo with Rp 500.000 DP via QRIS (4 digits)
    const dpRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        is_tempo: true,
        payment_method: 'QRIS',
        payment_reference: '4829',
        due_date: '2026-12-05',
        down_payment_amount: 500000,
        customer: { name: 'Kopi Senja B2B', membership_type: 'KOMPENI' },
        items: [{ is_custom_item: true, custom_name: 'House Blend 10kg', custom_price: 2000000, qty: 1 }],
      }),
    });
    expect(dpRes.status).toBe(200);
    const dpReceipt = (await dpRes.json()) as any;
    expect(dpReceipt.payment_method).toBe('TEMPO');
    expect(dpReceipt.paid_amount).toBe(500000);
    expect(dpReceipt.remaining_amount).toBe(1500000);

    // Verify it appears in Owner Piutang list with Sudah Dibayar = 500.000 & Sisa = 1.500.000
    const listRes = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const listData = (await listRes.json()) as any;
    const item = listData.items.find((i: any) => i.invoice_number === dpReceipt.invoice_number);
    expect(item).toBeDefined();
    expect(item.paid_amount).toBe(500000);
    expect(item.remaining_amount).toBe(1500000);
    expect(item.status_info.label).toBe('Sebagian dibayar — belum jatuh tempo');
  });

  it('blocks receivable payments while invoice is VOID_PENDING', async () => {
    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        is_tempo: true,
        payment_method: 'CASH',
        due_date: '2026-12-05',
        down_payment_amount: 0,
        customer: { name: 'Toko Pending Void', membership_type: 'KOMPENI' },
        items: [{ is_custom_item: true, custom_name: 'Beans', custom_price: 500000, qty: 1 }],
      }),
    });
    expect(txRes.status).toBe(200);
    const listRes = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const txId = ((await listRes.json()) as any).items[0].transaction_id;

    // Request void (moves transaction to VOID_PENDING)
    const voidReqRes = await request('/api/void/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ transaction_id: txId, reason: 'Salah harga input' }),
    });
    expect(voidReqRes.status).toBe(201);

    // Attempt receivable payment while VOID_PENDING -> blocked with 409 RECEIVABLE_VOID_PENDING
    const payRes = await request(`/api/receivables/${txId}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        amount: 200000,
        payment_date: '2026-11-28',
        payment_method: 'QRIS',
      }),
    });
    expect(payRes.status).toBe(409);
    expect(((await payRes.json()) as any).error.code).toBe('RECEIVABLE_VOID_PENDING');

    // Attempt due-date change while VOID_PENDING -> blocked cleanly with 409 RECEIVABLE_VOID_PENDING
    const dueRes = await request(`/api/receivables/${txId}/due-date`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ due_date: '2026-12-12', reason: 'Coba ubah saat void' }),
    });
    expect(dueRes.status).toBe(409);
    expect(((await dueRes.json()) as any).error.code).toBe('RECEIVABLE_VOID_PENDING');
  });

  it('handles concurrent identical receivable payment idempotency_key safely without HTTP 500', async () => {
    const createRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'CASH',
        is_tempo: true,
        due_date: '2026-12-10',
        down_payment_amount: 0,
        customer: { name: 'Race Piutang', membership_type: 'KOMPENI' },
        items: [{ is_custom_item: true, custom_name: 'House Blend', custom_price: 500000, qty: 1 }],
      }),
    });
    expect(createRes.status).toBe(200);

    const listRes = await request('/api/receivables?filter=ALL', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const txId = ((await listRes.json()) as any).items[0].transaction_id;

    const sharedKey = generateUUIDv7();
    const [p1, p2] = await Promise.all([
      request(`/api/receivables/${txId}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierToken}`,
        },
        body: JSON.stringify({
          idempotency_key: sharedKey,
          amount: 100000,
          payment_date: '2026-12-01',
          payment_method: 'CASH',
        }),
      }),
      request(`/api/receivables/${txId}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cashierToken}`,
        },
        body: JSON.stringify({
          idempotency_key: sharedKey,
          amount: 100000,
          payment_date: '2026-12-01',
          payment_method: 'CASH',
        }),
      }),
    ]);

    expect([p1.status, p2.status].sort()).toEqual([200, 201]);
    const detail = (await (
      await request(`/api/receivables/${txId}`, {
        headers: { Authorization: `Bearer ${cashierToken}` },
      })
    ).json()) as any;
    expect(detail.payments).toHaveLength(1);
    expect(detail.receivable.paid_amount).toBe(100000);
  });
});
