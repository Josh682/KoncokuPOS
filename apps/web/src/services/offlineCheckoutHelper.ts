import {
  type CreateTransactionInput,
  type LocalDiscount,
  type PublicReceiptData,
  type PublicReceiptItemData,
  generateUUIDv7,
  isCustomCartItem,
  isDiscountActiveAt,
  normalizeIndonesianPhone,
  resolveBestCartDiscount,
  resolveBestProductDiscount,
} from '@koncoku/shared';
import type { KoncokuLocalDB } from '../db/localDb';

export async function applyOptimisticUpdatesToDb(
  db: KoncokuLocalDB,
  payload: CreateTransactionInput
): Promise<void> {
  try {
    await db.transaction('rw', [db.products, db.customers], async () => {
      // Optimistic stock reduction for TRACKED_STOCK (skip 1-cart custom items)
      for (const item of payload.items) {
        if (isCustomCartItem(item)) {
          continue;
        }
        const product = await db.products.get(item.product_id);
        if (product && product.inventory_type === 'TRACKED_STOCK') {
          const nextStock = Math.max(0, product.stock_qty - item.qty);
          await db.products.update(product.id, {
            stock_qty: nextStock,
          });
        }
      }

      // Customer cache upsert (only when WhatsApp phone is provided)
      if (payload.customer?.phone) {
        const normPhone = normalizeIndonesianPhone(payload.customer.phone);
        const existing = await db.customers.where('phone').equals(normPhone).first();
        if (existing) {
          await db.customers.update(existing.id, {
            name: payload.customer.name,
            membership_type: payload.customer.membership_type ?? existing.membership_type ?? 'KONCO',
            visit_count: existing.visit_count + 1,
            last_visit_at: Date.now(),
          });
        } else {
          await db.customers.put({
            id: generateUUIDv7(),
            phone: normPhone,
            name: payload.customer.name,
            membership_type: payload.customer.membership_type ?? 'KONCO',
            visit_count: 1,
            last_visit_at: Date.now(),
          });
        }
      }
    });
  } catch (localErr) {
    console.warn('Optimistic local update warning:', localErr);
  }
}

export async function buildOfflineReceipt(
  db: KoncokuLocalDB,
  payload: CreateTransactionInput,
  cashierName: string,
  getActiveDiscounts?: (nowMs: number) => Promise<LocalDiscount[]>
): Promise<PublicReceiptData> {
  const nowMs = Date.now();
  const activeDiscounts = getActiveDiscounts
    ? await getActiveDiscounts(nowMs)
    : (await db.discounts.toArray()).filter((d) => isDiscountActiveAt(d, nowMs));

  let grossSubtotal = 0;
  let itemDiscountsTotal = 0;
  let subtotalAfterItemDiscount = 0;
  const itemsSnapshot: PublicReceiptItemData[] = [];

  for (const item of payload.items) {
    if (isCustomCartItem(item)) {
      const customPrice = Math.round(item.custom_price);
      const subtotal = Math.round(item.qty * customPrice);
      grossSubtotal += subtotal;
      subtotalAfterItemDiscount += subtotal;
      itemsSnapshot.push({
        product_id: null,
        sku_snapshot: 'CUSTOM',
        is_custom_item: 1,
        product_name_snapshot: item.custom_name,
        category_snapshot: 'CUSTOM',
        qty: item.qty,
        base_price_snapshot: customPrice,
        discount_amount_snapshot: 0,
        sell_price_snapshot: customPrice,
        subtotal,
      });
      continue;
    }

    const product = await db.products.get(item.product_id);
    const basePrice = Math.round(product?.sell_price || 0);
    const productResolution = resolveBestProductDiscount(item.product_id, basePrice, activeDiscounts, nowMs);
    const sellPrice = productResolution.effectiveSellPrice;
    const lineGross = Math.round(item.qty * basePrice);
    const lineDiscount = Math.round(item.qty * productResolution.unitDiscount);
    const subtotal = Math.round(item.qty * sellPrice);
    grossSubtotal += lineGross;
    itemDiscountsTotal += lineDiscount;
    subtotalAfterItemDiscount += subtotal;

    itemsSnapshot.push({
      product_id: item.product_id,
      product_name_snapshot: product?.name || 'Item Offline',
      category_snapshot: product?.category || 'COFFEE',
      qty: item.qty,
      base_price_snapshot: basePrice,
      discount_amount_snapshot: lineDiscount,
      sell_price_snapshot: sellPrice,
      subtotal,
    });
  }

  const cartResolution = resolveBestCartDiscount(
    subtotalAfterItemDiscount,
    activeDiscounts,
    nowMs,
    payload.discount_id ?? null
  );
  const discountAmount = itemDiscountsTotal + cartResolution.cartDiscount;
  const calculatedTotal = cartResolution.totalAmount;
  const isTempo = payload.is_tempo === true || payload.payment_method === 'TEMPO';
  const dpAmount = isTempo ? Math.round(payload.down_payment_amount ?? 0) : calculatedTotal;
  const cashReceived =
    isTempo && dpAmount === 0
      ? 0
      : payload.cash_received !== undefined
        ? payload.cash_received
        : dpAmount;
  const changeAmount =
    payload.payment_method === 'CASH' ? Math.max(0, cashReceived - dpAmount) : 0;

  return {
    invoice_number: `OFFLINE-${payload.idempotency_key.slice(-8).toUpperCase()}`,
    created_at: nowMs,
    status: 'COMPLETED',
    order_type: payload.order_type ?? 'DINE_IN',
    payment_method: isTempo ? 'TEMPO' : payload.payment_method,
    payment_reference: payload.payment_reference || null,
    due_date: payload.due_date ?? null,
    paid_amount: dpAmount,
    remaining_amount: isTempo ? Math.max(0, calculatedTotal - dpAmount) : 0,
    subtotal_before_discount: grossSubtotal,
    discount_amount: discountAmount,
    discount_id: cartResolution.discount?.id ?? null,
    total_amount: calculatedTotal,
    cash_received: cashReceived,
    change_amount: changeAmount,
    customer_name_snapshot: payload.customer?.name || null,
    customer_phone_snapshot: payload.customer?.phone || null,
    customer_membership_snapshot: payload.customer?.membership_type ?? 'KONCO',
    cashier_name: cashierName,
    items: itemsSnapshot,
  };
}

export async function recoverStaleSyncingItems(db: KoncokuLocalDB): Promise<void> {
  try {
    const staleItems = await db.offline_tx_queue
      .filter((item) => item.status === 'SYNCING')
      .toArray();
    for (const item of staleItems) {
      await db.offline_tx_queue.update(item.idempotency_key, {
        status: 'PENDING_SYNC',
      });
    }
  } catch {
    // ignore IndexedDB recovery error
  }
}

export interface OfflineFlushContext {
  db: KoncokuLocalDB;
  apiBaseUrl: string;
  getAuthHeaders: () => Record<string, string>;
  onUnauthorized: (status: number) => void;
  onSyncedCatalogRefresh: () => void;
}

export async function flushOfflineQueueItems(
  ctx: OfflineFlushContext
): Promise<{ syncedCount: number; failedCount: number; errors: string[] }> {
  const queueItems = await ctx.db.offline_tx_queue
    .filter((item) => item.status === 'PENDING_SYNC' || item.status === 'PENDING')
    .toArray();

  let syncedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (const item of queueItems) {
    try {
      await ctx.db.offline_tx_queue.update(item.idempotency_key, {
        status: 'SYNCING',
      });

      const response = await fetch(`${ctx.apiBaseUrl}/transactions`, {
        method: 'POST',
        headers: ctx.getAuthHeaders(),
        body: JSON.stringify(item.payload),
      });

      if (response.ok) {
        await ctx.db.offline_tx_queue.delete(item.idempotency_key);
        syncedCount++;
      } else {
        let errMsg = `Server returned status ${response.status}`;
        try {
          const errData = await response.json();
          errMsg = errData?.error?.message || errMsg;
        } catch {
          // ignore
        }

        if (response.status === 401) {
          await ctx.db.offline_tx_queue.update(item.idempotency_key, {
            status: 'PENDING_SYNC',
          });
          ctx.onUnauthorized(401);
          errors.push('Sesi kedaluwarsa — silakan login ulang untuk menyinkronkan antrean offline.');
          break;
        } else if (response.status >= 400 && response.status < 500) {
          await ctx.db.offline_tx_queue.update(item.idempotency_key, {
            status: 'FAILED_CONFLICT',
            error_message: errMsg,
          });
          failedCount++;
          errors.push(errMsg);
        } else {
          await ctx.db.offline_tx_queue.update(item.idempotency_key, {
            status: 'PENDING_SYNC',
          });
        }
      }
    } catch {
      await ctx.db.offline_tx_queue.update(item.idempotency_key, {
        status: 'PENDING_SYNC',
      });
      break;
    }
  }

  if (syncedCount > 0) {
    ctx.onSyncedCatalogRefresh();
  }

  return { syncedCount, failedCount, errors };
}
