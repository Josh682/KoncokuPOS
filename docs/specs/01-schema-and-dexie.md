# 01 — Skema Database (Cloudflare D1 / SQLite — 16 Tabel) & Sinkronisasi Dexie.js

> **Single Source of Truth:** File DDL berada di `apps/api/migrations/0001_init_schema.sql` hingga `0010_owner_password_otp.sql` (dieksekusi berurutan oleh `scripts/lib/applyMigrations.ts`), serta tipe entitas di `packages/shared/src/domain.ts`. Dokumen ini mendefinisikan struktur 16 tabel relasional D1, aturan atomisitas stok/versi, dan penyimpanan lokal `Dexie.js`.

## 1. Spesifikasi 16 Tabel Relasional Utama (D1 / SQLite)
Seluruh nilai mata uang wajib bertipe `INTEGER` (Rupiah penuh), ID menggunakan **UUIDv7** (`TEXT PRIMARY KEY`), dan stempel waktu menggunakan `INTEGER` (*Unix Timestamp* ms).

| No | Nama Tabel | Kolom Kunci & Constraint | Aturan Invarian & Perilaku |
| :--- | :--- | :--- | :--- |
| 1 | `users` | `id`, `username` (`UNIQUE NOT NULL`), `name`, `role` (`'OWNER'` \| `'CASHIER'`), `password_hash` (`NOT NULL`), `pin_hash` (nullable), `is_active` (`0` \| `1`), `token_version` (`INTEGER >= 1`), `created_at` | Login menggunakan `username` + `password`. Perubahan password atau penonaktifan user menaikkan `token_version` untuk mencabut JWT aktif seketika. Penghapusan kasir yang memiliki transaksi wajib *soft-delete* (`is_active = 0`). |
| 2 | `attendance_logs` | `id`, `user_id` (`REFERENCES users(id)`), `username_snapshot`, `name_snapshot`, `login_at` (`INTEGER NOT NULL`), `logout_at` (nullable) | **Append-Only** saat login, dan menyematkan `logout_at` saat `POST /api/auth/logout` secara *silent* khusus akun `CASHIER`. Hanya dapat dibaca oleh `OWNER`. |
| 3 | `products` | `id`, `sku` (`UNIQUE`), `name`, `category` (7 enum), `inventory_type` (`'TRACKED_STOCK'` \| `'AVAILABILITY_ONLY'`), `sell_price` (`INTEGER >= 0`), `cost_price` (`INTEGER >= 0`), `stock_qty` (`REAL`), `unit`, `is_available` (`0` \| `1`), `image_url`, `version`, `updated_at` | `cost_price` (HPP) rahasia khusus `OWNER`. Dilindungi trigger `trg_prevent_negative_stock_update` yang menolak `stock_qty < 0` pada `TRACKED_STOCK`. |
| 4 | `discounts` | `id`, `name`, `scope` (`'PRODUCT'` \| `'CART'`), `product_id` (`REFERENCES products(id)`, `NULL` jika `'CART'`), `discount_type` (`'FIXED'` \| `'PERCENTAGE'`), `discount_value` (`INTEGER > 0`), `start_at`, `end_at`, `is_active` (`0` \| `1`), `created_at`, `updated_at` | Mengatur diskon per menu (`PRODUCT`) maupun per keranjang (`CART`). Perubahan diskon wajib menaikkan `catalog_version` di `system_meta`. |
| 5 | `system_meta` | `meta_key` (`PRIMARY KEY`), `meta_value`, `updated_at` | Menyimpan `catalog_version` untuk mekanisme *Zero-Read Sync*. |
| 6 | `customers` | `id`, `phone` (`UNIQUE`, `628...`), `name`, `membership_type` (`'KONCO'` \| `'KOMPENI'`), `visit_count` (`>= 1`), `total_spent` (`INTEGER >= 0`), `last_visit_at`, `created_at` | Memisahkan pelanggan perseorangan (`KONCO`) dan pemilik toko kopi B2B (`KOMPENI`). Di-*upsert* saat *checkout*. |
| 7 | `transactions` | `id`, `idempotency_key` (`UNIQUE`), `invoice_number` (`UNIQUE`, `KCK-YYMMDD-XXXX`), `cashier_id`, `customer_id`, `customer_name_snapshot`, `customer_phone_snapshot`, `customer_membership_snapshot` (`'KONCO'` \| `'KOMPENI'`), `order_type` (`'DINE_IN'` \| `'TAKEAWAY'`), `payment_method` (`'QRIS'` \| `'CASH'` \| `'TRANSFER'` \| `'TEMPO'`), `payment_reference`, `due_date` (`YYYY-MM-DD`, nullable), `subtotal_before_discount`, `discount_amount`, `discount_id`, `total_amount`, `total_cost_amount`, `cash_received`, `change_amount`, `status`, `order_status`, `order_completed_at`, `voided_at`, `void_reason`, `void_approved_by`, `created_at` | **Append-Only / Immutable** untuk nominal uang. Mendukung penjualan penuh maupun Tempo (`TEMPO`) beserta `due_date` WIB. |
| 8 | `transaction_items` | `id`, `transaction_id`, `product_id` (`NULL` untuk Menu Custom), `sku_snapshot` (`'CUSTOM'` untuk Menu Custom), `is_custom_item` (`0` \| `1`), `product_name_snapshot`, `category_snapshot`, `qty` (`REAL > 0`), `base_price_snapshot`, `discount_amount_snapshot`, `sell_price_snapshot`, `cost_price_snapshot`, `subtotal` | **Immutable**. Mendukung item katalog reguler maupun **Menu Custom** 1x keranjang (`is_custom_item = 1`, `product_id = NULL`, `cost_price_snapshot = 0`). |
| 9 | `void_requests` | `id`, `transaction_id`, `requested_by`, `reason`, `otp_hash`, `token_hash` (`UNIQUE`), `status`, `otp_attempts` (`INTEGER >= 0`), `expires_at` (`+300000` ms), `resolved_at`, `created_at` | Menyimpan hash SHA-256 OTP 6-digit, penghitung batas percobaan (`otp_attempts`), dan *One-Click Token* untuk otorisasi *Void* oleh *Owner*. |
| 10 | `inventory_logs` | `id`, `product_id`, `transaction_id`, `change_type` (`'SALE'` \| `'VOID_RETURN'` \| `'RESTOCK'` \| `'OPNAME_ADJUST'`), `qty_delta`, `stock_after`, `notes`, `created_by`, `created_at` | **Append-Only Audit Ledger** untuk pergerakan stok `TRACKED_STOCK`. |
| 11 | `expenses` | `id`, `idempotency_key` (`UNIQUE`), `description` (`NOT NULL`), `category` (`DEFAULT 'OPERATIONAL'`), `amount` (`INTEGER > 0`), `payment_method` (`'CASH'` \| `'QRIS'` \| `'TRANSFER'`), `status` (`'ACTIVE'` \| `'VOIDED'`), `voided_at`, `voided_by`, `voided_by_name_snapshot`, `created_by` (`REFERENCES users(id)`), `created_by_name_snapshot`, `created_at` | **Append-Only Expense Ledger**. Mencatat belanja mendadak oleh `CASHIER`/`OWNER`; pembatalan hanya diizinkan di hari WIB yang sama via `status = 'VOIDED'`. |
| 12 | `receivable_payments` | `id`, `transaction_id` (`REFERENCES transactions(id)`), `idempotency_key` (`UNIQUE`), `amount` (`INTEGER > 0`), `payment_date` (`YYYY-MM-DD`), `payment_method` (`'CASH'` \| `'QRIS'` \| `'TRANSFER'`), `notes`, `created_by`, `created_by_name_snapshot`, `created_at` | **Append-Only Receivable Ledger** untuk DP awal & cicilan/pelunasan piutang. Dilindungi trigger `trg_prevent_receivable_overpayment` terhadap *overpayment* maupun nota `VOIDED`/`VOID_PENDING`. |
| 13 | `due_date_logs` | `id`, `transaction_id` (`REFERENCES transactions(id)`), `old_due_date`, `new_due_date`, `reason`, `changed_by`, `changed_by_name_snapshot`, `changed_at` | **Append-Only Audit Log** setiap perubahan tanggal jatuh tempo (`due_date`) nota piutang. |
| 14 | `invoice_counters` | `date_key` (`PRIMARY KEY`, `YYMMDD` WIB), `last_seq` (`INTEGER >= 0`) | Counter atomik harian untuk penerbitan nomor struk `KCK-YYMMDD-XXXX` bebas *race condition*. |
| 15 | `product_images` | `key` (`PRIMARY KEY`), `data` (`BLOB NOT NULL`), `content_type`, `size_bytes`, `created_at` | Penyimpanan cadangan biner `.webp` ($\le 40\text{ KB}$) di D1 ketika binding Cloudflare R2 (`BUCKET`) tidak aktif. |
| 16 | `owner_password_otp_requests` | `id`, `user_id` (`REFERENCES users(id)`), `otp_hash`, `otp_attempts` (`INTEGER >= 0`), `status` (`'PENDING'` \| `'APPROVED'` \| `'EXPIRED'` \| `'REJECTED'`), `expires_at` (`+300000` ms), `resolved_at`, `created_at` | Menyimpan hash SHA-256 OTP 6-digit untuk otorisasi ganti password Owner via Telegram (*TTL* $5\text{ menit}$, batas salah $5\text{ kali}$, sekali pakai atomik). |

### Indeks & Trigger Tambahan Wajib:
- `CREATE INDEX idx_attendance_login_at ON attendance_logs(login_at DESC, user_id);`
- `CREATE INDEX idx_attendance_user_logout ON attendance_logs(user_id, logout_at, login_at DESC);`
- `CREATE INDEX idx_discounts_active_period ON discounts(is_active, start_at, end_at);`
- `CREATE INDEX idx_customers_membership_spent ON customers(membership_type, total_spent DESC);`
- `CREATE INDEX idx_expenses_created_at ON expenses(created_at DESC);`
- `CREATE INDEX idx_expenses_status_created_at ON expenses(status, created_at DESC);`
- `CREATE INDEX idx_transactions_tempo_due ON transactions(payment_method, status, due_date);`
- `CREATE INDEX idx_rec_pay_tx_date ON receivable_payments(transaction_id, payment_date ASC, created_at ASC);`
- `CREATE INDEX idx_due_date_logs_tx ON due_date_logs(transaction_id, changed_at DESC);`
- `CREATE INDEX idx_owner_pw_otp_user_status ON owner_password_otp_requests(user_id, status, expires_at DESC);`
- `trg_prevent_receivable_overpayment` (menolak pembayaran piutang pada transaksi `VOIDED` / `VOID_PENDING` atau melebihi `total_amount`).

---

## 2. Aturan Pemotongan Stok Atomik & Kenaikan `catalog_version` (D1)
Setiap perubahan produk (termasuk *bulk import* Excel), perubahan diskon (`discounts`), atau pemotongan stok `TRACKED_STOCK` wajib dieksekusi di dalam `db.batch()` bersama kenaikan `catalog_version`:

```sql
UPDATE system_meta
SET meta_value = CAST(CAST(meta_value AS INTEGER) + 1 AS TEXT),
    updated_at = ?1
WHERE meta_key = 'catalog_version';
```

---

## 3. Skema IndexedDB Lokal (`Dexie.js` — `KoncokuLocalDB` v2)
Di sisi *frontend* (`apps/web/src/db/`), `Dexie.js` menyimpan data lokal untuk menjamin pembacaan $< 10\text{ ms}$:
- **Tabel `products`:** Indeks `'id, &sku, name, category, is_available'` (tipe `LocalProduct`, **tanpa `cost_price`**).
- **Tabel `discounts`:** Indeks `'id, scope, product_id, is_active, start_at, end_at'` (tipe `LocalDiscount` untuk merender **Harga Coret** dan diskon keranjang secara instan di kasir).
- **Tabel `customers`:** Indeks `'id, &phone, name, membership_type'` (tipe `LocalCustomer` menyertakan `membership_type: 'KONCO' | 'KOMPENI'`).
- **Tabel `sync_meta`:** Indeks `'key'` (`'catalog_version'`).
- **Tabel `offline_tx_queue`:** Indeks `'idempotency_key, created_at, status'`.
