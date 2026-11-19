import { Hono } from 'hono';
import {
  AdminCreateProductSchema,
  AdminUpdateProductSchema,
  AdminInventoryAdjustSchema,
  AdminBulkImportProductsSchema,
  generateUUIDv7,
  type ProductEntity,
  type CustomerEntity,
  type AdminCustomersByMembershipResponse,
  type AdminReportSummary,
  type InventoryLogWithDetails,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { requireAuth, requireRole } from '../middleware/auth';
import { errorResponse } from '../utils/errors';
import { parseDateRangeParams } from '../utils/dateRange';
import { adminUsersRouter } from './adminUsers';
import { adminDiscountsRouter } from './adminDiscounts';
import { adminReportsRouter } from './adminReports';

export const adminRouter = new Hono<AppContext>();

// Enforce Owner-only access for all /api/admin/* endpoints
adminRouter.use('*', requireAuth(), requireRole(['OWNER']));

// Mount Cashier CRUD, Discounts CRUD & Analytics/Export routes
adminRouter.route('/', adminUsersRouter);
adminRouter.route('/', adminDiscountsRouter);
adminRouter.route('/', adminReportsRouter);

/**
 * 1. GET /api/admin/products
 * Fetch full product catalog including confidential HPP (cost_price) for Owner Back-Office
 */
adminRouter.get('/products', async (c) => {
  const result = await c.env.DB
    .prepare(
      `SELECT id, sku, name, category, inventory_type, sell_price, cost_price,
              stock_qty, unit, is_available, image_url, version, updated_at
       FROM products
       ORDER BY category ASC, name ASC`
    )
    .all<ProductEntity>();

  return c.json({
    products: result.results || [],
  });
});

/**
 * 2. POST /api/admin/products
 * Create a new product. Atomic batch increments catalog_version and logs initial stock if TRACKED_STOCK.
 */
adminRouter.post('/products', async (c) => {
  const user = c.get('user')!;
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminCreateProductSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data produk tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const data = parsed.data;

  // Check SKU uniqueness
  const existingSku = await c.env.DB
    .prepare('SELECT id FROM products WHERE sku = ?')
    .bind(data.sku)
    .first<{ id: string }>();

  if (existingSku) {
    return errorResponse(
      c,
      409,
      'SKU_ALREADY_EXISTS',
      `Produk dengan SKU '${data.sku}' sudah terdaftar`,
      { sku: data.sku }
    );
  }

  const now = Date.now();
  const productId = generateUUIDv7();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  // Insert product
  statements.push(
    c.env.DB
      .prepare(
        `INSERT INTO products (
           id, sku, name, category, inventory_type, sell_price, cost_price,
           stock_qty, unit, is_available, image_url, version, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(
        productId,
        data.sku,
        data.name,
        data.category,
        data.inventory_type,
        data.sell_price,
        data.cost_price,
        data.stock_qty,
        data.unit,
        data.is_available,
        data.image_url ?? null,
        now
      )
  );

  // If TRACKED_STOCK and initial stock > 0, write append-only inventory log
  if (data.inventory_type === 'TRACKED_STOCK' && data.stock_qty > 0) {
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO inventory_logs (
             id, product_id, transaction_id, change_type, qty_delta,
             stock_after, notes, created_by, created_at
           ) VALUES (?, ?, NULL, 'RESTOCK', ?, ?, 'Stok awal produk baru', ?, ?)`
        )
        .bind(
          generateUUIDv7(),
          productId,
          data.stock_qty,
          data.stock_qty,
          user.id,
          now
        )
    );
  }

  // INVARIAN SINKRONISASI: Increment global catalog_version in system_meta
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

  await c.env.DB.batch(statements);

  const createdProduct: ProductEntity = {
    id: productId,
    sku: data.sku,
    name: data.name,
    category: data.category,
    inventory_type: data.inventory_type,
    sell_price: data.sell_price,
    cost_price: data.cost_price,
    stock_qty: data.stock_qty,
    unit: data.unit,
    is_available: data.is_available,
    image_url: data.image_url ?? null,
    version: 1,
    updated_at: now,
  };

  return c.json({ product: createdProduct }, 201);
});

/**
 * 3. PATCH /api/admin/products/:id
 * Update product details or toggle is_available.
 * Atomic batch increments product.version and global catalog_version.
 */
adminRouter.patch('/products/:id', async (c) => {
  const productId = c.req.param('id');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminUpdateProductSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data update produk tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const existing = await c.env.DB
    .prepare('SELECT * FROM products WHERE id = ?')
    .bind(productId)
    .first<ProductEntity>();

  if (!existing) {
    return errorResponse(c, 404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan', {
      product_id: productId,
    });
  }

  const data = parsed.data;

  // If SKU is being updated, verify uniqueness
  if (data.sku && data.sku !== existing.sku) {
    const skuConflict = await c.env.DB
      .prepare('SELECT id FROM products WHERE sku = ? AND id != ?')
      .bind(data.sku, productId)
      .first<{ id: string }>();

    if (skuConflict) {
      return errorResponse(
        c,
        409,
        'SKU_ALREADY_EXISTS',
        `Produk dengan SKU '${data.sku}' sudah terdaftar`,
        { sku: data.sku }
      );
    }
  }

  const now = Date.now();
  const nextSku = data.sku ?? existing.sku;
  const nextName = data.name ?? existing.name;
  const nextCategory = data.category ?? existing.category;
  const nextInventoryType = data.inventory_type ?? existing.inventory_type;
  const nextSellPrice = data.sell_price ?? existing.sell_price;
  const nextCostPrice = data.cost_price ?? existing.cost_price;
  const nextUnit = data.unit ?? existing.unit;
  const nextIsAvailable = data.is_available ?? existing.is_available;
  const nextImageUrl = data.image_url !== undefined ? data.image_url : existing.image_url;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  // Update product row
  statements.push(
    c.env.DB
      .prepare(
        `UPDATE products
         SET sku = ?, name = ?, category = ?, inventory_type = ?,
             sell_price = ?, cost_price = ?, unit = ?, is_available = ?,
             image_url = ?, version = version + 1, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        nextSku,
        nextName,
        nextCategory,
        nextInventoryType,
        nextSellPrice,
        nextCostPrice,
        nextUnit,
        nextIsAvailable,
        nextImageUrl,
        now,
        productId
      )
  );

  // INVARIAN SINKRONISASI: Increment global catalog_version in system_meta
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

  await c.env.DB.batch(statements);

  const updatedProduct: ProductEntity = {
    ...existing,
    sku: nextSku,
    name: nextName,
    category: nextCategory,
    inventory_type: nextInventoryType,
    sell_price: nextSellPrice,
    cost_price: nextCostPrice,
    unit: nextUnit,
    is_available: nextIsAvailable,
    image_url: nextImageUrl,
    version: existing.version + 1,
    updated_at: now,
  };

  return c.json({ product: updatedProduct });
});

/**
 * 3b. POST /api/admin/products/bulk-import
 * Atomic batch upsert of menu items parsed from Excel (SKU, Name, Category, InventoryType, HPP, SellPrice?).
 */
adminRouter.post('/products/bulk-import', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'INVALID_EXCEL_ROW', 'Format JSON request tidak valid');
  }

  const parsed = AdminBulkImportProductsSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'INVALID_EXCEL_ROW',
      parsed.error.errors[0]?.message || 'Data baris import Excel tidak valid',
      { errors: parsed.error.flatten() as unknown as Record<string, unknown> }
    );
  }

  // Deduplicate by SKU cleanly (last occurrence wins if duplicate SKU inside Excel file)
  const dedupedBySku = new Map<string, (typeof parsed.data.items)[number]>();
  for (const item of parsed.data.items) {
    dedupedBySku.set(item.sku, item);
  }
  const uniqueItems = Array.from(dedupedBySku.values());

  const existingProductsResult = await c.env.DB
    .prepare('SELECT id, sku, sell_price, image_url FROM products')
    .all<{ id: string; sku: string; sell_price: number; image_url: string | null }>();

  const existingBySku = new Map<
    string,
    { id: string; sell_price: number; image_url: string | null }
  >();
  for (const row of existingProductsResult.results || []) {
    existingBySku.set(row.sku, {
      id: row.id,
      sell_price: row.sell_price,
      image_url: row.image_url,
    });
  }

  const now = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];
  let createdCount = 0;
  let updatedCount = 0;

  for (const item of uniqueItems) {
    const existing = existingBySku.get(item.sku);
    if (existing) {
      updatedCount += 1;
      const nextSellPrice = item.sell_price;
      const nextImageUrl = item.image_url !== undefined ? item.image_url : existing.image_url;
      statements.push(
        c.env.DB
          .prepare(
            `UPDATE products
             SET name = ?, category = ?, inventory_type = ?,
                 cost_price = ?, sell_price = ?, image_url = ?, version = version + 1, updated_at = ?
             WHERE id = ?`
          )
          .bind(
            item.name,
            item.category,
            item.inventory_type,
            item.cost_price,
            nextSellPrice,
            nextImageUrl,
            now,
            existing.id
          )
      );
    } else {
      createdCount += 1;
      const newId = generateUUIDv7();
      const initialSellPrice = item.sell_price;
      const initialImageUrl = item.image_url ?? null;
      statements.push(
        c.env.DB
          .prepare(
            `INSERT INTO products (
               id, sku, name, category, inventory_type, sell_price, cost_price,
               stock_qty, unit, is_available, image_url, version, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pcs', 1, ?, 1, ?)`
          )
          .bind(
            newId,
            item.sku,
            item.name,
            item.category,
            item.inventory_type,
            initialSellPrice,
            item.cost_price,
            initialImageUrl,
            now
          )
      );
    }
  }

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

  await c.env.DB.batch(statements);

  return c.json({
    imported_count: uniqueItems.length,
    created_count: createdCount,
    updated_count: updatedCount,
  });
});

/**
 * 3c. GET /api/admin/customers
 * Returns separated Konco (retail) & Kompeni (B2B) customer tables sorted by total_spent DESC.
 */
adminRouter.get('/customers', async (c) => {
  const [koncoRes, kompeniRes] = await Promise.all([
    c.env.DB
      .prepare(
        `SELECT id, phone, name, membership_type, visit_count, total_spent, last_visit_at, created_at
         FROM customers
         WHERE membership_type = 'KONCO'
         ORDER BY total_spent DESC, last_visit_at DESC`
      )
      .all<CustomerEntity>(),
    c.env.DB
      .prepare(
        `SELECT id, phone, name, membership_type, visit_count, total_spent, last_visit_at, created_at
         FROM customers
         WHERE membership_type = 'KOMPENI'
         ORDER BY total_spent DESC, last_visit_at DESC`
      )
      .all<CustomerEntity>(),
  ]);

  const payload: AdminCustomersByMembershipResponse = {
    konco: koncoRes.results || [],
    kompeni: kompeniRes.results || [],
  };

  return c.json(payload);
});

/**
 * 4. POST /api/admin/inventory/adjust
 * Stock Opname or Restock mutation.
 * Validates TRACKED_STOCK, executes atomic db.batch() logging append-only delta and stock_after.
 */
adminRouter.post('/inventory/adjust', async (c) => {
  const user = c.get('user')!;
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminInventoryAdjustSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data mutasi stok tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const { product_id, change_type, amount, notes } = parsed.data;

  const product = await c.env.DB
    .prepare('SELECT * FROM products WHERE id = ?')
    .bind(product_id)
    .first<ProductEntity>();

  if (!product) {
    return errorResponse(c, 404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan', {
      product_id,
    });
  }

  // Validate that inventory_type is TRACKED_STOCK
  if (product.inventory_type !== 'TRACKED_STOCK') {
    return errorResponse(
      c,
      400,
      'CANNOT_ADJUST_AVAILABILITY_ONLY',
      `Penyesuaian stok hanya berlaku untuk produk bertipe 'TRACKED_STOCK'. Produk '${product.name}' bertipe '${product.inventory_type}'.`,
      { product_id, inventory_type: product.inventory_type }
    );
  }

  let qtyDelta: number;
  let stockAfter: number;

  if (change_type === 'RESTOCK') {
    if (amount <= 0) {
      return errorResponse(c, 400, 'INVALID_AMOUNT', 'Jumlah restock harus lebih besar dari 0');
    }
    qtyDelta = amount;
    stockAfter = product.stock_qty + qtyDelta;
  } else if (change_type === 'OPNAME_ADJUST') {
    if (amount < 0) {
      return errorResponse(c, 400, 'INVALID_AMOUNT', 'Stok fisik opname aktual tidak boleh bernilai negatif');
    }
    stockAfter = amount;
    qtyDelta = stockAfter - product.stock_qty;
  } else {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Tipe mutasi tidak dikenali');
  }

  if (stockAfter < 0) {
    return errorResponse(
      c,
      400,
      'NEGATIVE_STOCK',
      `Penyesuaian stok akan menghasilkan nilai negatif (${stockAfter}). Operasi dibatalkan.`
    );
  }

  const now = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  // Update product stock_qty and version
  statements.push(
    c.env.DB
      .prepare(
        `UPDATE products
         SET stock_qty = ?, version = version + 1, updated_at = ?
         WHERE id = ?`
      )
      .bind(stockAfter, now, product_id)
  );

  // Append-Only Inventory Log
  statements.push(
    c.env.DB
      .prepare(
        `INSERT INTO inventory_logs (
           id, product_id, transaction_id, change_type, qty_delta,
           stock_after, notes, created_by, created_at
         ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateUUIDv7(),
        product_id,
        change_type,
        qtyDelta,
        stockAfter,
        notes || (change_type === 'RESTOCK' ? 'Restock manual' : 'Stock opname fisik'),
        user.id,
        now
      )
  );

  // INVARIAN SINKRONISASI: Increment global catalog_version in system_meta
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

  await c.env.DB.batch(statements);

  return c.json({
    success: true,
    product_id,
    change_type,
    qty_delta: qtyDelta,
    stock_after: stockAfter,
    notes: notes ?? null,
  });
});

/**
 * 5. POST /api/admin/upload-image
 * Uploads compressed .webp image (< 40KB) to Cloudflare R2 bucket.
 */
adminRouter.post('/upload-image', async (c) => {
  const contentType = c.req.header('content-type') || '';
  let imageBuffer: ArrayBuffer | null = null;
  let mimeType = '';

  const MAX_BYTES = 40960; // 40KB (40 * 1024)

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    const file = (formData.get('image') || formData.get('file')) as File | null;
    if (!file) {
      return errorResponse(c, 400, 'FILE_MISSING', 'File gambar wajib diunggah');
    }
    mimeType = file.type;
    if (file.size > MAX_BYTES) {
      return errorResponse(
        c,
        400,
        'IMAGE_TOO_LARGE',
        `Ukuran gambar (${file.size} bytes) melebihi batas maksimal 40KB (${MAX_BYTES} bytes)`,
        { max_bytes: MAX_BYTES, size: file.size }
      );
    }
    imageBuffer = await file.arrayBuffer();
  } else if (contentType.includes('image/webp')) {
    mimeType = 'image/webp';
    imageBuffer = await c.req.arrayBuffer();
    if (imageBuffer.byteLength > MAX_BYTES) {
      return errorResponse(
        c,
        400,
        'IMAGE_TOO_LARGE',
        `Ukuran gambar (${imageBuffer.byteLength} bytes) melebihi batas maksimal 40KB (${MAX_BYTES} bytes)`,
        { max_bytes: MAX_BYTES, size: imageBuffer.byteLength }
      );
    }
  } else {
    return errorResponse(
      c,
      400,
      'INVALID_IMAGE_FORMAT',
      'Format konten harus berupa multipart/form-data atau image/webp'
    );
  }

  if (mimeType !== 'image/webp') {
    return errorResponse(
      c,
      400,
      'INVALID_IMAGE_FORMAT',
      `Tipe MIME '${mimeType}' tidak didukung. Wajib menggunakan format 'image/webp'`,
      { required_mime: 'image/webp', provided_mime: mimeType }
    );
  }

  const key = `products/${generateUUIDv7()}.webp`;

  // Put to R2 bucket if available
  if (c.env.BUCKET) {
    await c.env.BUCKET.put(key, imageBuffer, {
      httpMetadata: {
        contentType: 'image/webp',
      },
    });
  }

  const baseUrl = c.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, '') || '/api/admin/images';
  const publicUrl = `${baseUrl}/${key}`;

  return c.json({
    url: publicUrl,
    key,
    size: imageBuffer.byteLength,
  });
});

/**
 * Optional image serving endpoint for development or when R2 is served through worker
 */
adminRouter.get('/images/:key{.*}', async (c) => {
  const key = c.req.param('key');
  if (!c.env.BUCKET) {
    return c.text('Image storage bucket is not configured', 503);
  }

  const object = await c.env.BUCKET.get(key);
  if (!object) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Gambar tidak ditemukan');
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('Content-Type', 'image/webp');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');

  return new Response(object.body, { headers });
});

/**
 * 6. GET /api/admin/reports/summary
 * Audit summary for Owner: Completed transactions, Total Omzet, Total HPP, Gross Profit,
 * Payment breakdown, Void count, and recent inventory logs.
 */
adminRouter.get('/reports/summary', async (c) => {
  const { from: fromTimestamp, to: toTimestamp } = parseDateRangeParams(
    c.req.query('from'),
    c.req.query('to'),
    0,
    Date.now()
  );

  // 1. COMPLETED Transactions only (Omzet & HPP)
  const completedTx = await c.env.DB
    .prepare(
      `SELECT id, total_amount, total_cost_amount, payment_method
       FROM transactions
       WHERE status = 'COMPLETED'
         AND created_at >= ?
         AND created_at <= ?`
    )
    .bind(fromTimestamp, toTimestamp)
    .all<{
      id: string;
      total_amount: number;
      total_cost_amount: number;
      payment_method: 'CASH' | 'QRIS' | 'TRANSFER';
    }>();

  const transactions = completedTx.results || [];
  let totalOmzet = 0;
  let totalCost = 0;

  const paymentBreakdown = {
    CASH: { count: 0, total: 0 },
    QRIS: { count: 0, total: 0 },
    TRANSFER: { count: 0, total: 0 },
  };

  for (const tx of transactions) {
    totalOmzet += tx.total_amount;
    totalCost += tx.total_cost_amount;

    if (paymentBreakdown[tx.payment_method]) {
      paymentBreakdown[tx.payment_method].count += 1;
      paymentBreakdown[tx.payment_method].total += tx.total_amount;
    }
  }

  const grossProfit = totalOmzet - totalCost;

  // 2. Operational Expenses (Belanja Mendadak) in period
  const expensesSumRow = await c.env.DB
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total_expenses
       FROM expenses
       WHERE created_at >= ?
         AND created_at <= ?`
    )
    .bind(fromTimestamp, toTimestamp)
    .first<{ total_expenses: number }>();

  const totalExpenses = expensesSumRow?.total_expenses || 0;
  const netMargin = grossProfit - totalExpenses;

  // 3. VOIDED Transactions
  const voidResult = await c.env.DB
    .prepare(
      `SELECT COUNT(*) as void_count, COALESCE(SUM(total_amount), 0) as void_total
       FROM transactions
       WHERE status = 'VOIDED'
         AND created_at >= ?
         AND created_at <= ?`
    )
    .bind(fromTimestamp, toTimestamp)
    .first<{ void_count: number; void_total: number }>();

  // 4. Recent Inventory Logs (Last 20)
  const logsResult = await c.env.DB
    .prepare(
      `SELECT l.id, l.product_id, COALESCE(p.name, 'Produk Dihapus') as product_name,
              l.change_type, l.qty_delta, l.stock_after, l.notes,
              l.created_by, COALESCE(u.name, 'Sistem') as created_by_name,
              l.created_at
       FROM inventory_logs l
       LEFT JOIN products p ON l.product_id = p.id
       LEFT JOIN users u ON l.created_by = u.id
       ORDER BY l.created_at DESC
       LIMIT 20`
    )
    .all<InventoryLogWithDetails>();

  const summary: AdminReportSummary = {
    period: {
      from: fromTimestamp,
      to: toTimestamp,
    },
    total_transactions: transactions.length,
    total_omzet: totalOmzet,
    total_cost: totalCost,
    gross_profit: grossProfit,
    total_expenses: totalExpenses,
    net_margin: netMargin,
    payment_breakdown: paymentBreakdown,
    total_void_transactions: voidResult?.void_count || 0,
    total_void_amount: voidResult?.void_total || 0,
    recent_inventory_logs: logsResult.results || [],
  };

  return c.json(summary);
});
