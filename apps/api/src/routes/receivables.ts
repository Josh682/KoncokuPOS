import { Hono } from 'hono';
import {
  ReceivableFilterSchema,
  RecordReceivablePaymentSchema,
  UpdateDueDateSchema,
  compareReceivablePriority,
  computeReceivableStatus,
  computeReceivableSummary,
  formatRupiah,
  generateUUIDv7,
  getTodayWibDateString,
  matchesReceivableFilter,
  type DueDateLogEntity,
  type MembershipType,
  type OrderType,
  type PublicReceiptItem,
  type ReceivableDetailResponse,
  type ReceivableFilter,
  type ReceivableListItem,
  type ReceivablePaymentEntity,
  type ReceivablesListResponse,
  type TransactionStatus,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { requireAuth, requireRole } from '../middleware/auth';
import { errorResponse } from '../utils/errors';
import { expireStaleVoidRequests } from '../utils/voidExpiry';

async function buildPaymentReplayResponse(
  db: D1Database,
  payment: ReceivablePaymentEntity,
  todayWib: string
) {
  const txRow = await db
    .prepare(
      `SELECT t.total_amount, t.due_date,
              COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = t.id), 0) AS paid_amount
       FROM transactions t
       WHERE t.id = ?`
    )
    .bind(payment.transaction_id)
    .first<{ total_amount: number; due_date: string | null; paid_amount: number }>();

  const totalAmount = Math.round(txRow?.total_amount ?? payment.amount);
  const paidAmount = Math.round(txRow?.paid_amount ?? payment.amount);
  const statusInfo = computeReceivableStatus({
    totalAmount,
    paidAmount,
    dueDate: txRow?.due_date ?? null,
    todayWib,
  });

  return {
    payment,
    paid_amount: paidAmount,
    remaining_amount: statusInfo.remaining_amount,
    status_info: statusInfo,
  };
}

export const receivablesRouter = new Hono<AppContext>();

receivablesRouter.use('*', requireAuth(), requireRole(['CASHIER', 'OWNER']));

interface ReceivableDbRow {
  transaction_id: string;
  invoice_number: string;
  created_at: number;
  due_date: string | null;
  customer_id: string | null;
  customer_name_snapshot: string | null;
  customer_phone_snapshot: string | null;
  customer_membership_snapshot: MembershipType | null;
  cashier_name: string | null;
  total_amount: number;
  paid_amount: number;
  payment_count: number;
  last_payment_date: string | null;
  last_paid_at: number | null;
  order_type: OrderType | null;
  tx_status: TransactionStatus;
  subtotal_before_discount: number | null;
  discount_amount: number | null;
}

function mapRowToReceivableItem(row: ReceivableDbRow, todayWib: string): ReceivableListItem {
  const totalAmount = Math.round(row.total_amount);
  const paidAmount = Math.round(row.paid_amount || 0);
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const statusInfo = computeReceivableStatus({
    totalAmount,
    paidAmount,
    dueDate: row.due_date,
    todayWib,
  });

  return {
    transaction_id: row.transaction_id,
    invoice_number: row.invoice_number,
    created_at: row.created_at,
    due_date: row.due_date,
    customer_id: row.customer_id,
    customer_name: row.customer_name_snapshot?.trim() || 'Pelanggan Tempo',
    customer_phone: row.customer_phone_snapshot,
    customer_membership: row.customer_membership_snapshot ?? null,
    cashier_name: row.cashier_name || 'Kasir',
    total_amount: totalAmount,
    paid_amount: paidAmount,
    remaining_amount: remainingAmount,
    payment_count: Number(row.payment_count || 0),
    last_payment_date: row.last_payment_date || null,
    last_paid_at: row.last_paid_at || null,
    status_info: statusInfo,
  };
}

/**
 * GET /api/receivables?filter=ALL&search=
 * Lists TEMPO invoices with aggregated paid/remaining amounts, automatic statuses,
 * priority sorting, quick filters, and 3 automatic summary cards.
 */
receivablesRouter.get('/', async (c) => {
  const rawFilter = c.req.query('filter') || 'ALL';
  const filterParsed = ReceivableFilterSchema.safeParse(rawFilter);
  if (!filterParsed.success) {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Filter daftar piutang tidak valid');
  }
  const filter: ReceivableFilter = filterParsed.data;
  const search = (c.req.query('search') || '').trim().toLowerCase();
  const todayWib = getTodayWibDateString();

  const rowsResult = await c.env.DB
    .prepare(
      `SELECT t.id AS transaction_id,
              t.invoice_number,
              t.created_at,
              t.due_date,
              t.customer_id,
              t.customer_name_snapshot,
              t.customer_phone_snapshot,
              t.customer_membership_snapshot,
              COALESCE(u.name, 'Kasir') AS cashier_name,
              t.total_amount,
              t.status AS tx_status,
              t.order_type,
              t.subtotal_before_discount,
              t.discount_amount,
              COALESCE(SUM(rp.amount), 0) AS paid_amount,
              COUNT(rp.id) AS payment_count,
              MAX(rp.payment_date) AS last_payment_date,
              MAX(rp.created_at) AS last_paid_at
       FROM transactions t
       LEFT JOIN users u ON u.id = t.cashier_id
       LEFT JOIN receivable_payments rp ON rp.transaction_id = t.id
       WHERE t.payment_method = 'TEMPO'
         AND t.status != 'VOIDED'
       GROUP BY t.id`
    )
    .all<ReceivableDbRow>();

  const allItems = (rowsResult.results || []).map((row) =>
    mapRowToReceivableItem(row, todayWib)
  );

  // Summary cards always reflect all unpaid TEMPO invoices before view filters
  const summary = computeReceivableSummary(allItems);

  const filtered = allItems.filter((item) => {
    if (!matchesReceivableFilter(item.status_info, filter)) return false;
    if (!search) return true;
    return (
      item.customer_name.toLowerCase().includes(search) ||
      item.invoice_number.toLowerCase().includes(search) ||
      (item.customer_phone || '').toLowerCase().includes(search)
    );
  });

  if (filter === 'PAID') {
    filtered.sort(
      (a, b) => (b.last_paid_at ?? b.created_at) - (a.last_paid_at ?? a.created_at)
    );
  } else {
    filtered.sort(compareReceivablePriority);
  }

  const response: ReceivablesListResponse = {
    today_wib: todayWib,
    summary,
    items: filtered,
  };

  return c.json(response);
});

/**
 * GET /api/receivables/:id
 * Returns full invoice items (no HPP), payment history, and due date audit logs.
 */
receivablesRouter.get('/:id', async (c) => {
  const transactionId = c.req.param('id');
  const todayWib = getTodayWibDateString();

  const row = await c.env.DB
    .prepare(
      `SELECT t.id AS transaction_id,
              t.invoice_number,
              t.created_at,
              t.due_date,
              t.customer_id,
              t.customer_name_snapshot,
              t.customer_phone_snapshot,
              t.customer_membership_snapshot,
              COALESCE(u.name, 'Kasir') AS cashier_name,
              t.total_amount,
              t.status AS tx_status,
              COALESCE(t.order_type, 'DINE_IN') AS order_type,
              t.subtotal_before_discount,
              t.discount_amount,
              COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = t.id), 0) AS paid_amount,
              (SELECT COUNT(*) FROM receivable_payments WHERE transaction_id = t.id) AS payment_count,
              (SELECT MAX(payment_date) FROM receivable_payments WHERE transaction_id = t.id) AS last_payment_date,
              (SELECT MAX(created_at) FROM receivable_payments WHERE transaction_id = t.id) AS last_paid_at
       FROM transactions t
       LEFT JOIN users u ON u.id = t.cashier_id
       WHERE t.id = ? AND t.payment_method = 'TEMPO'`
    )
    .bind(transactionId)
    .first<ReceivableDbRow>();

  if (!row) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Nota piutang tidak ditemukan');
  }

  const [itemsRes, paymentsRes, logsRes] = await Promise.all([
    c.env.DB
      .prepare(
        `SELECT product_id, sku_snapshot, is_custom_item, product_name_snapshot,
                category_snapshot, qty, base_price_snapshot, discount_amount_snapshot,
                sell_price_snapshot, subtotal
         FROM transaction_items
         WHERE transaction_id = ?`
      )
      .bind(transactionId)
      .all<PublicReceiptItem>(),
    c.env.DB
      .prepare(
        `SELECT id, transaction_id, idempotency_key, amount, payment_date,
                payment_method, notes, created_by, created_by_name_snapshot, created_at
         FROM receivable_payments
         WHERE transaction_id = ?
         ORDER BY payment_date ASC, created_at ASC`
      )
      .bind(transactionId)
      .all<ReceivablePaymentEntity>(),
    c.env.DB
      .prepare(
        `SELECT id, transaction_id, old_due_date, new_due_date, reason,
                changed_by, changed_by_name_snapshot, changed_at
         FROM due_date_logs
         WHERE transaction_id = ?
         ORDER BY changed_at DESC`
      )
      .bind(transactionId)
      .all<DueDateLogEntity>(),
  ]);

  const detail: ReceivableDetailResponse = {
    today_wib: todayWib,
    receivable: mapRowToReceivableItem(row, todayWib),
    order_type: row.order_type || 'DINE_IN',
    tx_status: row.tx_status,
    subtotal_before_discount: row.subtotal_before_discount ?? row.total_amount,
    discount_amount: row.discount_amount ?? 0,
    items: itemsRes.results || [],
    payments: paymentsRes.results || [],
    due_date_logs: logsRes.results || [],
  };

  return c.json(detail);
});

/**
 * POST /api/receivables/:id/payments
 * Records an append-only, idempotent full or partial receivable payment.
 * Rejects overpayments with exact remaining balance message.
 */
receivablesRouter.post('/:id/payments', async (c) => {
  const transactionId = c.req.param('id');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = RecordReceivablePaymentSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data pembayaran piutang tidak valid',
      parsed.error.flatten().fieldErrors as unknown as Record<string, unknown>
    );
  }

  const input = parsed.data;
  const user = c.get('user')!;
  const todayWib = getTodayWibDateString();

  // 1. Idempotency replay check
  const existingPayment = await c.env.DB
    .prepare('SELECT * FROM receivable_payments WHERE idempotency_key = ?')
    .bind(input.idempotency_key)
    .first<ReceivablePaymentEntity>();

  if (existingPayment) {
    return c.json(await buildPaymentReplayResponse(c.env.DB, existingPayment, todayWib));
  }

  // 2. Verify target TEMPO invoice and remaining balance
  await expireStaleVoidRequests(c.env.DB);

  const tx = await c.env.DB
    .prepare(
      `SELECT id, invoice_number, payment_method, status, total_amount, due_date,
              COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = transactions.id), 0) AS paid_amount
       FROM transactions
       WHERE id = ?`
    )
    .bind(transactionId)
    .first<{
      id: string;
      invoice_number: string;
      payment_method: string;
      status: TransactionStatus;
      total_amount: number;
      due_date: string | null;
      paid_amount: number;
    }>();

  if (!tx || tx.payment_method !== 'TEMPO') {
    return errorResponse(c, 404, 'NOT_FOUND', 'Nota piutang tidak ditemukan');
  }

  if (tx.status === 'VOIDED' || tx.status === 'VOID_PENDING') {
    return errorResponse(
      c,
      409,
      tx.status === 'VOID_PENDING' ? 'RECEIVABLE_VOID_PENDING' : 'RECEIVABLE_VOIDED',
      tx.status === 'VOID_PENDING'
        ? `Nota ${tx.invoice_number} sedang dalam proses pembatalan (VOID_PENDING)`
        : `Nota ${tx.invoice_number} sudah dibatalkan (VOIDED) dan tidak dapat dibayar`
    );
  }

  const totalAmount = Math.round(tx.total_amount);
  const currentPaid = Math.round(tx.paid_amount || 0);
  const remaining = Math.max(0, totalAmount - currentPaid);

  if (remaining === 0) {
    return errorResponse(
      c,
      409,
      'ALREADY_PAID',
      `Nota ${tx.invoice_number} sudah lunas (sisa tagihan Rp 0)`
    );
  }

  if (input.amount > remaining) {
    return errorResponse(
      c,
      400,
      'PAYMENT_EXCEEDS_REMAINING',
      `Jumlah pembayaran melebihi sisa tagihan ${formatRupiah(remaining)}`,
      { remaining_amount: remaining, attempted_amount: input.amount }
    );
  }

  const now = Date.now();
  const paymentId = generateUUIDv7();
  const paymentRecord: ReceivablePaymentEntity = {
    id: paymentId,
    transaction_id: transactionId,
    idempotency_key: input.idempotency_key,
    amount: input.amount,
    payment_date: input.payment_date,
    payment_method: input.payment_method,
    notes: input.notes?.trim() || null,
    created_by: user.id,
    created_by_name_snapshot: user.name || user.username || 'Kasir',
    created_at: now,
  };

  try {
    await c.env.DB
      .prepare(
        `INSERT INTO receivable_payments (
           id, transaction_id, idempotency_key, amount, payment_date,
           payment_method, notes, created_by, created_by_name_snapshot, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        paymentRecord.id,
        paymentRecord.transaction_id,
        paymentRecord.idempotency_key,
        paymentRecord.amount,
        paymentRecord.payment_date,
        paymentRecord.payment_method,
        paymentRecord.notes,
        paymentRecord.created_by,
        paymentRecord.created_by_name_snapshot,
        paymentRecord.created_at
      )
      .run();
  } catch (err: unknown) {
    const msg = (err as Error)?.message || '';
    if (msg.includes('UNIQUE constraint failed') && msg.includes('idempotency_key')) {
      const winnerPayment = await c.env.DB
        .prepare('SELECT * FROM receivable_payments WHERE idempotency_key = ?')
        .bind(input.idempotency_key)
        .first<ReceivablePaymentEntity>();
      if (winnerPayment) {
        return c.json(await buildPaymentReplayResponse(c.env.DB, winnerPayment, todayWib));
      }
    }
    if (msg.includes('RECEIVABLE_VOIDED')) {
      const currentTx = await c.env.DB
        .prepare('SELECT status FROM transactions WHERE id = ?')
        .bind(transactionId)
        .first<{ status: TransactionStatus }>();
      const isPending = currentTx?.status === 'VOID_PENDING';
      return errorResponse(
        c,
        409,
        isPending ? 'RECEIVABLE_VOID_PENDING' : 'RECEIVABLE_VOIDED',
        isPending
          ? `Nota ${tx.invoice_number} sedang dalam proses pembatalan (VOID_PENDING)`
          : `Nota ${tx.invoice_number} sudah dibatalkan (VOIDED) dan tidak dapat dibayar`
      );
    }
    if (msg.includes('PAYMENT_EXCEEDS_REMAINING')) {
      const freshPaidRow = await c.env.DB
        .prepare(
          'SELECT COALESCE(SUM(amount), 0) AS paid_amount FROM receivable_payments WHERE transaction_id = ?'
        )
        .bind(transactionId)
        .first<{ paid_amount: number }>();
      const freshRemaining = Math.max(0, totalAmount - Math.round(freshPaidRow?.paid_amount ?? 0));
      return errorResponse(
        c,
        400,
        'PAYMENT_EXCEEDS_REMAINING',
        `Jumlah pembayaran melebihi sisa tagihan ${formatRupiah(freshRemaining)}`,
        { remaining_amount: freshRemaining, attempted_amount: input.amount }
      );
    }
    throw err;
  }

  const paidSumRow = await c.env.DB
    .prepare(
      'SELECT COALESCE(SUM(amount), 0) AS paid_amount FROM receivable_payments WHERE transaction_id = ?'
    )
    .bind(transactionId)
    .first<{ paid_amount: number }>();
  const newPaid = Math.round(paidSumRow?.paid_amount ?? currentPaid + input.amount);
  const statusInfo = computeReceivableStatus({
    totalAmount,
    paidAmount: newPaid,
    dueDate: tx.due_date,
    todayWib,
  });

  return c.json(
    {
      payment: paymentRecord,
      paid_amount: newPaid,
      remaining_amount: statusInfo.remaining_amount,
      status_info: statusInfo,
    },
    201
  );
});

/**
 * PATCH /api/receivables/:id/due-date
 * Updates a TEMPO invoice due_date and records an immutable audit log entry.
 */
receivablesRouter.patch('/:id/due-date', async (c) => {
  const transactionId = c.req.param('id');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = UpdateDueDateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Tanggal jatuh tempo baru tidak valid',
      parsed.error.flatten().fieldErrors as unknown as Record<string, unknown>
    );
  }

  await expireStaleVoidRequests(c.env.DB);

  const tx = await c.env.DB
    .prepare(
      `SELECT id, payment_method, status, total_amount, due_date,
              COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = transactions.id), 0) AS paid_amount
       FROM transactions
       WHERE id = ?`
    )
    .bind(transactionId)
    .first<{
      id: string;
      payment_method: string;
      status: TransactionStatus;
      total_amount: number;
      due_date: string | null;
      paid_amount: number;
    }>();

  if (!tx || tx.payment_method !== 'TEMPO') {
    return errorResponse(c, 404, 'NOT_FOUND', 'Nota piutang tidak ditemukan');
  }

  if (tx.status === 'VOIDED' || tx.status === 'VOID_PENDING') {
    return errorResponse(
      c,
      409,
      tx.status === 'VOID_PENDING' ? 'RECEIVABLE_VOID_PENDING' : 'RECEIVABLE_VOIDED',
      'Nota yang sudah dibatalkan atau sedang proses void tidak dapat diubah tanggal jatuh temponya'
    );
  }

  const user = c.get('user')!;
  const now = Date.now();
  const logEntry: DueDateLogEntity = {
    id: generateUUIDv7(),
    transaction_id: transactionId,
    old_due_date: tx.due_date,
    new_due_date: parsed.data.due_date,
    reason: parsed.data.reason?.trim() || null,
    changed_by: user.id,
    changed_by_name_snapshot: user.name || user.username || 'Kasir',
    changed_at: now,
  };

  const batchResults = await c.env.DB.batch([
    c.env.DB
      .prepare(
        `INSERT INTO due_date_logs (
           id, transaction_id, old_due_date, new_due_date, reason,
           changed_by, changed_by_name_snapshot, changed_at
         )
         SELECT ?, id, due_date, ?, ?, ?, ?, ?
         FROM transactions
         WHERE id = ? AND payment_method = 'TEMPO' AND status = 'COMPLETED'`
      )
      .bind(
        logEntry.id,
        logEntry.new_due_date,
        logEntry.reason,
        logEntry.changed_by,
        logEntry.changed_by_name_snapshot,
        logEntry.changed_at,
        transactionId
      ),
    c.env.DB
      .prepare(
        `UPDATE transactions
         SET due_date = ?
         WHERE id = ? AND payment_method = 'TEMPO' AND status = 'COMPLETED'`
      )
      .bind(logEntry.new_due_date, transactionId),
  ]);

  if ((batchResults[1]?.meta?.changes ?? 0) === 0) {
    const latestTx = await c.env.DB
      .prepare('SELECT status FROM transactions WHERE id = ?')
      .bind(transactionId)
      .first<{ status: TransactionStatus }>();
    const isPending = latestTx?.status === 'VOID_PENDING';
    return errorResponse(
      c,
      latestTx ? 409 : 404,
      !latestTx ? 'NOT_FOUND' : isPending ? 'RECEIVABLE_VOID_PENDING' : 'RECEIVABLE_VOIDED',
      !latestTx
        ? 'Nota piutang tidak ditemukan'
        : 'Nota yang sudah dibatalkan atau sedang proses void tidak dapat diubah tanggal jatuh temponya'
    );
  }

  const statusInfo = computeReceivableStatus({
    totalAmount: tx.total_amount,
    paidAmount: tx.paid_amount || 0,
    dueDate: logEntry.new_due_date,
    todayWib: getTodayWibDateString(),
  });

  return c.json({
    due_date: logEntry.new_due_date,
    status_info: statusInfo,
    log: logEntry,
  });
});
