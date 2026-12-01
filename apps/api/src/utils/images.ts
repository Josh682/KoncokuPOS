import type { Context } from 'hono';
import type { AppContext, Env } from '../types';
import { errorResponse } from './errors';

function toUint8Array(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return new Uint8Array(data);
  return null;
}

/**
 * Store a product image in R2 if configured, otherwise fall back to D1 `product_images` table.
 */
export async function saveProductImage(
  env: Env,
  key: string,
  imageBuffer: ArrayBuffer,
  contentType = 'image/webp'
): Promise<void> {
  if (env.BUCKET) {
    await env.BUCKET.put(key, imageBuffer, {
      httpMetadata: {
        contentType,
      },
    });
    return;
  }

  const bytes = new Uint8Array(imageBuffer);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO product_images (key, data, content_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(key, bytes, contentType, imageBuffer.byteLength, Date.now())
    .run();
}

/**
 * Serve a product image from R2 if configured, otherwise fall back to D1 `product_images` table.
 */
export async function serveProductImage(c: Context<AppContext>, key: string): Promise<Response> {
  if (c.env.BUCKET) {
    const object = await c.env.BUCKET.get(key);
    if (object) {
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set('etag', object.httpEtag);
      headers.set('Content-Type', 'image/webp');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(object.body, { headers });
    }
  }

  const row = await c.env.DB.prepare(
    'SELECT data, content_type FROM product_images WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first<{ data: unknown; content_type: string }>();

  const bytes = row ? toUint8Array(row.data) : null;
  if (!bytes) {
    return errorResponse(c, 404, 'NOT_FOUND', 'Gambar tidak ditemukan');
  }

  return new Response(bytes.slice().buffer, {
    headers: {
      'Content-Type': row?.content_type || 'image/webp',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
