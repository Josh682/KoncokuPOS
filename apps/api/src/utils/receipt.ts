import type { PublicReceiptData, PublicReceiptItemData, TransactionEntity } from '@koncoku/shared';

export type TransactionWithCashierRow = TransactionEntity & { cashier_name?: string };

/**
 * Hydrates a PublicReceiptData DTO (strictly excluding HPP / cost_price) from a transaction header row.
 */
export async function hydratePublicReceipt(
  db: D1Database,
  tx: TransactionWithCashierRow,
  fallbackCashierName = 'Kasir'
): Promise<PublicReceiptData> {
  const [items, paidRow] = await Promise.all([
    db
      .prepare(
        `SELECT product_id, sku_snapshot, is_custom_item, product_name_snapshot,
                category_snapshot, qty, base_price_snapshot, discount_amount_snapshot,
                sell_price_snapshot, subtotal
         FROM transaction_items
         WHERE transaction_id = ?`
      )
      .bind(tx.id)
      .all<PublicReceiptItemData>(),
    tx.payment_method === 'TEMPO'
      ? db
          .prepare(
            'SELECT COALESCE(SUM(amount), 0) AS paid_amount FROM receivable_payments WHERE transaction_id = ?'
          )
          .bind(tx.id)
          .first<{ paid_amount: number }>()
      : Promise.resolve(null),
  ]);

  const paidAmount =
    tx.payment_method === 'TEMPO' ? Math.round(paidRow?.paid_amount ?? 0) : tx.total_amount;
  const remainingAmount = Math.max(0, tx.total_amount - paidAmount);

  return {
    invoice_number: tx.invoice_number,
    created_at: tx.created_at,
    status: tx.status,
    order_type: tx.order_type || 'DINE_IN',
    payment_method: tx.payment_method,
    payment_reference: tx.payment_reference,
    due_date: tx.due_date ?? null,
    paid_amount: paidAmount,
    remaining_amount: remainingAmount,
    subtotal_before_discount: tx.subtotal_before_discount ?? tx.total_amount,
    discount_amount: tx.discount_amount ?? 0,
    discount_id: tx.discount_id ?? null,
    total_amount: tx.total_amount,
    cash_received: tx.cash_received,
    change_amount: tx.change_amount,
    customer_name_snapshot: tx.customer_name_snapshot,
    customer_phone_snapshot: tx.customer_phone_snapshot,
    customer_membership_snapshot: tx.customer_membership_snapshot ?? null,
    cashier_name: tx.cashier_name || fallbackCashierName,
    items: items.results || [],
  };
}
