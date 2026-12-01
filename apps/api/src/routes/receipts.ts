import { Hono } from 'hono';
import type { AppContext } from '../types';
import { errorResponse } from '../utils/errors';
import { hydratePublicReceipt, type TransactionWithCashierRow } from '../utils/receipt';

export const receiptsRouter = new Hono<AppContext>();

receiptsRouter.get('/:invoice', async (c) => {
  const invoice = c.req.param('invoice');

  const tx = await c.env.DB
    .prepare(
      `SELECT t.*, u.name as cashier_name
       FROM transactions t
       LEFT JOIN users u ON u.id = t.cashier_id
       WHERE t.invoice_number = ?`
    )
    .bind(invoice)
    .first<TransactionWithCashierRow>();

  if (!tx) {
    return errorResponse(
      c,
      404,
      'NOT_FOUND',
      `Struk dengan nomor invoice '${invoice}' tidak ditemukan`,
      { invoice }
    );
  }

  const receipt = await hydratePublicReceipt(c.env.DB, tx, 'Kasir');
  return c.json(receipt, 200);
});
