# 04 — Kontrak Endpoint API, Skema Zod, & Kode Error

> **Single Source of Truth:** Seluruh skema validasi Zod dan tipe request/response didefinisikan di `packages/shared/src/contracts.ts`. Dokumen ini menyajikan peta seluruh rute Hono.js (`apps/api/src/routes/`), aturan validasi kontrak, dan daftar kode error standar.

## 1. Daftar Lengkap Endpoint REST API (`Hono.js`)

| Method & Path | Aktor | Deskripsi & Perilaku Utama |
| :--- | :--- | :--- |
| `POST /api/auth/login` | Kasir / Owner | Menerima `{ username, password }`. Mengembalikan token sesi & profil user. Jika `role === 'CASHIER'`, server otomatis menulis log ke `attendance_logs` secara *silent*. |
| `GET /api/catalog/sync?version=X` | Publik / Kasir | Membandingkan `version` dengan `catalog_version`. Mengembalikan `304 Not Modified` jika sama, atau `200 OK` (`{ version, products, discounts, customers }` tanpa `cost_price`). |
| `PATCH /api/catalog/products/:id/availability` | Kasir / Owner | Mengubah `is_available` (`0 \| 1`) dan opsional `stock_qty` saat buka shift / bahan habis. Menaikkan `catalog_version`. |
| `POST /api/transactions` | Kasir / Owner | Checkout atomik & idempoten (`idempotency_key`). Mendukung `order_type` (`DINE_IN`/`TAKEAWAY`), `membership_type` (`KONCO`/`KOMPENI`), diskon (`PRODUCT`/`CART`), **Menu Custom** 1x keranjang, serta mewajibkan 4 digit `payment_reference` untuk `QRIS`. |
| `GET /api/transactions?limit=N` | Kasir / Owner | Mengambil daftar riwayat transaksi & antrean pesanan aktif beserta `items_summary`, `order_type`, `order_status`, dan durasi pesanan. |
| `PATCH /api/transactions/:id/complete-order` | Kasir / Owner | Mengubah `order_status` menjadi `'COMPLETED'`, mencatat `order_completed_at`, dan menghitung `duration_minutes`. |
| `POST /api/expenses` | Kasir / Owner | Mencatat pengeluaran/belanja mendadak tengah shift (`idempotency_key`, `description`, `amount` integer, `payment_method`) ke tabel `expenses`. |
| `GET /api/expenses?from=&to=` | Kasir / Owner | Mengambil daftar pengeluaran operasional mendadak pada rentang waktu tertentu. |
| `GET /api/receipts/:invoice` | Publik | Mengembalikan data struk publik (`PublicReceiptSchema`) tanpa `cost_price` atau `total_cost_amount`. |
| `POST /api/void/request` | Kasir | Membuat permohonan *void* (`VOID_PENDING`), mengirim OTP 6-digit & tautan *One-Click* ke *Owner*. |
| `GET /api/void/status/:requestId` | Kasir | Di-*polling* setiap $3\text{ detik}$ oleh modal kasir. |
| `POST /api/void/verify-otp` | Kasir | Memverifikasi `otp_code` 6-digit, membatalkan transaksi (`VOIDED`), dan mengembalikan stok katalog (`VOID_RETURN`). |
| `GET /api/void/approve-info?token=T` | Owner | Mengambil detail transaksi yang diajukan batal berdasarkan hash `token` (**Bebas mutasi DB**). |
| `POST /api/void/approve-one-click` | Owner | Memverifikasi `token` & masa berlaku ($5\text{ menit}$), lalu mengeksekusi pembatalan transaksi. |
| `GET / POST / PATCH / DELETE /api/admin/users` | Owner | CRUD akun kasir (`username`, `password` 4 digit angka, `name`, `is_active`). Kasir tanpa histori di-*hard delete*; kasir yang memiliki histori otomatis di-*soft delete* (`is_active = 0`). Akun `OWNER` dilindungi dari mutasi. |
| `GET /api/admin/attendance?from=&to=` | Owner | Mengambil laporan riwayat jam login kasir dari tabel `attendance_logs`. |
| `GET / POST / PATCH /api/admin/products` | Owner | CRUD katalog produk lengkap dengan `cost_price` (HPP) dan kenaikan atomik `catalog_version`. |
| `POST /api/admin/products/bulk-import` | Owner | Bulk *upsert* menu dari hasil parse file Excel (`SKU`, `Nama Item`, `Kategori`, `Tipe Inventory` [`AVAILABILITY_ONLY` / `TRACKED_STOCK`], `HPP`, `Harga Jual`, serta opsional `image_url` hasil kompresi `.webp < 40 KB` dari kolom `Nama File Foto`) dalam satu `db.batch()` dan menaikkan `catalog_version`. |
| `GET / POST / PATCH / DELETE /api/admin/discounts` | Owner | CRUD diskon/promosi (`scope`: `'PRODUCT' \| 'CART'`, `discount_type`: `'FIXED' \| 'PERCENTAGE'`, `discount_value`, `product_id`, `start_at`, `end_at`, `is_active`) dan menaikkan `catalog_version`. |
| `GET /api/admin/customers` | Owner | Mengembalikan `{ konco: CustomerEntity[], kompeni: CustomerEntity[] }` yang masing-masing telah diurutkan berdasarkan `total_spent DESC`. |
| `POST /api/admin/inventory/adjust` | Owner | Mutasi stok `RESTOCK` atau `OPNAME_ADJUST` khusus `TRACKED_STOCK`. |
| `POST /api/admin/upload-image` | Owner | Mengunggah gambar produk `image/webp` ($\le 40\text{ KB}$) ke Cloudflare R2. |
| `GET /api/admin/reports/summary` | Owner | Ringkasan audit periode `[from, to]`: omzet, HPP, pengeluaran (`expenses`), laba bersih (`net_margin`), *breakdown* pembayaran, dan *void*. |
| `GET /api/admin/reports/analytics` | Owner | Data grafik terfilter (`period`: `'WEEKLY' \| 'MONTHLY' \| 'YEARLY'`, `category`, `productId`): *Pie Chart* (penjualan per item) & *Line Chart* (`omzet`, `expenses`, `net_margin`). |
| `GET /api/admin/reports/raw-export?from=&to=` | Owner | Mengembalikan baris transaksi mentah (10 kolom standar) untuk diekspor menjadi file `.xlsx` di browser Owner. |

---

## 2. Peta Skema Zod Bersama (`packages/shared/src/contracts.ts`)

| Kelompok Domain | Nama Skema Ekspor di `@koncoku/shared` | Aturan Validasi Kunci |
| :--- | :--- | :--- |
| **Autentikasi & Kasir** | `LoginRequestSchema`, `AdminCreateUserSchema`, `AdminUpdateUserSchema` | `username` alfanumerik `3–50` karakter (lowercase); `password` login minimal `4` karakter, dan password CRUD kasir wajib tepat **4 digit angka** (`/^\d{4}$/`). |
| **Pelanggan & Pesanan** | `MembershipTypeSchema` (`'KONCO' \| 'KOMPENI'`), `OrderTypeSchema` (`'DINE_IN' \| 'TAKEAWAY'`) | Default `membership_type = 'KONCO'` dan `order_type = 'DINE_IN'`. |
| **Diskon & Promosi** | `DiscountScopeSchema`, `DiscountTypeSchema`, `AdminDiscountSchema`, `LocalDiscountSchema` | Jika `scope === 'PRODUCT'`, `product_id` wajib diisi. Jika `discount_type === 'PERCENTAGE'`, nilai wajib $1–100$. `end_at > start_at`. |
| **Keranjang & Checkout** | `CartItemInputSchema`, `CreateTransactionSchema` | Mendukung item katalog (`product_id`) maupun Menu Custom (`is_custom_item: true`, `custom_name`, `custom_price` integer $> 0$). Jika `payment_method === 'QRIS'`, `payment_reference` wajib `/^\d{4}$/`. |
| **Import & Pengeluaran** | `AdminBulkImportProductItemSchema`, `CreateExpenseSchema` | Validasi baris Excel wajib 6 kolom (`sku`, `name`, `category`, `inventory_type` [`AVAILABILITY_ONLY`/`TRACKED_STOCK`], `cost_price`, `sell_price`). Pengeluaran mewajibkan `amount` integer $> 0$. |
| **Analitik & Export** | `AnalyticsFilterQuerySchema`, `RawExportRowSchema` | Default `period = 'WEEKLY'`, `category = 'ALL'`, `productId = 'ALL'`. |

---

## 3. Kode Error Standar Tambahan
- `400 QRIS_REFERENCE_REQUIRED`: Metode pembayaran `QRIS` wajib menyertakan tepat 4 digit angka referensi terakhir.
- `409 USERNAME_ALREADY_EXISTS`: Username kasir sudah digunakan oleh akun lain.
- `400 INVALID_EXCEL_ROW`: Data baris file Excel tidak memenuhi skema `SKU`, `Kategori`, `Jenis penyimpanan`, atau `HPP`.
