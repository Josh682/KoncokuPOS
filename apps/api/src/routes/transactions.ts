import { Hono } from 'hono';
import {
  CreateTransactionSchema,
  generateUUIDv7,
  isCustomCartItem,
  resolveBestProductDiscount,
  resolveBestCartDiscount,
  type LocalDiscount,
  type ProductEntity,
  type TransactionEntity,
  type PublicReceiptData,
  type PublicReceiptItemData,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { errorResponse } from '../utils/errors';
import { generateUniqueInvoiceNumber } from '../utils/invoice';
import { getNotificationProvider } from '../providers/notification';

export const transactionsRouter = new Hono<AppContext>();

transactionsRouter.post('/', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parseResult = CreateTransactionSchema.safeParse(body);
  if (!parseResult.success) {
    const rawBody =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
    const hasQrisRefError = parseResult.error.issues.some((issue) =>
      issue.path.includes('payment_reference')
    );
    const errorCode =
      rawBody?.payment_method === 'QRIS' && hasQrisRefError
        ? 'QRIS_REFERENCE_REQUIRED'
        : 'VALIDATION_ERROR';

    return errorResponse(
      c,
      400,
      errorCode,
      parseResult.error.errors[0]?.message || 'Payload transaksi tidak valid',
      { errors: parseResult.error.flatten() as unknown as Record<string, unknown> }
    );
  }

  const payload = parseResult.data;
  const user = c.get('user');
  const cashierId = user?.id || '01931000-0000-7000-8000-000000000002';
  const cashierName = user?.name || 'Kasir Utama';

  // 1. IDEMPOTENCY CHECK: If idempotency_key already exists, return existing receipt without re-processing
  const existingTx = await c.env.DB
    .prepare(
      `SELECT t.*, u.name as cashier_name
       FROM transactions t
       LEFT JOIN users u ON u.id = t.cashier_id
       WHERE t.idempotency_key = ?`
    )
    .bind(payload.idempotency_key)
    .first<TransactionEntity & { cashier_name?: string }>();

  if (existingTx) {
    const existingItems = await c.env.DB
      .prepare(
        `SELECT product_id, sku_snapshot, is_custom_item, product_name_snapshot,
                category_snapshot, qty, base_price_snapshot, discount_amount_snapshot,
                sell_price_snapshot, subtotal
         FROM transaction_items
         WHERE transaction_id = ?`
      )
      .bind(existingTx.id)
      .all<PublicReceiptItemData>();

    const receipt: PublicReceiptData = {
      invoice_number: existingTx.invoice_number,
      created_at: existingTx.created_at,
      status: existingTx.status,
      order_type: existingTx.order_type || 'DINE_IN',
      payment_method: existingTx.payment_method,
      payment_reference: existingTx.payment_reference,
      subtotal_before_discount: existingTx.subtotal_before_discount ?? existingTx.total_amount,
      discount_amount: existingTx.discount_amount ?? 0,
      discount_id: existingTx.discount_id ?? null,
      total_amount: existingTx.total_amount,
      cash_received: existingTx.cash_received,
      change_amount: existingTx.change_amount,
      customer_name_snapshot: existingTx.customer_name_snapshot,
      customer_phone_snapshot: existingTx.customer_phone_snapshot,
      customer_membership_snapshot: existingTx.customer_membership_snapshot ?? null,
      cashier_name: existingTx.cashier_name || cashierName,
      items: existingItems.results || [],
    };

    return c.json(receipt, 200);
  }

  // 2. ZERO-TRUST CLIENT PRICING, STOCK CHECK, CUSTOM MENU & STACKED DISCOUNTS
  const productMap = new Map<string, ProductEntity>();
  const qtyPerProduct = new Map<string, number>();

  for (const item of payload.items) {
    if (isCustomCartItem(item)) {
      continue;
    }

    if (!productMap.has(item.product_id)) {
      const product = await c.env.DB
        .prepare('SELECT * FROM products WHERE id = ?')
        .bind(item.product_id)
        .first<ProductEntity>();

      if (!product) {
        return errorResponse(
          c,
          404,
          'NOT_FOUND',
          `Produk dengan ID '${item.product_id}' tidak ditemukan di katalog`,
          { product_id: item.product_id }
        );
      }

      productMap.set(item.product_id, product);
    }

    const current = qtyPerProduct.get(item.product_id) || 0;
    qtyPerProduct.set(item.product_id, current + item.qty);
  }

  // Validate availability and stock constraints for catalog products
  for (const [productId, totalQty] of qtyPerProduct.entries()) {
    const product = productMap.get(productId)!;

    if (product.is_available !== 1) {
      return errorResponse(
        c,
        409,
        'PRODUCT_UNAVAILABLE',
        `Produk '${product.name}' sedang tidak tersedia`,
        { product_id: product.id }
      );
    }

    if (product.inventory_type === 'TRACKED_STOCK' && product.stock_qty < totalQty) {
      return errorResponse(
        c,
        409,
        'INSUFFICIENT_STOCK',
        `Stok ${product.name} tidak mencukupi (Sisa: ${product.stock_qty}, Diminta: ${totalQty})`,
        { product_id: product.id, available_qty: product.stock_qty }
      );
    }
  }

  const now = Date.now();
  const activeDiscountsResult = await c.env.DB
    .prepare(
      `SELECT id, name, scope, product_id, discount_type, discount_value,
              start_at, end_at, is_active
       FROM discounts
       WHERE is_active = 1 AND start_at <= ? AND end_at >= ?`
    )
    .bind(now, now)
    .all<LocalDiscount>();
  const activeDiscounts = activeDiscountsResult.results || [];

  // Recalculate price, per-item discounts FIRST, & HPP strictly on server (Integer currency only)
  let subtotalAfterItemDiscounts = 0;
  let totalCostAmount = 0;

  interface ItemCalculation {
    id: string;
    product_id: string | null;
    sku_snapshot: string;
    is_custom_item: 0 | 1;
    product_name_snapshot: string;
    category_snapshot: string;
    qty: number;
    base_price_snapshot: number;
    discount_amount_snapshot: number;
    sell_price_snapshot: number;
    cost_price_snapshot: number;
    subtotal: number;
  }

  const calculatedItems: ItemCalculation[] = [];
  const receiptItems: PublicReceiptItemData[] = [];

  for (const item of payload.items) {
    const itemId = generateUUIDv7();

    if (isCustomCartItem(item)) {
      const customPrice = Math.round(item.custom_price);
      const subtotal = Math.round(item.qty * customPrice);
      const snapshotName = item.notes?.trim()
        ? `${item.custom_name} (${item.notes.trim()})`
        : item.custom_name;

      subtotalAfterItemDiscounts += subtotal;

      calculatedItems.push({
        id: itemId,
        product_id: null,
        sku_snapshot: 'CUSTOM',
        is_custom_item: 1,
        product_name_snapshot: snapshotName,
        category_snapshot: 'CUSTOM',
        qty: item.qty,
        base_price_snapshot: customPrice,
        discount_amount_snapshot: 0,
        sell_price_snapshot: customPrice,
        cost_price_snapshot: 0,
        subtotal,
      });

      receiptItems.push({
        product_id: null,
        sku_snapshot: 'CUSTOM',
        is_custom_item: 1,
        product_name_snapshot: snapshotName,
        category_snapshot: 'CUSTOM',
        qty: item.qty,
        base_price_snapshot: customPrice,
        discount_amount_snapshot: 0,
        sell_price_snapshot: customPrice,
        subtotal,
        notes: item.notes?.trim() || undefined,
      });
      continue;
    }

    const product = productMap.get(item.product_id)!;
    const basePrice = Math.round(product.sell_price);
    const productDiscountRes = resolveBestProductDiscount(
      product.id,
      basePrice,
      activeDiscounts,
      now
    );
    const effectiveSellPrice = productDiscountRes.effectiveSellPrice;
    const unitDiscount = productDiscountRes.unitDiscount;
    const costPrice = Math.round(product.cost_price);
    const subtotal = Math.round(item.qty * effectiveSellPrice);
    const costSubtotal = Math.round(item.qty * costPrice);
    const lineItemDiscountSnapshot = Math.round(item.qty * unitDiscount);

    subtotalAfterItemDiscounts += subtotal;
    totalCostAmount += costSubtotal;

    const snapshotName = item.notes?.trim()
      ? `${product.name} (${item.notes.trim()})`
      : product.name;

    calculatedItems.push({
      id: itemId,
      product_id: product.id,
      sku_snapshot: product.sku,
      is_custom_item: 0,
      product_name_snapshot: snapshotName,
      category_snapshot: product.category,
      qty: item.qty,
      base_price_snapshot: basePrice,
      discount_amount_snapshot: lineItemDiscountSnapshot,
      sell_price_snapshot: effectiveSellPrice,
      cost_price_snapshot: costPrice,
      subtotal,
    });

    receiptItems.push({
      product_id: product.id,
      sku_snapshot: product.sku,
      is_custom_item: 0,
      product_name_snapshot: snapshotName,
      category_snapshot: product.category,
      qty: item.qty,
      base_price_snapshot: basePrice,
      discount_amount_snapshot: lineItemDiscountSnapshot,
      sell_price_snapshot: effectiveSellPrice,
      subtotal,
      notes: item.notes?.trim() || undefined,
    });
  }

  // Stack CART discount SECOND on subtotalAfterItemDiscounts
  const cartDiscountRes = resolveBestCartDiscount(
    subtotalAfterItemDiscounts,
    activeDiscounts,
    now,
    payload.discount_id ?? undefined
  );

  if (payload.discount_id && !cartDiscountRes.discount) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      'Diskon keranjang tidak valid, tidak aktif, atau sudah melewati periode berlaku',
      { discount_id: payload.discount_id }
    );
  }

  const cartDiscountAmount = cartDiscountRes.cartDiscount;
  const appliedDiscountId = cartDiscountRes.discount?.id ?? null;
  const totalAmount = cartDiscountRes.totalAmount;

  // Payment method validation and change calculation
  let cashReceived: number | null = null;
  let changeAmount: number | null = null;

  if (payload.payment_method === 'CASH') {
    if (payload.cash_received === undefined || payload.cash_received < totalAmount) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        `Nominal uang tunai (Rp ${(payload.cash_received || 0).toLocaleString('id-ID')}) kurang dari total tagihan (Rp ${totalAmount.toLocaleString('id-ID')})`
      );
    }
    cashReceived = payload.cash_received;
    changeAmount = payload.cash_received - totalAmount;
  } else {
    cashReceived = totalAmount;
    changeAmount = 0;
  }

  const transactionId = generateUUIDv7();
  const invoiceNumber = await generateUniqueInvoiceNumber(c.env.DB);

  // 3. PREPARE ATOMIC D1 BATCH
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  // Customer CRM Upsert (only register/increment CRM record if phone number is provided)
  let customerId: string | null = null;
  const membershipType = payload.customer?.membership_type ?? 'KONCO';
  const membershipSnapshot = payload.customer ? membershipType : null;
  if (payload.customer?.phone) {
    const existingCustomer = await c.env.DB
      .prepare('SELECT id FROM customers WHERE phone = ?')
      .bind(payload.customer.phone)
      .first<{ id: string }>();

    customerId = existingCustomer?.id || generateUUIDv7();

    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO customers (id, phone, name, membership_type, visit_count, total_spent, last_visit_at, created_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT(phone) DO UPDATE SET
             name = excluded.name,
             membership_type = excluded.membership_type,
             visit_count = visit_count + 1,
             total_spent = total_spent + excluded.total_spent,
             last_visit_at = excluded.last_visit_at`
        )
        .bind(
          customerId,
          payload.customer.phone,
          payload.customer.name,
          membershipType,
          totalAmount,
          now,
          now
        )
    );
  }

  // Insert Transaction Header
  statements.push(
    c.env.DB
      .prepare(
        `INSERT INTO transactions (
           id, idempotency_key, invoice_number, cashier_id, customer_id,
           customer_name_snapshot, customer_phone_snapshot, customer_membership_snapshot,
           order_type, payment_method, payment_reference,
           subtotal_before_discount, discount_amount, discount_id,
           total_amount, total_cost_amount, cash_received,
           change_amount, status, order_status, order_completed_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'PROCESSING', NULL, ?)`
      )
      .bind(
        transactionId,
        payload.idempotency_key,
        invoiceNumber,
        cashierId,
        customerId,
        payload.customer?.name || null,
        payload.customer?.phone || null,
        membershipSnapshot,
        payload.order_type ?? 'DINE_IN',
        payload.payment_method,
        payload.payment_reference || null,
        subtotalAfterItemDiscounts,
        cartDiscountAmount,
        appliedDiscountId,
        totalAmount,
        totalCostAmount,
        cashReceived,
        changeAmount,
        now
      )
  );

  // Insert Transaction Items
  for (const item of calculatedItems) {
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO transaction_items (
             id, transaction_id, product_id, sku_snapshot, is_custom_item,
             product_name_snapshot, category_snapshot, qty,
             base_price_snapshot, discount_amount_snapshot, sell_price_snapshot,
             cost_price_snapshot, subtotal
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          item.id,
          transactionId,
          item.product_id,
          item.sku_snapshot,
          item.is_custom_item,
          item.product_name_snapshot,
          item.category_snapshot,
          item.qty,
          item.base_price_snapshot,
          item.discount_amount_snapshot,
          item.sell_price_snapshot,
          item.cost_price_snapshot,
          item.subtotal
        )
    );
  }

  // Stock deduction & Inventory logs for TRACKED_STOCK
  let hasTrackedStockSold = false;

  for (const [productId, soldQty] of qtyPerProduct.entries()) {
    const product = productMap.get(productId)!;
    if (product.inventory_type === 'TRACKED_STOCK') {
      hasTrackedStockSold = true;
      const stockAfter = product.stock_qty - soldQty;

      statements.push(
        c.env.DB
          .prepare(
            `UPDATE products
             SET stock_qty = stock_qty - ?,
                 version = version + 1,
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(soldQty, now, productId)
      );

      statements.push(
        c.env.DB
          .prepare(
            `INSERT INTO inventory_logs (
               id, product_id, transaction_id, change_type, qty_delta,
               stock_after, notes, created_by, created_at
             ) VALUES (?, ?, ?, 'SALE', ?, ?, ?, ?, ?)`
          )
          .bind(
            generateUUIDv7(),
            productId,
            transactionId,
            -soldQty,
            stockAfter,
            `Penjualan kasir (${invoiceNumber})`,
            cashierId,
            now
          )
      );
    }
  }

  // Increment global catalog_version if tracked stock modified
  if (hasTrackedStockSold) {
    statements.push(
      c.env.DB
        .prepare(
          `UPDATE system_meta
           SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
               updated_at = ?
           WHERE meta_key = 'catalog_version'`
        )
        .bind(now)
    );
  }

  // 4. ATOMIC EXECUTION VIA env.DB.batch
  try {
    await c.env.DB.batch(statements);
  } catch (err: unknown) {
    const errMsg = (err as Error)?.message || '';
    if (errMsg.includes('INSUFFICIENT_STOCK')) {
      return errorResponse(
        c,
        409,
        'INSUFFICIENT_STOCK',
        'Stok tidak mencukupi untuk memproses pesanan akibat perubahan stok konkuren'
      );
    }
    console.error('Failed to execute checkout batch in D1:', err);
    return errorResponse(c, 500, 'INTERNAL_ERROR', 'Gagal memproses transaksi di database');
  }

  // 5. CONSTRUCT RECEIPT & ASYNC OWNER AUDIT
  const publicReceipt: PublicReceiptData = {
    invoice_number: invoiceNumber,
    created_at: now,
    status: 'COMPLETED',
    order_type: payload.order_type ?? 'DINE_IN',
    payment_method: payload.payment_method,
    payment_reference: payload.payment_reference || null,
    subtotal_before_discount: subtotalAfterItemDiscounts,
    discount_amount: cartDiscountAmount,
    discount_id: appliedDiscountId,
    total_amount: totalAmount,
    cash_received: cashReceived,
    change_amount: changeAmount,
    customer_name_snapshot: payload.customer?.name || null,
    customer_phone_snapshot: payload.customer?.phone || null,
    customer_membership_snapshot: membershipSnapshot,
    cashier_name: cashierName,
    items: receiptItems,
  };

  const auditPayload = {
    ...publicReceipt,
    totalCostAmount,
    grossProfit: totalAmount - totalCostAmount,
  };

  const notificationProvider =
    c.get('notificationProvider') || getNotificationProvider(c.env);

  const backgroundTask = notificationProvider
    .sendOwnerAuditReceipt(auditPayload)
    .catch((err) => {
      console.error('Safe background audit notification error:', err);
    });

  if (c.executionCtx?.waitUntil) {
    c.executionCtx.waitUntil(backgroundTask);
  }

  return c.json(publicReceipt, 200);
});

/**
 * GET /api/transactions
 * Mengambil daftar riwayat transaksi kasir (hari ini / terbaru)
 */
transactionsRouter.get('/', async (c) => {
  const limitParam = c.req.query('limit');
  const limit = Math.min(100, Math.max(1, parseInt(limitParam || '50', 10) || 50));

  const rows = await c.env.DB
    .prepare(
      `SELECT t.id, t.invoice_number, t.created_at, t.status,
              COALESCE(t.order_type, 'DINE_IN') as order_type,
              t.payment_method,
              t.total_amount, t.cash_received, t.change_amount, t.voided_at,
              t.void_reason, t.void_approved_by,
              COALESCE(t.order_status, 'PROCESSING') as order_status,
              t.order_completed_at,
              COALESCE(u.name, 'Kasir') as cashier_name,
              t.customer_name_snapshot, t.customer_phone_snapshot,
              t.customer_membership_snapshot,
              (SELECT COUNT(*) FROM transaction_items WHERE transaction_id = t.id) as items_count,
              (SELECT GROUP_CONCAT(qty || 'x ' || product_name_snapshot, ' • ') FROM transaction_items WHERE transaction_id = t.id) as items_summary,
              (SELECT id FROM void_requests WHERE transaction_id = t.id AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1) as active_void_request_id,
              (SELECT expires_at FROM void_requests WHERE transaction_id = t.id AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1) as void_expires_at
       FROM transactions t
       LEFT JOIN users u ON u.id = t.cashier_id
       ORDER BY t.created_at DESC
       LIMIT ?`
    )
    .bind(limit)
    .all();

  return c.json({
    transactions: rows.results || [],
  });
});

/**
 * PATCH /api/transactions/:id/complete-order
 * Menyelesaikan pesanan (Kitchen / Bar Order Fulfillment)
 */
transactionsRouter.patch('/:id/complete-order', async (c) => {
  const transactionId = c.req.param('id');
  const now = Date.now();

  const tx = await c.env.DB
    .prepare('SELECT id, invoice_number, status, order_status, created_at FROM transactions WHERE id = ?')
    .bind(transactionId)
    .first<{ id: string; invoice_number: string; status: string; order_status: string; created_at: number }>();

  if (!tx) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Transaksi tidak ditemukan');
  }

  if (tx.status === 'VOIDED') {
    return errorResponse(c, 400, 'BAD_REQUEST', 'Tidak dapat menyelesaikan pesanan yang telah dibatalkan (void)');
  }

  await c.env.DB
    .prepare('UPDATE transactions SET order_status = ?, order_completed_at = ? WHERE id = ?')
    .bind('COMPLETED', now, transactionId)
    .run();

  const durationMinutes = Math.max(1, Math.round((now - tx.created_at) / 60000));

  return c.json({
    success: true,
    id: transactionId,
    invoice_number: tx.invoice_number,
    order_status: 'COMPLETED',
    order_completed_at: now,
    duration_minutes: durationMinutes,
  });
});
