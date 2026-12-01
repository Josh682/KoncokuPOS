-- Fallback product image storage in D1 when R2 bucket is not configured
CREATE TABLE IF NOT EXISTS product_images (
  key TEXT PRIMARY KEY,
  data BLOB NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'image/webp',
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
