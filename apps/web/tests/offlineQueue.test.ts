import { describe, it, expect, beforeEach, vi } from 'vitest';
import { indexedDB, IDBKeyRange } from 'fake-indexeddb';
import Dexie from 'dexie';
import type { LocalProduct, CreateTransactionInput, PublicReceiptData } from '@koncoku/shared';
import { KoncokuLocalDB } from '../src/db/localDb';
import { PosRepository } from '../src/services/posRepository';

Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;
globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

describe('Stage 5 — Offline Transaction Queue & Idempotent Flusher', () => {
  let db: KoncokuLocalDB;
  let repo: PosRepository;
  const mockFetch = vi.fn();

  const beansProduct: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000050',
    sku: 'BNS-GAYO-200G',
    name: 'Roasted Beans Aceh Gayo 200g',
    category: 'ROASTED_BEANS',
    inventory_type: 'TRACKED_STOCK',
    sell_price: 95000,
    stock_qty: 10,
    unit: 'pack',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  beforeEach(async () => {
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockReset();

    const dbName = `test_offline_db_${Date.now()}_${Math.random()}`;
    db = new KoncokuLocalDB(dbName);
    await db.open();

    await db.products.put(beansProduct);
    await db.sync_meta.put({
      key: 'catalog_version',
      value: '1',
      updated_at: Date.now(),
    });

    repo = new PosRepository(db, '/api');
    repo.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000002',
      name: 'Kasir Utama',
      role: 'CASHIER',
    });
  });

  it('queues transaction to offline_tx_queue when network fails and applies optimistic stock reduction', async () => {
    // Simulate network error (TypeError: Failed to fetch)
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const idempotencyKey = '01931000-0000-7000-8000-000000000099';
    const payload: CreateTransactionInput = {
      idempotency_key: idempotencyKey,
      payment_method: 'CASH',
      cash_received: 100000,
      customer: {
        phone: '081234567890',
        name: 'Budi Santoso',
      },
      items: [
        {
          product_id: beansProduct.id,
          qty: 2,
        },
      ],
    };

    // Submit checkout during network drop
    const receipt = await repo.submitCheckout(payload);

    // 1. Returns valid offline receipt to cashier
    expect(receipt).toBeDefined();
    expect(receipt.status).toBe('COMPLETED');
    expect(receipt.total_amount).toBe(190000);
    expect(receipt.items).toHaveLength(1);

    // 2. Transaction saved in offline_tx_queue with 'PENDING_SYNC' status
    const queueItem = await db.offline_tx_queue.get(idempotencyKey);
    expect(queueItem).toBeDefined();
    expect(queueItem?.status).toBe('PENDING_SYNC');
    expect(queueItem?.idempotency_key).toBe(idempotencyKey);
    expect((queueItem?.payload as CreateTransactionInput).idempotency_key).toBe(idempotencyKey);

    // 3. Optimistic local stock was reduced (10 -> 8)
    const localProduct = await db.products.get(beansProduct.id);
    expect(localProduct?.stock_qty).toBe(8);

    // 4. Customer was cached locally
    const customer = await db.customers.where('phone').equals('6281234567890').first();
    expect(customer).toBeDefined();
    expect(customer?.name).toBe('Budi Santoso');
  });

  it('replays offline queue when connection is restored using the SAME idempotency_key', async () => {
    // 1. Manually insert a pending offline transaction
    const idempotencyKey = '01931000-0000-7000-8000-000000000088';
    const payload: CreateTransactionInput = {
      idempotency_key: idempotencyKey,
      payment_method: 'QRIS',
      payment_reference: '4829',
      items: [
        {
          product_id: beansProduct.id,
          qty: 1,
        },
      ],
    };

    await db.offline_tx_queue.put({
      idempotency_key: idempotencyKey,
      payload,
      created_at: Date.now(),
      status: 'PENDING_SYNC',
    });

    const pendingCountBefore = await repo.getOfflineQueueCount();
    expect(pendingCountBefore).toBe(1);

    // 2. Simulate server responding 200 OK upon flush
    const serverReceipt: PublicReceiptData = {
      invoice_number: 'KCK-261109-9999',
      created_at: Date.now(),
      status: 'COMPLETED',
      payment_method: 'QRIS',
      payment_reference: null,
      total_amount: 95000,
      cash_received: 95000,
      change_amount: 0,
      customer_name_snapshot: null,
      customer_phone_snapshot: null,
      cashier_name: 'Kasir Utama',
      items: [
        {
          product_id: beansProduct.id,
          product_name_snapshot: beansProduct.name,
          category_snapshot: beansProduct.category,
          qty: 1,
          sell_price_snapshot: beansProduct.sell_price,
          subtotal: 95000,
        },
      ],
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => serverReceipt,
    });

    // Also mock background catalog sync
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 304,
    });

    // 3. Flush the queue
    const flushResult = await repo.flushOfflineQueue();

    expect(flushResult.syncedCount).toBe(1);
    expect(flushResult.failedCount).toBe(0);

    // 4. Verify request was sent with the EXACT SAME idempotency_key
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/transactions',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(idempotencyKey),
      })
    );

    // 5. Verify item was removed from offline_tx_queue
    const remainingCount = await repo.getOfflineQueueCount();
    expect(remainingCount).toBe(0);
    const itemInDb = await db.offline_tx_queue.get(idempotencyKey);
    expect(itemInDb).toBeUndefined();
  });

  it('marks queue item FAILED_CONFLICT if server returns 4xx business error and keeps it for inspection', async () => {
    const idempotencyKey = '01931000-0000-7000-8000-000000000077';
    await db.offline_tx_queue.put({
      idempotency_key: idempotencyKey,
      payload: {
        idempotency_key: idempotencyKey,
        payment_method: 'CASH',
        items: [{ product_id: beansProduct.id, qty: 999 }],
      },
      created_at: Date.now(),
      status: 'PENDING_SYNC',
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({
        error: {
          code: 'INSUFFICIENT_STOCK',
          message: 'Stok tidak mencukupi di server',
        },
      }),
    });

    const flushResult = await repo.flushOfflineQueue();

    expect(flushResult.syncedCount).toBe(0);
    expect(flushResult.failedCount).toBe(1);
    expect(flushResult.errors[0]).toContain('Stok tidak mencukupi');

    const failedItem = await db.offline_tx_queue.get(idempotencyKey);
    expect(failedItem?.status).toBe('FAILED_CONFLICT');
    expect(failedItem?.error_message).toContain('Stok tidak mencukupi');
  });
});
