import { Hono } from 'hono';
import {
  ShiftAvailabilityUpdateSchema,
  generateUUIDv7,
  type LocalProduct,
  type LocalCustomer,
  type LocalDiscount,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { requireAuth, requireRole } from '../middleware/auth';
import { errorResponse } from '../utils/errors';

export const catalogRouter = new Hono<AppContext>();

catalogRouter.get('/sync', requireAuth(), requireRole(['CASHIER', 'OWNER']), async (c) => {
  const versionParam = c.req.query('version');
  const clientVersion = versionParam !== undefined ? parseInt(versionParam, 10) : null;

  // 1. Read catalog_version from system_meta (Zero-Read optimization)
  const metaRow = await c.env.DB
    .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'catalog_version'")
    .first<{ meta_value: string }>();

  const currentVersion = parseInt(metaRow?.meta_value || '1', 10);

  // 2. Zero-Read Check: If version is identical, immediately return 304 without touching products table
  if (clientVersion !== null && !isNaN(clientVersion) && clientVersion === currentVersion) {
    return c.body(null, 304);
  }

  // 3. Version mismatch or initial sync: read products WITHOUT cost_price (HPP)
  const productsResult = await c.env.DB
    .prepare(
      `SELECT id, sku, name, category, inventory_type, sell_price, stock_qty, unit, is_available, image_url, version
       FROM products
       ORDER BY category ASC, name ASC`
    )
    .all<LocalProduct>();

  const customersResult = await c.env.DB
    .prepare(
      `SELECT id, phone, name, membership_type, visit_count, last_visit_at
       FROM customers
       ORDER BY last_visit_at DESC
       LIMIT 1000`
    )
    .all<LocalCustomer>();

  const discountsResult = await c.env.DB
    .prepare(
      `SELECT id, name, scope, product_id, discount_type, discount_value,
              start_at, end_at, is_active
       FROM discounts
       WHERE is_active = 1
       ORDER BY created_at DESC`
    )
    .all<LocalDiscount>();

  return c.json({
    version: currentVersion,
    products: productsResult.results || [],
    discounts: discountsResult.results || [],
    customers: customersResult.results || [],
  });
});

/**
 * PATCH /api/catalog/products/:id/availability
 * Allows CASHIER or OWNER to toggle menu availability (or set shift stock for TRACKED_STOCK)
 * when opening shift or when ingredients run out.
 * Keeps /api/admin/* strictly OWNER-only and never leaks cost_price (HPP).
 */
catalogRouter.patch(
  '/products/:id/availability',
  requireAuth(),
  requireRole(['OWNER', 'CASHIER']),
  async (c) => {
    const user = c.get('user')!;
    const productId = c.req.param('id');

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
    }

    const parsed = ShiftAvailabilityUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.errors[0]?.message || 'Data ketersediaan menu tidak valid',
        parsed.error.flatten().fieldErrors
      );
    }

    const existing = await c.env.DB
      .prepare(
        `SELECT id, sku, name, category, inventory_type, sell_price, stock_qty, unit, is_available, image_url, version
         FROM products
         WHERE id = ?`
      )
      .bind(productId)
      .first<LocalProduct>();

    if (!existing) {
      return errorResponse(c, 404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan', {
        product_id: productId,
      });
    }

    const data = parsed.data;
    let nextStockQty = existing.stock_qty;
    let nextIsAvailable: 0 | 1 = data.is_available;

    if (existing.inventory_type === 'TRACKED_STOCK') {
      if (data.stock_qty !== undefined) {
        nextStockQty = data.stock_qty;
        if (nextStockQty <= 0) {
          if (data.is_available === 1) {
            return errorResponse(
              c,
              400,
              'VALIDATION_ERROR',
              'Stok produk bernilai 0 tidak bisa ditandai tersedia. Masukkan jumlah stok shift (> 0).'
            );
          }
          nextIsAvailable = 0;
        }
      } else if (data.is_available === 1 && existing.stock_qty <= 0) {
        return errorResponse(
          c,
          400,
          'VALIDATION_ERROR',
          'Stok produk saat ini 0. Masukkan jumlah stok shift (> 0) untuk mengaktifkan menu ini.'
        );
      }
    }

    const now = Date.now();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const statements: any[] = [];
    const shouldUpdateStock =
      existing.inventory_type === 'TRACKED_STOCK' && data.stock_qty !== undefined;

    // Insert OPNAME_ADJUST log BEFORE updating stock_qty so qty_delta reflects live SQL stock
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
            data.notes || `Penyesuaian stok shift oleh ${user.name}`,
            user.id,
            now,
            productId,
            nextStockQty
          )
      );
    }

    statements.push(
      shouldUpdateStock
        ? c.env.DB
            .prepare(
              `UPDATE products
               SET is_available = ?, stock_qty = ?, version = version + 1, updated_at = ?
               WHERE id = ?`
            )
            .bind(nextIsAvailable, nextStockQty, now, productId)
        : c.env.DB
            .prepare(
              `UPDATE products
               SET is_available = ?, version = version + 1, updated_at = ?
               WHERE id = ?`
            )
            .bind(nextIsAvailable, now, productId)
    );

    // Atomic sync invariant: increment catalog_version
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

    const freshRow = await c.env.DB
      .prepare(
        `SELECT id, sku, name, category, inventory_type, sell_price, stock_qty, unit, is_available, image_url, version
         FROM products
         WHERE id = ?`
      )
      .bind(productId)
      .first<LocalProduct>();

    const updatedProduct: LocalProduct = freshRow || {
      ...existing,
      stock_qty: nextStockQty,
      is_available: nextIsAvailable,
      version: existing.version + 1,
    };

    return c.json({ product: updatedProduct });
  }
);
