import { Hono } from 'hono';
import {
  CreateExpenseSchema,
  generateUUIDv7,
  type ExpenseEntity,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { requireAuth, requireRole } from '../middleware/auth';
import { errorResponse } from '../utils/errors';
import { formatWibDateKey, parseDateRangeParams } from '../utils/dateRange';

export const expensesRouter = new Hono<AppContext>();

expensesRouter.use('*', requireAuth(), requireRole(['CASHIER', 'OWNER']));

/**
 * POST /api/expenses
 * Records an append-only, idempotent operational/shift expense from Cashier or Owner.
 */
expensesRouter.post('/', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = CreateExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data pengeluaran mendadak tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const data = parsed.data;

  // Idempotency Check (Hukum Invarian 6)
  const existing = await c.env.DB
    .prepare('SELECT * FROM expenses WHERE idempotency_key = ?')
    .bind(data.idempotency_key)
    .first<ExpenseEntity>();

  if (existing) {
    return c.json({ expense: existing }, 200);
  }

  const user = c.get('user')!;
  const now = Date.now();
  const expenseId = generateUUIDv7();

  await c.env.DB
    .prepare(
      `INSERT INTO expenses (
         id, idempotency_key, description, category, amount,
         payment_method, created_by, created_by_name_snapshot, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      expenseId,
      data.idempotency_key,
      data.description,
      data.category,
      data.amount,
      data.payment_method,
      user.id,
      user.name,
      now
    )
    .run();

  const created: ExpenseEntity = {
    id: expenseId,
    idempotency_key: data.idempotency_key,
    description: data.description,
    category: data.category,
    amount: data.amount,
    payment_method: data.payment_method,
    status: 'ACTIVE',
    created_by: user.id,
    created_by_name_snapshot: user.name,
    created_at: now,
  };

  return c.json({ expense: created }, 201);
});

/**
 * GET /api/expenses?from=&to=
 * Lists active (non-voided) recorded expenses within optional [from, to] time range.
 */
expensesRouter.get('/', async (c) => {
  const { from, to } = parseDateRangeParams(
    c.req.query('from'),
    c.req.query('to'),
    0,
    Date.now() + 86_400_000
  );

  const result = await c.env.DB
    .prepare(
      `SELECT id, idempotency_key, description, category, amount,
              payment_method, status, created_by, created_by_name_snapshot, created_at,
              voided_at, voided_by, voided_by_name_snapshot
       FROM expenses
       WHERE status = 'ACTIVE'
         AND created_at >= ?
         AND created_at <= ?
       ORDER BY created_at DESC`
    )
    .bind(from, to)
    .all<ExpenseEntity>();

  const expenses = result.results || [];
  const totalAmount = expenses.reduce((sum, item) => sum + item.amount, 0);

  return c.json({
    period: { from, to },
    total_amount: totalAmount,
    expenses,
  });
});

/**
 * POST /api/expenses/:id/void
 * Cancels (voids) an expense recorded today (same WIB day only), preserving append-only ledger integrity.
 */
expensesRouter.post('/:id/void', async (c) => {
  const expenseId = c.req.param('id');
  const existing = await c.env.DB
    .prepare('SELECT * FROM expenses WHERE id = ?')
    .bind(expenseId)
    .first<ExpenseEntity>();

  if (!existing) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Data belanja mendadak tidak ditemukan');
  }

  if (existing.status === 'VOIDED') {
    return c.json({ expense: existing }, 200);
  }

  const now = Date.now();
  if (formatWibDateKey(existing.created_at) !== formatWibDateKey(now)) {
    return errorResponse(
      c,
      403,
      'FORBIDDEN',
      'Hanya belanja yang dicatat pada hari ini yang dapat dibatalkan'
    );
  }

  const user = c.get('user')!;
  await c.env.DB
    .prepare(
      `UPDATE expenses
       SET status = 'VOIDED',
           voided_at = ?,
           voided_by = ?,
           voided_by_name_snapshot = ?
       WHERE id = ? AND status = 'ACTIVE'`
    )
    .bind(now, user.id, user.name, expenseId)
    .run();

  const updated: ExpenseEntity = {
    ...existing,
    status: 'VOIDED',
    voided_at: now,
    voided_by: user.id,
    voided_by_name_snapshot: user.name,
  };

  return c.json({ expense: updated }, 200);
});
