import { Hono } from 'hono';
import {
  AdminDiscountSchema,
  AdminUpdateDiscountSchema,
  generateUUIDv7,
  type DiscountEntity,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { errorResponse } from '../utils/errors';

export const adminDiscountsRouter = new Hono<AppContext>();

/**
 * GET /api/admin/discounts
 * Lists all promotional discounts for Owner management.
 */
adminDiscountsRouter.get('/discounts', async (c) => {
  const result = await c.env.DB
    .prepare(
      `SELECT id, name, scope, product_id, discount_type, discount_value,
              start_at, end_at, is_active, created_at, updated_at
       FROM discounts
       ORDER BY created_at DESC`
    )
    .all<DiscountEntity>();

  return c.json({
    discounts: result.results || [],
  });
});

/**
 * POST /api/admin/discounts
 * Creates a PRODUCT or CART discount and bumps catalog_version atomically.
 */
adminDiscountsRouter.post('/discounts', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminDiscountSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data diskon tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const data = parsed.data;
  if (data.scope === 'PRODUCT' && data.product_id) {
    const productExists = await c.env.DB
      .prepare('SELECT id FROM products WHERE id = ?')
      .bind(data.product_id)
      .first<{ id: string }>();

    if (!productExists) {
      return errorResponse(c, 404, 'PRODUCT_NOT_FOUND', 'Produk target diskon tidak ditemukan', {
        product_id: data.product_id,
      });
    }
  }

  const now = Date.now();
  const discountId = generateUUIDv7();
  const productId = data.scope === 'PRODUCT' ? (data.product_id ?? null) : null;

  await c.env.DB.batch([
    c.env.DB
      .prepare(
        `INSERT INTO discounts (
           id, name, scope, product_id, discount_type, discount_value,
           start_at, end_at, is_active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        discountId,
        data.name,
        data.scope,
        productId,
        data.discount_type,
        data.discount_value,
        data.start_at,
        data.end_at,
        data.is_active,
        now,
        now
      ),
    c.env.DB
      .prepare(
        `UPDATE system_meta
         SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
             updated_at = ?
         WHERE meta_key = 'catalog_version'`
      )
      .bind(now),
  ]);

  const created: DiscountEntity = {
    id: discountId,
    name: data.name,
    scope: data.scope,
    product_id: productId,
    discount_type: data.discount_type,
    discount_value: data.discount_value,
    start_at: data.start_at,
    end_at: data.end_at,
    is_active: data.is_active,
    created_at: now,
    updated_at: now,
  };

  return c.json({ discount: created }, 201);
});

/**
 * PATCH /api/admin/discounts/:id
 * Updates a discount rule and bumps catalog_version atomically.
 */
adminDiscountsRouter.patch('/discounts/:id', async (c) => {
  const discountId = c.req.param('id');

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsedPatch = AdminUpdateDiscountSchema.safeParse(body);
  if (!parsedPatch.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsedPatch.error.errors[0]?.message || 'Data pembaruan diskon tidak valid',
      parsedPatch.error.flatten().fieldErrors
    );
  }

  const existing = await c.env.DB
    .prepare('SELECT * FROM discounts WHERE id = ?')
    .bind(discountId)
    .first<DiscountEntity>();

  if (!existing) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Diskon tidak ditemukan', {
      discount_id: discountId,
    });
  }

  const patch = parsedPatch.data;
  const nextScope = patch.scope ?? existing.scope;
  const candidate = {
    name: patch.name ?? existing.name,
    scope: nextScope,
    product_id:
      nextScope === 'CART'
        ? null
        : patch.product_id !== undefined
          ? patch.product_id
          : existing.product_id,
    discount_type: patch.discount_type ?? existing.discount_type,
    discount_value: patch.discount_value ?? existing.discount_value,
    start_at: patch.start_at ?? existing.start_at,
    end_at: patch.end_at ?? existing.end_at,
    is_active: patch.is_active ?? existing.is_active,
  };

  const fullValidation = AdminDiscountSchema.safeParse(candidate);
  if (!fullValidation.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      fullValidation.error.errors[0]?.message || 'Kombinasi aturan diskon tidak valid',
      fullValidation.error.flatten().fieldErrors
    );
  }

  const validated = fullValidation.data;
  if (validated.scope === 'PRODUCT' && validated.product_id) {
    const productExists = await c.env.DB
      .prepare('SELECT id FROM products WHERE id = ?')
      .bind(validated.product_id)
      .first<{ id: string }>();

    if (!productExists) {
      return errorResponse(c, 404, 'PRODUCT_NOT_FOUND', 'Produk target diskon tidak ditemukan', {
        product_id: validated.product_id,
      });
    }
  }

  const now = Date.now();
  const nextProductId = validated.scope === 'PRODUCT' ? (validated.product_id ?? null) : null;

  await c.env.DB.batch([
    c.env.DB
      .prepare(
        `UPDATE discounts
         SET name = ?, scope = ?, product_id = ?, discount_type = ?,
             discount_value = ?, start_at = ?, end_at = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        validated.name,
        validated.scope,
        nextProductId,
        validated.discount_type,
        validated.discount_value,
        validated.start_at,
        validated.end_at,
        validated.is_active,
        now,
        discountId
      ),
    c.env.DB
      .prepare(
        `UPDATE system_meta
         SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
             updated_at = ?
         WHERE meta_key = 'catalog_version'`
      )
      .bind(now),
  ]);

  const updated: DiscountEntity = {
    ...existing,
    ...validated,
    product_id: nextProductId,
    updated_at: now,
  };

  return c.json({ discount: updated });
});

/**
 * DELETE /api/admin/discounts/:id
 * Hard-deletes unused discounts; soft-deactivates (is_active = 0) if referenced in transactions.
 */
adminDiscountsRouter.delete('/discounts/:id', async (c) => {
  const discountId = c.req.param('id');

  const existing = await c.env.DB
    .prepare('SELECT * FROM discounts WHERE id = ?')
    .bind(discountId)
    .first<DiscountEntity>();

  if (!existing) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Diskon tidak ditemukan', {
      discount_id: discountId,
    });
  }

  const usageRef = await c.env.DB
    .prepare('SELECT COUNT(*) as cnt FROM transactions WHERE discount_id = ?')
    .bind(discountId)
    .first<{ cnt: number }>();

  const now = Date.now();
  const hasUsage = (usageRef?.cnt || 0) > 0;

  const softDeactivateBatch = () =>
    c.env.DB.batch([
      c.env.DB
        .prepare('UPDATE discounts SET is_active = 0, updated_at = ? WHERE id = ?')
        .bind(now, discountId),
      c.env.DB
        .prepare(
          `UPDATE system_meta
           SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
               updated_at = ?
           WHERE meta_key = 'catalog_version'`
        )
        .bind(now),
    ]);

  if (hasUsage) {
    await softDeactivateBatch();
    return c.json({
      success: true,
      mode: 'SOFT_DEACTIVATED',
      id: discountId,
    });
  }

  try {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM discounts WHERE id = ?').bind(discountId),
      c.env.DB
        .prepare(
          `UPDATE system_meta
           SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
               updated_at = ?
           WHERE meta_key = 'catalog_version'`
        )
        .bind(now),
    ]);
  } catch (err: unknown) {
    const msg = String((err as Error)?.message || '');
    if (msg.includes('FOREIGN KEY constraint failed')) {
      await softDeactivateBatch();
      return c.json({
        success: true,
        mode: 'SOFT_DEACTIVATED',
        id: discountId,
      });
    }
    throw err;
  }

  return c.json({
    success: true,
    mode: 'HARD_DELETED',
    id: discountId,
  });
});
