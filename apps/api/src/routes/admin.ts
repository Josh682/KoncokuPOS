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
  type ReportPeriodComparison,
  type InventoryLogWithDetails,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { requireAuth, requireRole } from '../middleware/auth';
import { errorResponse } from '../utils/errors';
import { saveProductImage, serveProductImage } from '../utils/images';
import { parseDateRangeParams } from '../utils/dateRange';
import { adminUsersRouter } from './adminUsers';
import { adminDiscountsRouter } from './adminDiscounts';
import { adminReportsRouter } from './adminReports';

export const adminRouter = new Hono<AppContext>();

function isUniqueSkuError(err: unknown): boolean {
  const msg = String((err as Error)?.message || '');
  return msg.includes('UNIQUE constraint failed') && msg.toLowerCase().includes('sku');
}

function isWebpMagicBytes(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 12) return false;
  const bytes = new Uint8Array(buf, 0, 12);
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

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

  try {
    await c.env.DB.batch(statements);
  } catch (err: unknown) {
    if (isUniqueSkuError(err)) {
      return errorResponse(
        c,
        409,
        'SKU_ALREADY_EXISTS',
        `Produk dengan SKU '${data.sku}' sudah terdaftar di katalog`,
        { sku: data.sku }
      );
    }
    throw err;
  }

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
  const user = c.get('user')!;
  const nextSku = data.sku ?? existing.sku;
  const nextName = data.name ?? existing.name;
  const nextCategory = data.category ?? existing.category;
  const nextInventoryType = data.inventory_type ?? existing.inventory_type;
  const nextSellPrice = data.sell_price ?? existing.sell_price;
  const nextCostPrice = data.cost_price ?? existing.cost_price;
  const nextUnit = data.unit ?? existing.unit;
  const shouldUpdateStock =
    nextInventoryType === 'TRACKED_STOCK' && data.stock_qty !== undefined;
  const nextStockQty = shouldUpdateStock ? data.stock_qty! : existing.stock_qty;
  const nextIsAvailable = data.is_available ?? existing.is_available;
  const nextImageUrl = data.image_url !== undefined ? data.image_url : existing.image_url;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  // Record append-only OPNAME_ADJUST with live SQL qty_delta BEFORE setting stock_qty
  if (shouldUpdateStock && nextStockQty !== existing.stock_qty) {
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO inventory_logs (
             id, product_id, transaction_id, change_type, qty_delta,
             stock_after, notes, created_by, created_at
           )
           SELECT ?, id, NULL, 'OPNAME_ADJUST', ? - stock_qty, ?, ?, ?, ?
           FROM products
           WHERE id = ? AND stock_qty != ?`
        )
        .bind(
          generateUUIDv7(),
          nextStockQty,
          nextStockQty,
          'Penyesuaian stok via edit produk',
          user.id,
          now,
          productId,
          nextStockQty
        )
    );
  }

  // Update product row (omit stock_qty when unchanged so concurrent sales are never overwritten)
  statements.push(
    shouldUpdateStock
      ? c.env.DB
          .prepare(
            `UPDATE products
             SET sku = ?, name = ?, category = ?, inventory_type = ?,
                 sell_price = ?, cost_price = ?, unit = ?, stock_qty = ?,
                 is_available = ?, image_url = ?, version = version + 1, updated_at = ?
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
            nextStockQty,
            nextIsAvailable,
            nextImageUrl,
            now,
            productId
          )
      : c.env.DB
          .prepare(
            `UPDATE products
             SET sku = ?, name = ?, category = ?, inventory_type = ?,
                 sell_price = ?, cost_price = ?, unit = ?,
                 is_available = ?, image_url = ?, version = version + 1, updated_at = ?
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

  try {
    await c.env.DB.batch(statements);
  } catch (err: unknown) {
    if (isUniqueSkuError(err)) {
      return errorResponse(
        c,
        409,
        'SKU_ALREADY_EXISTS',
        `Produk dengan SKU '${nextSku}' sudah terdaftar`,
        { sku: nextSku }
      );
    }
    throw err;
  }

  const latestProduct = await c.env.DB
    .prepare('SELECT * FROM products WHERE id = ?')
    .bind(productId)
    .first<ProductEntity>();

  const updatedProduct: ProductEntity = latestProduct || {
    ...existing,
    sku: nextSku,
    name: nextName,
    category: nextCategory,
    inventory_type: nextInventoryType,
    sell_price: nextSellPrice,
    cost_price: nextCostPrice,
    unit: nextUnit,
    stock_qty: nextStockQty,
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
    } else {
      createdCount += 1;
    }

    // Atomic upsert prevents SKU collision race under concurrent bulk imports
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO products (
             id, sku, name, category, inventory_type, sell_price, cost_price,
             stock_qty, unit, is_available, image_url, version, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pcs', 1, ?, 1, ?)
           ON CONFLICT(sku) DO UPDATE SET
             name = excluded.name,
             category = excluded.category,
             inventory_type = excluded.inventory_type,
             cost_price = excluded.cost_price,
             sell_price = excluded.sell_price,
             image_url = COALESCE(excluded.image_url, products.image_url),
             version = version + 1,
             updated_at = excluded.updated_at`
        )
        .bind(
          existing?.id ?? generateUUIDv7(),
          item.sku,
          item.name,
          item.category,
          item.inventory_type,
          item.sell_price,
          item.cost_price,
          item.image_url ?? null,
          now
        )
    );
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
  const logId = generateUUIDv7();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  if (change_type === 'RESTOCK') {
    // Relative SQL update preserves concurrent checkout deductions
    statements.push(
      c.env.DB
        .prepare(
          `UPDATE products
           SET stock_qty = stock_qty + ?, version = version + 1, updated_at = ?
           WHERE id = ?`
        )
        .bind(qtyDelta, now, product_id)
    );

    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO inventory_logs (
             id, product_id, transaction_id, change_type, qty_delta,
             stock_after, notes, created_by, created_at
           )
           SELECT ?, id, NULL, 'RESTOCK', ?, stock_qty, ?, ?, ?
           FROM products
           WHERE id = ?`
        )
        .bind(
          logId,
          qtyDelta,
          notes || 'Restock manual',
          user.id,
          now,
          product_id
        )
    );
  } else {
    // OPNAME_ADJUST: compute live qty_delta in SQL before setting stock_qty = amount
    statements.push(
      c.env.DB
        .prepare(
          `INSERT INTO inventory_logs (
             id, product_id, transaction_id, change_type, qty_delta,
             stock_after, notes, created_by, created_at
           )
           SELECT ?, id, NULL, 'OPNAME_ADJUST', ? - stock_qty, ?, ?, ?, ?
           FROM products
           WHERE id = ?`
        )
        .bind(
          logId,
          stockAfter,
          stockAfter,
          notes || 'Stock opname fisik',
          user.id,
          now,
          product_id
        )
    );

    statements.push(
      c.env.DB
        .prepare(
          `UPDATE products
           SET stock_qty = ?, version = version + 1, updated_at = ?
           WHERE id = ?`
        )
        .bind(stockAfter, now, product_id)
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

  const committedLog = await c.env.DB
    .prepare('SELECT qty_delta, stock_after FROM inventory_logs WHERE id = ?')
    .bind(logId)
    .first<{ qty_delta: number; stock_after: number }>();

  return c.json({
    success: true,
    product_id,
    change_type,
    qty_delta: committedLog?.qty_delta ?? qtyDelta,
    stock_after: committedLog?.stock_after ?? stockAfter,
    notes: notes ?? null,
  });
});

/**
 * 5. POST /api/admin/upload-image
 * Uploads compressed .webp image (< 40KB) to Cloudflare R2 bucket.
 */
adminRouter.post('/upload-image', async (c) => {
  const contentType = c.req.header('content-type') || '';
  const contentLengthHeader = c.req.header('content-length');
  let imageBuffer: ArrayBuffer | null = null;
  let mimeType = '';

  const MAX_BYTES = 40960; // 40KB (40 * 1024)
  const MAX_MULTIPART_ENVELOPE_BYTES = 102400; // Guard against multi-MB payload buffering before parsing

  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_MULTIPART_ENVELOPE_BYTES) {
      return errorResponse(
        c,
        400,
        'IMAGE_TOO_LARGE',
        `Ukuran permintaan (${parsedLength} bytes) melebihi batas maksimal upload 40KB`,
        { max_bytes: MAX_BYTES, size: parsedLength }
      );
    }
  }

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

  if (mimeType !== 'image/webp' || !isWebpMagicBytes(imageBuffer)) {
    return errorResponse(
      c,
      400,
      'INVALID_IMAGE_FORMAT',
      `Tipe MIME atau header biner tidak valid. Wajib menggunakan file WebP asli ('image/webp')`,
      { required_mime: 'image/webp', provided_mime: mimeType }
    );
  }

  const key = `products/${generateUUIDv7()}.webp`;

  // Store to R2 bucket if available, otherwise fall back to D1
  await saveProductImage(c.env, key, imageBuffer, 'image/webp');

  const baseUrl = c.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, '') || '/api/images';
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
  return serveProductImage(c, key);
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
      payment_method: 'CASH' | 'QRIS' | 'TRANSFER' | 'TEMPO';
    }>();

  const transactions = completedTx.results || [];
  let totalOmzet = 0;
  let totalCost = 0;

  const paymentBreakdown = {
    CASH: { count: 0, total: 0 },
    QRIS: { count: 0, total: 0 },
    TRANSFER: { count: 0, total: 0 },
    TEMPO: { count: 0, total: 0 },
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
       WHERE status = 'ACTIVE'
         AND created_at >= ?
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

  // 4. Previous Equivalent Period Comparison (only when an explicit > 0 start range is given)
  let previousPeriod: ReportPeriodComparison | undefined;
  if (fromTimestamp > 0 && toTimestamp >= fromTimestamp) {
    const prevTo = fromTimestamp - 1;
    const prevFrom = Math.max(0, prevTo - (toTimestamp - fromTimestamp));

    const prevTxRow = await c.env.DB
      .prepare(
        `SELECT COUNT(*) as total_transactions,
                COALESCE(SUM(total_amount), 0) as total_omzet,
                COALESCE(SUM(total_cost_amount), 0) as total_cost
         FROM transactions
         WHERE status = 'COMPLETED'
           AND created_at >= ?
           AND created_at <= ?`
      )
      .bind(prevFrom, prevTo)
      .first<{
        total_transactions: number;
        total_omzet: number;
        total_cost: number;
      }>();

    const prevExpRow = await c.env.DB
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as total_expenses
         FROM expenses
         WHERE status = 'ACTIVE'
           AND created_at >= ?
           AND created_at <= ?`
      )
      .bind(prevFrom, prevTo)
      .first<{ total_expenses: number }>();

    const prevOmzet = prevTxRow?.total_omzet || 0;
    const prevCost = prevTxRow?.total_cost || 0;
    const prevGrossProfit = prevOmzet - prevCost;
    const prevExpenses = prevExpRow?.total_expenses || 0;

    previousPeriod = {
      from: prevFrom,
      to: prevTo,
      total_transactions: prevTxRow?.total_transactions || 0,
      total_omzet: prevOmzet,
      total_cost: prevCost,
      gross_profit: prevGrossProfit,
      total_expenses: prevExpenses,
      net_margin: prevGrossProfit - prevExpenses,
    };
  }

  // 5. Recent Inventory Logs (Last 20)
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
    ...(previousPeriod ? { previous_period: previousPeriod } : {}),
    payment_breakdown: paymentBreakdown,
    total_void_transactions: voidResult?.void_count || 0,
    total_void_amount: voidResult?.void_total || 0,
    recent_inventory_logs: logsResult.results || [],
  };

  return c.json(summary);
});
