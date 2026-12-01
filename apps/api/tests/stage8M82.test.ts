/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { createAuthToken } from '../src/middleware/auth';
import { generateUUIDv7 } from '@koncoku/shared';
import type { Env } from '../src/types';
import {
  buildAnalyticsTimeBucketsForRange,
  DAY_MS,
  parseDateRangeParams,
  WIB_OFFSET_MS,
} from '../src/utils/dateRange';

describe('Stage 8 (M8.2) — Expenses, Bulk Import Menu, CRM 2-Membership, Raw Export & Analytics', () => {
  let testDb: TestD1Database;
  let env: Env;
  let executionCtx: ExecutionContext;
  let ownerToken: string;
  let cashierToken: string;

  const espressoId = '01931000-0000-7000-8000-000000000010'; // COFFEE, sell 18000, cost 5000
  const latteId = '01931000-0000-7000-8000-000000000011'; // COFFEE, sell 28000, cost 9000
  const beansId = '01931000-0000-7000-8000-000000000050'; // ROASTED_BEANS, sell 95000, cost 55000

  beforeEach(async () => {
    testDb = createTestDb();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_1234567890',
      NOTIFICATION_PROVIDER: 'mock',
      ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST: 'false',
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };

    ownerToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000001',
        username: 'owner',
        name: 'Owner Koncoku',
        role: 'OWNER',
      },
      env.SYSTEM_SECRET
    );
    cashierToken = await createAuthToken(
      {
        id: '01931000-0000-7000-8000-000000000002',
        username: 'kasir',
        name: 'Kasir Utama',
        role: 'CASHIER',
      },
      env.SYSTEM_SECRET
    );
  });

  const request = (path: string, options: RequestInit = {}) =>
    app.fetch(new Request(`http://localhost${path}`, options), env, executionCtx);

  it('records ad-hoc expenses idempotently for Cashier & Owner and reflects them in /reports/summary', async () => {
    const idempKey = generateUUIDv7();
    const res1 = await request('/api/expenses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: idempKey,
        description: 'Beli 2 Galon Air Mineral',
        category: 'SUPPLIES',
        amount: 40000,
        payment_method: 'CASH',
      }),
    });
    expect(res1.status).toBe(201);
    const created = (await res1.json()) as any;
    expect(created.expense.amount).toBe(40000);

    // Replay same idempotency_key returns 200 without duplicating row
    const resReplay = await request('/api/expenses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: idempKey,
        description: 'Beli 2 Galon Air Mineral',
        category: 'SUPPLIES',
        amount: 40000,
        payment_method: 'CASH',
      }),
    });
    expect(resReplay.status).toBe(200);

    // Owner records another expense
    const resOwner = await request('/api/expenses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        description: 'Beli Es Batu Kristal',
        amount: 25000,
      }),
    });
    expect(resOwner.status).toBe(201);

    const listRes = await request('/api/expenses', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as any;
    expect(listBody.expenses).toHaveLength(2);
    expect(listBody.total_amount).toBe(65000);

    // Create 1 transaction (95.000 omzet, 55.000 HPP -> 40.000 gross_profit)
    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '1111',
        items: [{ product_id: beansId, qty: 1 }],
      }),
    });
    expect(txRes.status).toBe(200);

    const summaryRes = await request('/api/admin/reports/summary', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as any;
    expect(summary.total_omzet).toBe(95000);
    expect(summary.total_cost).toBe(55000);
    expect(summary.gross_profit).toBe(40000);
    expect(summary.total_expenses).toBe(65000);
    expect(summary.net_margin).toBe(-25000); // 40.000 - 65.000

    // Void today's expense (25.000) -> excluded from /api/expenses and /reports/summary
    const createdOwner = (await resOwner.json()) as any;
    const voidRes = await request(`/api/expenses/${createdOwner.expense.id}/void`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(voidRes.status).toBe(200);
    const voidBody = (await voidRes.json()) as any;
    expect(voidBody.expense.status).toBe('VOIDED');

    const listAfterVoidRes = await request('/api/expenses', {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    const listAfterVoidBody = (await listAfterVoidRes.json()) as any;
    expect(listAfterVoidBody.expenses).toHaveLength(1);
    expect(listAfterVoidBody.total_amount).toBe(40000);

    const summaryAfterVoidRes = await request('/api/admin/reports/summary', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const summaryAfterVoid = (await summaryAfterVoidRes.json()) as any;
    expect(summaryAfterVoid.total_expenses).toBe(40000);
    expect(summaryAfterVoid.net_margin).toBe(0); // 40.000 - 40.000

    // Previous-day expense cannot be voided (403 FORBIDDEN)
    const yesterdayId = generateUUIDv7();
    const twoDaysAgoMs = Date.now() - 2 * 24 * 60 * 60 * 1000;
    await env.DB.prepare(
      `INSERT INTO expenses (
         id, idempotency_key, description, category, amount,
         payment_method, created_by, created_by_name_snapshot, created_at
       ) VALUES (?, ?, ?, 'OPERATIONAL', 15000, 'CASH', '01931000-0000-7000-8000-000000000002', 'Kasir Utama', ?)`
    )
      .bind(yesterdayId, generateUUIDv7(), 'Belanja Kemarin', twoDaysAgoMs)
      .run();

    const voidOldRes = await request(`/api/expenses/${yesterdayId}/void`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(voidOldRes.status).toBe(403);
  });

  it('bulk-imports menu items atomically (upsert by SKU, bumps catalog_version, rejects bad Excel rows)', async () => {
    const versionBefore = Number(
      (
        testDb.sqlite
          .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
          .get() as { meta_value: string }
      ).meta_value
    );

    const res = await request('/api/admin/products/bulk-import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [
          {
            // Existing SKU COF-ESP-01 -> updates HPP and mandatory sell_price
            sku: 'COF-ESP-01',
            name: 'Espresso Single Shot Premium',
            category: 'COFFEE',
            inventory_type: 'AVAILABILITY_ONLY',
            cost_price: 6000,
            sell_price: 20000,
          },
          {
            // Brand new SKU with mandatory sell_price and inventory_type + uploaded photo URL
            sku: 'BNS-TORAJA-500G',
            name: 'Roasted Beans Toraja 500g',
            category: 'ROASTED_BEANS',
            inventory_type: 'TRACKED_STOCK',
            cost_price: 120000,
            sell_price: 185000,
            image_url: '/api/admin/images/products/toraja-500g.webp',
          },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.imported_count).toBe(2);
    expect(body.created_count).toBe(1);
    expect(body.updated_count).toBe(1);

    const updatedEspresso = testDb.sqlite
      .prepare('SELECT name, cost_price, sell_price FROM products WHERE sku = ?')
      .get('COF-ESP-01') as any;
    expect(updatedEspresso.name).toBe('Espresso Single Shot Premium');
    expect(updatedEspresso.cost_price).toBe(6000);
    expect(updatedEspresso.sell_price).toBe(20000);

    const createdToraja = testDb.sqlite
      .prepare('SELECT name, cost_price, sell_price, image_url FROM products WHERE sku = ?')
      .get('BNS-TORAJA-500G') as any;
    expect(createdToraja.cost_price).toBe(120000);
    expect(createdToraja.sell_price).toBe(185000);
    expect(createdToraja.image_url).toBe('/api/admin/images/products/toraja-500g.webp');

    // Follow-up bulk import without image_url MUST preserve existing product's image_url
    const preserveImgRes = await request('/api/admin/products/bulk-import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [
          {
            sku: 'BNS-TORAJA-500G',
            name: 'Roasted Beans Toraja 500g Reserve',
            category: 'ROASTED_BEANS',
            inventory_type: 'TRACKED_STOCK',
            cost_price: 125000,
            sell_price: 195000,
          },
        ],
      }),
    });
    expect(preserveImgRes.status).toBe(200);
    const preservedToraja = testDb.sqlite
      .prepare('SELECT name, sell_price, image_url FROM products WHERE sku = ?')
      .get('BNS-TORAJA-500G') as any;
    expect(preservedToraja.name).toBe('Roasted Beans Toraja 500g Reserve');
    expect(preservedToraja.sell_price).toBe(195000);
    expect(preservedToraja.image_url).toBe('/api/admin/images/products/toraja-500g.webp');

    const versionAfter = Number(
      (
        testDb.sqlite
          .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
          .get() as { meta_value: string }
      ).meta_value
    );
    expect(versionAfter).toBe(versionBefore + 2);

    // Invalid Excel row (bad category) returns 400 INVALID_EXCEL_ROW
    const badRes = await request('/api/admin/products/bulk-import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [
          {
            sku: 'BAD-01',
            name: 'Invalid Category Item',
            category: 'INVALID_CAT',
            inventory_type: 'TRACKED_STOCK',
            cost_price: 10000,
            sell_price: 15000,
          },
        ],
      }),
    });
    expect(badRes.status).toBe(400);

    // Missing mandatory sell_price returns 400 INVALID_EXCEL_ROW
    const missingSellPriceRes = await request('/api/admin/products/bulk-import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [
          {
            sku: 'BAD-02',
            name: 'Missing Sell Price',
            category: 'COFFEE',
            inventory_type: 'AVAILABILITY_ONLY',
            cost_price: 10000,
          },
        ],
      }),
    });
    expect(missingSellPriceRes.status).toBe(400);
    expect(((await badRes.json()) as any).error.code).toBe('INVALID_EXCEL_ROW');
  });

  it('separates Konco & Kompeni customers sorted by total_spent DESC on GET /api/admin/customers', async () => {
    const now = Date.now();
    testDb.sqlite
      .prepare(
        `INSERT INTO customers (id, phone, name, membership_type, visit_count, total_spent, last_visit_at, created_at)
         VALUES
           ('c1', '628111111111', 'Konco Kecil', 'KONCO', 1, 25000, ?, ?),
           ('c2', '628222222222', 'Konco Sultan', 'KONCO', 5, 250000, ?, ?),
           ('c3', '628333333333', 'Kompeni Cafe A', 'KOMPENI', 2, 180000, ?, ?),
           ('c4', '628444444444', 'Kompeni Roastery B', 'KOMPENI', 8, 950000, ?, ?)`
      )
      .run(now, now, now, now, now, now, now, now);

    const res = await request('/api/admin/customers', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;

    expect(data.konco.map((c: any) => c.name)).toEqual(['Konco Sultan', 'Konco Kecil']);
    expect(data.kompeni.map((c: any) => c.name)).toEqual(['Kompeni Roastery B', 'Kompeni Cafe A']);
  });

  it('exports 10-column raw sales rows excluding VOIDED transactions', async () => {
    // 1. Completed transaction with catalog item + custom item
    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '4455',
        customer: { name: 'Roastery Mitra', phone: '081900001111', membership_type: 'KOMPENI' },
        items: [
          { product_id: latteId, qty: 2 }, // 56000 sales, 18000 HPP -> 38000 net_margin
          { is_custom_item: true, custom_name: 'Kirim Kurir Khusus', custom_price: 15000, qty: 1 },
        ],
      }),
    });
    expect(txRes.status).toBe(200);
    const receipt = (await txRes.json()) as any;

    // 2. Insert a VOIDED transaction that must be excluded
    const voidTxId = generateUUIDv7();
    const now = Date.now();
    testDb.sqlite
      .prepare(
        `INSERT INTO transactions (
           id, idempotency_key, invoice_number, cashier_id, payment_method,
           subtotal_before_discount, total_amount, total_cost_amount, status, voided_at, created_at
         ) VALUES (?, ?, 'KCK-VOID-999', '01931000-0000-7000-8000-000000000002', 'CASH',
                   50000, 50000, 20000, 'VOIDED', ?, ?)`
      )
      .run(voidTxId, generateUUIDv7(), now, now);
    testDb.sqlite
      .prepare(
        `INSERT INTO transaction_items (
           id, transaction_id, product_id, sku_snapshot, is_custom_item,
           product_name_snapshot, category_snapshot, qty,
           base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal
         ) VALUES (?, ?, ?, 'COF-ESP-01', 0, 'Espresso', 'COFFEE', 1, 18000, 0, 18000, 5000, 18000)`
      )
      .run(generateUUIDv7(), voidTxId, espressoId);

    const exportRes = await request('/api/admin/reports/raw-export', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(exportRes.status).toBe(200);
    const exportData = (await exportRes.json()) as any;
    expect(exportData.rows).toHaveLength(2);

    const rowLatte = exportData.rows[0];
    expect(rowLatte).toMatchObject({
      sku: 'COF-LAT-01',
      item_name: 'Caffe Latte',
      qty: 2,
      sales_amount: 56000,
      hpp_amount: 18000,
      net_margin: 38000,
      customer_name: 'Roastery Mitra',
      membership_type: 'KOMPENI',
      transaction_id: receipt.invoice_number,
    });
    expect(rowLatte.transaction_datetime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

    const rowCustom = exportData.rows[1];
    expect(rowCustom.sku).toBe('CUSTOM');
    expect(rowCustom.hpp_amount).toBe(0);
    expect(rowCustom.net_margin).toBe(15000);
  });

  it('serves unified analytics with WEEKLY (day), MONTHLY (week), YEARLY (month) buckets and category/product filters', async () => {
    const fixedNow = Date.UTC(2026, 10, 15, 5, 0, 0, 0); // 2026-11-15 12:00:00 WIB
    const dayMs = 24 * 60 * 60 * 1000;

    // Seed 2 COMPLETED transactions across different weeks and categories:
    // Tx A: today (within WEEKLY & MONTHLY W4 & YEARLY) - Coffee Latte (28000, HPP 9000)
    const txA = generateUUIDv7();
    testDb.sqlite
      .prepare(
        `INSERT INTO transactions (
           id, idempotency_key, invoice_number, cashier_id, payment_method,
           subtotal_before_discount, total_amount, total_cost_amount, status, created_at
         ) VALUES (?, ?, 'KCK-ANL-001', '01931000-0000-7000-8000-000000000002', 'CASH',
                   28000, 28000, 9000, 'COMPLETED', ?)`
      )
      .run(txA, generateUUIDv7(), fixedNow - 1000);
    testDb.sqlite
      .prepare(
        `INSERT INTO transaction_items (
           id, transaction_id, product_id, sku_snapshot, is_custom_item,
           product_name_snapshot, category_snapshot, qty,
           base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal
         ) VALUES (?, ?, ?, 'COF-LAT-01', 0, 'Caffe Latte', 'COFFEE', 1, 28000, 0, 28000, 9000, 28000)`
      )
      .run(generateUUIDv7(), txA, latteId);

    // Tx B: 15 days earlier (outside WEEKLY, inside MONTHLY W2 & YEARLY) - Roasted Beans (95000, HPP 55000)
    const txB = generateUUIDv7();
    const fifteenDaysAgo = fixedNow - 15 * dayMs;
    testDb.sqlite
      .prepare(
        `INSERT INTO transactions (
           id, idempotency_key, invoice_number, cashier_id, payment_method,
           subtotal_before_discount, total_amount, total_cost_amount, status, created_at
         ) VALUES (?, ?, 'KCK-ANL-002', '01931000-0000-7000-8000-000000000002', 'QRIS',
                   95000, 95000, 55000, 'COMPLETED', ?)`
      )
      .run(txB, generateUUIDv7(), fifteenDaysAgo);
    testDb.sqlite
      .prepare(
        `INSERT INTO transaction_items (
           id, transaction_id, product_id, sku_snapshot, is_custom_item,
           product_name_snapshot, category_snapshot, qty,
           base_price_snapshot, discount_amount_snapshot, sell_price_snapshot, cost_price_snapshot, subtotal
         ) VALUES (?, ?, ?, 'BNS-GAYO-200G', 0, 'Roasted Beans Aceh Gayo 200g', 'ROASTED_BEANS', 1, 95000, 0, 95000, 55000, 95000)`
      )
      .run(generateUUIDv7(), txB, beansId);

    // Expense today: 10.000
    testDb.sqlite
      .prepare(
        `INSERT INTO expenses (
           id, idempotency_key, description, category, amount, payment_method,
           created_by, created_by_name_snapshot, created_at
         ) VALUES (?, ?, 'Es Batu', 'OPERATIONAL', 10000, 'CASH', '01931000-0000-7000-8000-000000000002', 'Kasir Utama', ?)`
      )
      .run(generateUUIDv7(), generateUUIDv7(), fixedNow - 500);

    // 1. Default (WEEKLY): 7 daily buckets, x_unit DAY, y_unit IDR
    const weeklyRes = await request(`/api/admin/reports/analytics?now=${fixedNow}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(weeklyRes.status).toBe(200);
    const weekly = (await weeklyRes.json()) as any;
    expect(weekly.filters).toEqual({
      period: 'WEEKLY',
      category: 'ALL',
      product_id: 'ALL',
      payment_method: 'ALL',
    });
    expect(weekly.axes).toEqual({ x_unit: 'DAY', y_unit: 'IDR' });
    expect(weekly.line_chart).toHaveLength(7);
    expect(weekly.totals.omzet).toBe(28000);
    expect(weekly.totals.expenses).toBe(19000); // HPP 9000 + op 10000
    expect(weekly.totals.net_margin).toBe(9000);
    expect(weekly.pie_chart).toHaveLength(1);
    expect(weekly.pie_chart[0].item_name).toBe('Caffe Latte');
    expect(weekly.expenses_pie_chart).toHaveLength(1);
    expect(weekly.expenses_pie_chart[0]).toMatchObject({
      total_amount: 10000,
      count: 1,
      percentage: 100,
    });

    // 2. MONTHLY: 4 weekly buckets, x_unit WEEK
    const monthlyRes = await request(
      `/api/admin/reports/analytics?period=MONTHLY&now=${fixedNow}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(monthlyRes.status).toBe(200);
    const monthly = (await monthlyRes.json()) as any;
    expect(monthly.axes).toEqual({ x_unit: 'WEEK', y_unit: 'IDR' });
    expect(monthly.line_chart).toHaveLength(4);
    expect(monthly.totals.omzet).toBe(123000); // 28000 + 95000
    expect(monthly.totals.expenses).toBe(74000); // HPP (9000 + 55000) + op 10000
    expect(monthly.totals.net_margin).toBe(49000);
    expect(monthly.pie_chart).toHaveLength(2);

    // 3. YEARLY: 12 monthly buckets, x_unit MONTH
    const yearlyRes = await request(
      `/api/admin/reports/analytics?period=YEARLY&now=${fixedNow}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(yearlyRes.status).toBe(200);
    const yearly = (await yearlyRes.json()) as any;
    expect(yearly.axes).toEqual({ x_unit: 'MONTH', y_unit: 'IDR' });
    expect(yearly.line_chart).toHaveLength(12);

    // 4. Category / Product filter applies across both pie_chart and line_chart
    const filteredRes = await request(
      `/api/admin/reports/analytics?period=MONTHLY&category=ROASTED_BEANS&productId=${beansId}&now=${fixedNow}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as any;
    expect(filtered.pie_chart).toHaveLength(1);
    expect(filtered.pie_chart[0].sku).toBe('BNS-GAYO-200G');
    expect(filtered.expenses_pie_chart).toEqual([]);
    expect(filtered.totals.omzet).toBe(95000);
    expect(filtered.totals.expenses).toBe(55000);
    expect(filtered.totals.operational_expenses).toBe(0);
    expect(filtered.totals.net_margin).toBe(40000);

    // 5. Explicit from/to range & payment_method cross-filter syncs summary & analytics
    const rangeFrom = fixedNow - 20 * dayMs;
    const rangeTo = fixedNow;
    const qrisAnalyticsRes = await request(
      `/api/admin/reports/analytics?period=WEEKLY&from=${rangeFrom}&to=${rangeTo}&payment_method=QRIS`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(qrisAnalyticsRes.status).toBe(200);
    const qrisAnalytics = (await qrisAnalyticsRes.json()) as any;
    expect(qrisAnalytics.totals.omzet).toBe(95000);
    expect(qrisAnalytics.pie_chart).toHaveLength(1);
    expect(qrisAnalytics.pie_chart[0].sku).toBe('BNS-GAYO-200G');

    // 6. /reports/summary includes previous_period comparison when from/to is provided
    const prevSummaryRes = await request(
      `/api/admin/reports/summary?from=${fixedNow - 6 * dayMs}&to=${fixedNow}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(prevSummaryRes.status).toBe(200);
    const prevSummary = (await prevSummaryRes.json()) as any;
    expect(prevSummary.total_omzet).toBe(28000);
    expect(prevSummary.previous_period).toBeDefined();
    expect(prevSummary.previous_period.total_omzet).toBe(0);
  });

  it('parses YYYY-MM-DD queries in WIB midnight, coalesces >90-day buckets, and reflects CART discounts in raw-export', async () => {
    // 1. WIB midnight parsing (2026-11-30 00:00:00 +07:00 === 2026-11-29T17:00:00.000Z)
    const parsedRange = parseDateRangeParams('2026-11-30', '2026-11-30');
    expect(parsedRange.from).toBe(Date.UTC(2026, 10, 30, 0, 0, 0, 0) - WIB_OFFSET_MS);
    expect(parsedRange.to).toBe(Date.UTC(2026, 10, 30, 23, 59, 59, 999) - WIB_OFFSET_MS);

    // 2. Ranges >90 days coalesce cleanly so end_at covers the full range without truncation
    const longFrom = parsedRange.from;
    const longTo = longFrom + 120 * DAY_MS - 1;
    const ranged = buildAnalyticsTimeBucketsForRange('WEEKLY', longFrom, longTo);
    expect(ranged.buckets.length).toBeLessThanOrEqual(90);
    expect(ranged.buckets[0]!.start_at).toBe(longFrom);
    expect(ranged.buckets[ranged.buckets.length - 1]!.end_at).toBe(longTo);

    // 3. Invalid analytics date query is rejected cleanly with 400
    const badAnalyticsRes = await request(
      '/api/admin/reports/analytics?from=not-a-date&to=also-bad',
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(badAnalyticsRes.status).toBe(400);

    // 4. CART discount on a multi-item invoice distributes net total_amount cleanly in raw-export
    const now = Date.now();
    const createDiscRes = await request('/api/admin/discounts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Promo Nota 5rb',
        scope: 'CART',
        product_id: null,
        discount_type: 'FIXED',
        discount_value: 5000,
        start_at: now - 60_000,
        end_at: now + 3_600_000,
        is_active: 1,
      }),
    });
    expect(createDiscRes.status).toBe(201);

    const txRes = await request('/api/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cashierToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: generateUUIDv7(),
        payment_method: 'CASH',
        cash_received: 50000,
        items: [
          { product_id: latteId, qty: 1 }, // 28,000
          { product_id: espressoId, qty: 1 }, // 18,000 -> gross 46,000, net after CART 5,000 = 41,000
        ],
      }),
    });
    expect(txRes.status).toBe(200);
    const receipt = (await txRes.json()) as any;
    expect(receipt.total_amount).toBe(41000);

    const exportRes = await request('/api/admin/reports/raw-export', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(exportRes.status).toBe(200);
    const exported = (await exportRes.json()) as any;
    const txRows = exported.rows.filter((r: any) => r.transaction_id === receipt.invoice_number);
    expect(txRows).toHaveLength(2);
    const sumExportSales = txRows.reduce((acc: number, r: any) => acc + r.sales_amount, 0);
    expect(sumExportSales).toBe(41000);
    for (const r of txRows) {
      expect(r.net_margin).toBe(r.sales_amount - r.hpp_amount);
    }
  });
});
