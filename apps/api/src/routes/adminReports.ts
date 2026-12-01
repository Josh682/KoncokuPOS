import { Hono } from 'hono';
import {
  AnalyticsFilterQuerySchema,
  PaymentMethodSchema,
  type AdminAnalyticsResponse,
  type AnalyticsExpensePieSlice,
  type AnalyticsLinePoint,
  type AnalyticsPieSlice,
  type ExpenseCategory,
  type PaymentMethod,
  type RawExportRow,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { errorResponse } from '../utils/errors';
import {
  buildAnalyticsTimeBuckets,
  buildAnalyticsTimeBucketsForRange,
  formatWibDateTime,
  parseDateRangeParams,
} from '../utils/dateRange';

export const adminReportsRouter = new Hono<AppContext>();

interface RawExportDbRow {
  created_at: number;
  sku_snapshot: string;
  product_name_snapshot: string;
  qty: number;
  subtotal: number;
  cost_price_snapshot: number;
  customer_name_snapshot: string | null;
  customer_membership_snapshot: string | null;
  invoice_number: string;
}

interface AnalyticsItemDbRow {
  created_at: number;
  product_id: string | null;
  sku_snapshot: string;
  product_name_snapshot: string;
  category_snapshot: string;
  qty: number;
  subtotal: number;
  cost_price_snapshot: number;
}

interface AnalyticsTxDbRow {
  created_at: number;
  total_amount: number;
  total_cost_amount: number;
}

interface AnalyticsExpenseDbRow {
  description: string;
  category: ExpenseCategory;
  created_at: number;
  amount: number;
}

/**
 * GET /api/admin/reports/raw-export?from=&to=
 * Returns 10-column raw completed sales rows formatted for Excel export in Owner Back-Office.
 */
adminReportsRouter.get('/reports/raw-export', async (c) => {
  const { from, to } = parseDateRangeParams(
    c.req.query('from'),
    c.req.query('to'),
    0,
    Date.now()
  );

  const result = await c.env.DB
    .prepare(
      `SELECT t.created_at,
              COALESCE(ti.sku_snapshot, 'UNKNOWN') as sku_snapshot,
              ti.product_name_snapshot,
              ti.qty,
              ti.subtotal,
              ti.cost_price_snapshot,
              t.customer_name_snapshot,
              t.customer_membership_snapshot,
              t.invoice_number
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.status = 'COMPLETED'
         AND t.created_at >= ?
         AND t.created_at <= ?
       ORDER BY t.created_at DESC, ti.id ASC`
    )
    .bind(from, to)
    .all<RawExportDbRow>();

  const rows: RawExportRow[] = (result.results || []).map((row) => {
    const hppAmount = Math.round(row.qty * row.cost_price_snapshot);
    const salesAmount = Math.round(row.subtotal);
    return {
      transaction_datetime: formatWibDateTime(row.created_at),
      sku: row.sku_snapshot,
      item_name: row.product_name_snapshot,
      qty: row.qty,
      sales_amount: salesAmount,
      hpp_amount: hppAmount,
      net_margin: salesAmount - hppAmount,
      customer_name: row.customer_name_snapshot || '-',
      membership_type: row.customer_membership_snapshot || '-',
      transaction_id: row.invoice_number,
    };
  });

  return c.json({
    period: { from, to },
    rows,
  });
});

/**
 * GET /api/admin/reports/analytics?period=WEEKLY&category=ALL&product_id=ALL
 * Returns unified Pie Chart (sales per item) and Line Chart (omzet, expenses, net_margin)
 * with Y-axis in IDR and X-axis bucketed by:
 * - WEEKLY (default): 1 point = 1 day (7 days)
 * - MONTHLY: 1 point = 1 week (4 weeks)
 * - YEARLY: 1 point = 1 month (12 months)
 */
adminReportsRouter.get('/reports/analytics', async (c) => {
  const parsed = AnalyticsFilterQuerySchema.safeParse({
    period: c.req.query('period') || undefined,
    category: c.req.query('category') || undefined,
    product_id: c.req.query('product_id') || c.req.query('productId') || undefined,
  });

  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Parameter filter analitik tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const filters = parsed.data;
  const nowParam = c.req.query('now');
  const referenceNow =
    nowParam && !Number.isNaN(Number(nowParam)) ? Number(nowParam) : Date.now();

  const paymentMethodParam = c.req.query('payment_method') || 'ALL';
  let paymentMethodFilter: PaymentMethod | 'ALL' = 'ALL';
  if (paymentMethodParam !== 'ALL') {
    const pmParsed = PaymentMethodSchema.safeParse(paymentMethodParam);
    if (!pmParsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        'Parameter payment_method tidak valid'
      );
    }
    paymentMethodFilter = pmParsed.data;
  }

  const rawFrom = c.req.query('from');
  const rawTo = c.req.query('to');
  const hasExplicitRange = Boolean(rawFrom && rawTo);
  const explicitRange = hasExplicitRange
    ? parseDateRangeParams(rawFrom, rawTo, 0, referenceNow)
    : null;

  const { x_unit, from, to, buckets } = explicitRange
    ? buildAnalyticsTimeBucketsForRange(filters.period, explicitRange.from, explicitRange.to)
    : buildAnalyticsTimeBuckets(filters.period, referenceNow);

  // Build item-level query for Pie Chart & filtered series
  const itemConditions = ["t.status = 'COMPLETED'", 't.created_at >= ?', 't.created_at <= ?'];
  const itemBindings: unknown[] = [from, to];

  if (filters.category !== 'ALL') {
    itemConditions.push('ti.category_snapshot = ?');
    itemBindings.push(filters.category);
  }
  if (filters.product_id !== 'ALL') {
    itemConditions.push('ti.product_id = ?');
    itemBindings.push(filters.product_id);
  }
  if (paymentMethodFilter !== 'ALL') {
    itemConditions.push('t.payment_method = ?');
    itemBindings.push(paymentMethodFilter);
  }

  const itemRowsResult = await c.env.DB
    .prepare(
      `SELECT t.created_at,
              ti.product_id,
              COALESCE(ti.sku_snapshot, 'CUSTOM') as sku_snapshot,
              ti.product_name_snapshot,
              ti.category_snapshot,
              ti.qty,
              ti.subtotal,
              ti.cost_price_snapshot
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE ${itemConditions.join(' AND ')}`
    )
    .bind(...itemBindings)
    .all<AnalyticsItemDbRow>();

  const itemRows = itemRowsResult.results || [];

  // Aggregate Pie Chart per item
  const pieMap = new Map<
    string,
    {
      key: string;
      product_id: string | null;
      sku: string;
      item_name: string;
      category: string;
      total_qty: number;
      sales_amount: number;
    }
  >();

  let totalPieSales = 0;
  for (const row of itemRows) {
    const baseName = row.product_name_snapshot;
    const key = row.product_id ?? `CUSTOM:${baseName}`;
    const sales = Math.round(row.subtotal);
    totalPieSales += sales;

    const existing = pieMap.get(key);
    if (existing) {
      existing.total_qty += row.qty;
      existing.sales_amount += sales;
    } else {
      pieMap.set(key, {
        key,
        product_id: row.product_id,
        sku: row.sku_snapshot,
        item_name: baseName,
        category: row.category_snapshot,
        total_qty: row.qty,
        sales_amount: sales,
      });
    }
  }

  const pieChart: AnalyticsPieSlice[] = Array.from(pieMap.values())
    .map((slice) => ({
      ...slice,
      percentage:
        totalPieSales > 0 ? Math.round((slice.sales_amount / totalPieSales) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.sales_amount - a.sales_amount);

  // Initialize Line Chart buckets
  const lineBuckets: Array<
    AnalyticsLinePoint & { cogs: number; op_expenses: number }
  > = buckets.map((b) => ({
    bucket_key: b.bucket_key,
    label: b.label,
    start_at: b.start_at,
    end_at: b.end_at,
    omzet: 0,
    expenses: 0,
    net_margin: 0,
    cogs: 0,
    op_expenses: 0,
  }));

  const findBucket = (ts: number) =>
    lineBuckets.find((b) => ts >= b.start_at && ts <= b.end_at);

  const isGlobalUnfiltered = filters.category === 'ALL' && filters.product_id === 'ALL';

  let totalOmzet = 0;
  let totalCogs = 0;
  let totalOperationalExpenses = 0;

  // Always fetch impromptu operational expenses for the period so the Belanja Dadakan Pie Chart
  // stays accurate regardless of menu category/product filters.
  const expenseConditions = ["status = 'ACTIVE'", 'created_at >= ?', 'created_at <= ?'];
  const expenseBindings: unknown[] = [from, to];
  if (paymentMethodFilter !== 'ALL') {
    expenseConditions.push('payment_method = ?');
    expenseBindings.push(paymentMethodFilter);
  }

  const expenseRowsResult = await c.env.DB
    .prepare(
      `SELECT description, category, created_at, amount
       FROM expenses
       WHERE ${expenseConditions.join(' AND ')}`
    )
    .bind(...expenseBindings)
    .all<AnalyticsExpenseDbRow>();

  const expenseRows = expenseRowsResult.results || [];

  const expensePieMap = new Map<
    string,
    {
      key: string;
      description: string;
      category: ExpenseCategory;
      count: number;
      total_amount: number;
    }
  >();

  let totalExpensePie = 0;
  for (const exp of expenseRows) {
    const label = exp.description.trim() || 'Belanja Dadakan';
    const key = `${exp.category}:${label.toLowerCase()}`;
    const amt = Math.round(exp.amount);
    totalExpensePie += amt;

    const existing = expensePieMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.total_amount += amt;
    } else {
      expensePieMap.set(key, {
        key,
        description: label,
        category: exp.category,
        count: 1,
        total_amount: amt,
      });
    }
  }

  const expensesPieChart: AnalyticsExpensePieSlice[] = Array.from(expensePieMap.values())
    .map((slice) => ({
      ...slice,
      percentage:
        totalExpensePie > 0 ? Math.round((slice.total_amount / totalExpensePie) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total_amount - a.total_amount);

  if (isGlobalUnfiltered) {
    // Use transaction headers so stacked cart discounts are reflected identically to /reports/summary
    const txConditions = ["status = 'COMPLETED'", 'created_at >= ?', 'created_at <= ?'];
    const txBindings: unknown[] = [from, to];
    if (paymentMethodFilter !== 'ALL') {
      txConditions.push('payment_method = ?');
      txBindings.push(paymentMethodFilter);
    }

    const txRowsResult = await c.env.DB
      .prepare(
        `SELECT created_at, total_amount, total_cost_amount
         FROM transactions
         WHERE ${txConditions.join(' AND ')}`
      )
      .bind(...txBindings)
      .all<AnalyticsTxDbRow>();

    for (const tx of txRowsResult.results || []) {
      const bucket = findBucket(tx.created_at);
      if (bucket) {
        bucket.omzet += tx.total_amount;
        bucket.cogs += tx.total_cost_amount;
      }
      totalOmzet += tx.total_amount;
      totalCogs += tx.total_cost_amount;
    }

    for (const exp of expenseRows) {
      const bucket = findBucket(exp.created_at);
      if (bucket) {
        bucket.op_expenses += exp.amount;
      }
      totalOperationalExpenses += exp.amount;
    }
  } else {
    // Category / Item filtered curve uses item-level net sales & item COGS
    for (const row of itemRows) {
      const sales = Math.round(row.subtotal);
      const hpp = Math.round(row.qty * row.cost_price_snapshot);
      const bucket = findBucket(row.created_at);
      if (bucket) {
        bucket.omzet += sales;
        bucket.cogs += hpp;
      }
      totalOmzet += sales;
      totalCogs += hpp;
    }
  }

  const lineChart: AnalyticsLinePoint[] = lineBuckets.map(
    ({ cogs, op_expenses, ...point }) => {
      const expenses = cogs + op_expenses;
      return {
        ...point,
        expenses,
        net_margin: point.omzet - expenses,
      };
    }
  );

  const totalExpenses = totalCogs + totalOperationalExpenses;

  const response: AdminAnalyticsResponse = {
    filters,
    axes: {
      x_unit,
      y_unit: 'IDR',
    },
    period_range: { from, to },
    pie_chart: pieChart,
    expenses_pie_chart: expensesPieChart,
    line_chart: lineChart,
    totals: {
      omzet: totalOmzet,
      cogs: totalCogs,
      operational_expenses: totalOperationalExpenses,
      expenses: totalExpenses,
      net_margin: totalOmzet - totalExpenses,
    },
  };

  return c.json(response);
});
