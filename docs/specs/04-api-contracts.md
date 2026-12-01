# 04 — Kontrak Endpoint API, Skema Zod, & Kode Error

> **Single Source of Truth:** Seluruh skema validasi Zod dan tipe request/response didefinisikan di `packages/shared/src/contracts.ts`. Dokumen ini menyajikan peta seluruh rute Hono.js (`apps/api/src/routes/`), aturan validasi kontrak, dan daftar kode error standar.

## 1. Daftar Lengkap Endpoint REST API (`Hono.js`)

| Method & Path | Aktor | Deskripsi & Perilaku Utama |
| :--- | :--- | :--- |
| `POST /api/auth/login` | Kasir / Owner | Menerima `{ username, password }`. Mengembalikan token sesi JWT & profil user. Jika `role === 'CASHIER'`, server otomatis menulis log ke `attendance_logs` secara *silent*. |
| `POST /api/auth/logout` | Kasir / Owner | Mencatat `logout_at` secara *silent* pada sesi aktif kasir di tabel `attendance_logs`. |
| `GET /api/catalog/sync?version=X` | Kasir / Owner | Membandingkan `version` dengan `catalog_version`. Mengembalikan `304 Not Modified` jika sama, atau `200 OK` (`{ version, products, discounts, customers }` tanpa `cost_price`). |
| `PATCH /api/catalog/products/:id/availability` | Kasir / Owner | Mengubah `is_available` (`0 \| 1`) dan opsional `stock_qty` saat buka shift / bahan habis. Menaikkan `catalog_version`. |
| `GET /api/customers/search?q=` | Kasir / Owner | Mencari pelanggan CRM berdasarkan potongan nomor WA atau nama (`LIMIT 20`). |
| `POST /api/transactions` | Kasir / Owner | Checkout atomik & idempoten (`idempotency_key`). Mendukung `order_type` (`DINE_IN`/`TAKEAWAY`), `membership_type` (`KONCO`/`KOMPENI`), Tempo (`is_tempo`, `due_date`, opsional `down_payment_amount`), diskon (`PRODUCT`/`CART`), **Menu Custom** 1x keranjang, serta 4 digit `payment_reference` wajib untuk `QRIS`. |
| `GET /api/transactions?limit=N` | Kasir / Owner | Mengambil daftar riwayat transaksi & antrean pesanan aktif beserta `items_summary`, `order_type`, `order_status`, ringkasan Tempo (`paid_amount`/`remaining_amount`), dan durasi pesanan. |
| `PATCH /api/transactions/:id/complete-order` | Kasir / Owner | Mengubah `order_status` menjadi `'COMPLETED'`, mencatat `order_completed_at`, dan menghitung `duration_minutes`. |
| `POST /api/expenses` | Kasir / Owner | Mencatat pengeluaran/belanja mendadak tengah shift (`idempotency_key`, `description`, `amount` integer, `payment_method`) ke tabel `expenses`. |
| `GET /api/expenses?from=&to=` | Kasir / Owner | Mengambil daftar pengeluaran operasional mendadak pada rentang waktu tertentu. |
| `POST /api/expenses/:id/void` | Kasir / Owner | Membatalkan (`status = 'VOIDED'`) pengeluaran mendadak yang dicatat pada hari WIB yang sama sambil menjaga buku besar *append-only*. |
| `GET /api/receivables?filter=&search=` | Kasir / Owner | Mengambil daftar piutang penjualan Tempo beserta status (`BELUM JATUH TEMPO`, `SEGERA JATUH TEMPO`, `LEWAT JATUH TEMPO`, `LUNAS`) dan ringkasan agregat. |
| `GET /api/receivables/:id` | Kasir / Owner | Mengambil detail nota piutang beserta riwayat pembayaran (`receivable_payments`) dan audit tanggal jatuh tempo (`due_date_logs`). |
| `POST /api/receivables/:id/payments` | Kasir / Owner | Mencatat pembayaran cicilan atau pelunasan piutang (*idempoten* & dilindungi trigger anti-*overpayment*). |
| `PATCH /api/receivables/:id/due-date` | Kasir / Owner | Mengubah tanggal jatuh tempo nota piutang (`due_date` WIB) dan menyimpan entri audit ke `due_date_logs`. |
| `GET /api/receipts/:invoice` | Publik | Mengembalikan data struk publik (`PublicReceiptSchema`) termasuk status DP/sisa Tempo tanpa membocorkan `cost_price` / `total_cost_amount`. |
| `GET /api/images/:key` | Publik | Menyajikan file gambar `.webp` produk dari Cloudflare R2 atau *fallback* tabel D1 `product_images`. |
| `POST /api/void/request` | Kasir / Owner | Membuat permohonan *void* (`VOID_PENDING`), mengirim OTP 6-digit & tautan *One-Click* ke *Owner*. |
| `GET /api/void/status/:requestId` | Kasir / Owner | Di-*polling* setiap $3\text{ detik}$ oleh modal kasir. |
| `POST /api/void/verify-otp` | Kasir / Owner | Memverifikasi `otp_code` 6-digit (dengan batas percobaan), membatalkan transaksi (`VOIDED`), dan mengembalikan stok katalog (`VOID_RETURN`). |
| `GET /api/void/approve-info?token=T` | Owner | Mengambil detail transaksi yang diajukan batal berdasarkan hash `token` (**Bebas mutasi DB**). |
| `POST /api/void/approve-one-click` | Owner | Memverifikasi `token` & masa berlaku ($5\text{ menit}$), lalu mengeksekusi pembatalan transaksi. |
| `GET / POST / PATCH / DELETE /api/admin/users` | Owner | CRUD akun kasir (`username`, `password` 4 digit angka, `name`, `is_active`). Kasir tanpa histori di-*hard delete*; kasir yang memiliki histori otomatis di-*soft delete* (`is_active = 0`). Perubahan password / penonaktifan menaikkan `token_version`. |
| `POST /api/admin/owner/profile/password-otp` | Owner | Membuat OTP 6 digit angka ($5\text{ menit}$, simpan hash SHA-256) dan mengirimkannya via Bot Telegram Owner sebelum penggantian password. Mengembalikan `{ otpRequestId, expiresAt }` tanpa membocorkan OTP mentah. |
| `GET / PATCH /api/admin/owner/profile` | Owner | Membaca dan memperbarui profil Owner aktif (`username`, `name`, `password`). Penggantian `password` **wajib** menyertakan `otp_request_id` dan `otp_code` 6 digit (maks. 5 percobaan), lalu menaikkan `token_version` & menerbitkan token baru. |
| `GET /api/admin/attendance?from=&to=` | Owner | Mengambil laporan riwayat jam login & logout kasir dari tabel `attendance_logs`. |
| `GET / POST / PATCH /api/admin/products` | Owner | CRUD katalog produk lengkap dengan `cost_price` (HPP) dan kenaikan atomik `catalog_version`. |
| `POST /api/admin/products/bulk-import` | Owner | Bulk *upsert* menu dari hasil parse file Excel (`SKU`, `Nama Item`, `Kategori`, `Tipe Inventory` [`AVAILABILITY_ONLY` / `TRACKED_STOCK`], `HPP`, `Harga Jual`, serta opsional `image_url` hasil kompresi `.webp < 40 KB` dari kolom `Nama File Foto`) dalam satu `db.batch()` dan menaikkan `catalog_version`. |
| `GET / POST / PATCH / DELETE /api/admin/discounts` | Owner | CRUD diskon/promosi (`scope`: `'PRODUCT' \| 'CART'`, `discount_type`: `'FIXED' \| 'PERCENTAGE'`, `discount_value`, `product_id`, `start_at`, `end_at`, `is_active`) dan menaikkan `catalog_version`. |
| `GET /api/admin/customers` | Owner | Mengembalikan `{ konco: CustomerEntity[], kompeni: CustomerEntity[] }` yang masing-masing telah diurutkan berdasarkan `total_spent DESC`. |
| `POST /api/admin/inventory/adjust` | Owner | Mutasi stok `RESTOCK` atau `OPNAME_ADJUST` khusus `TRACKED_STOCK`. |
| `POST /api/admin/upload-image` | Owner | Mengunggah gambar produk `image/webp` ($\le 40\text{ KB}$) ke Cloudflare R2 atau *fallback* D1 `product_images`, mengembalikan `{ url: '/api/images/...', key, size }`. |
| `GET /api/admin/reports/summary` | Owner | Ringkasan audit periode `[from, to]`: omzet, HPP, pengeluaran (`expenses` aktif), laba bersih (`net_margin`), perbandingan periode sebelumnya, *breakdown* pembayaran, dan *void*. |
| `GET /api/admin/reports/analytics` | Owner | Data grafik terfilter (`from`, `to`, `period`, `category`, `product_id`/`productId`, `payment_method`): *Pie Chart* (penjualan per item & beban pengeluaran) + *Line Chart* (`omzet`, `expenses`, `net_margin`). |
| `GET /api/admin/reports/raw-export?from=&to=` | Owner | Mengembalikan baris transaksi mentah (10 kolom standar dengan alokasi proporsional diskon keranjang) untuk diekspor menjadi file `.xlsx` di browser Owner. |

---

## 2. Peta Skema Zod Bersama (`packages/shared/src/contracts.ts`)

| Kelompok Domain | Nama Skema Ekspor di `@koncoku/shared` | Aturan Validasi Kunci |
| :--- | :--- | :--- |
| **Autentikasi & Kasir** | `LoginRequestSchema`, `AdminCreateUserSchema`, `AdminUpdateUserSchema`, `AdminUpdateOwnerProfileSchema`, `OwnerPasswordOtpResponseSchema` | `username` alfanumerik `3–50` karakter (lowercase); `password` login minimal `4` karakter, password CRUD kasir wajib **4 digit angka** (`/^\d{4}$/`), dan perubahan `password` Owner wajib menyertakan `otp_request_id` + `otp_code` 6 digit dari Telegram. |
| **Pelanggan & Pesanan** | `MembershipTypeSchema` (`'KONCO' \| 'KOMPENI'`), `OrderTypeSchema` (`'DINE_IN' \| 'TAKEAWAY'`) | Default `membership_type = 'KONCO'` dan `order_type = 'DINE_IN'`. |
| **Diskon & Promosi** | `DiscountScopeSchema`, `DiscountTypeSchema`, `AdminDiscountSchema`, `LocalDiscountSchema` | Jika `scope === 'PRODUCT'`, `product_id` wajib diisi. Jika `discount_type === 'PERCENTAGE'`, nilai wajib $1–100$. `end_at > start_at`. |
| **Keranjang & Checkout** | `CartItemInputSchema`, `CreateTransactionSchema` | Mendukung item katalog (`product_id`) maupun Menu Custom (`is_custom_item: true`, `custom_name`, `custom_price` integer $> 0$). Jika `is_tempo: true`, wajib `KOMPENI` & `due_date`. Jika `payment_method === 'QRIS'` (atau Tempo ber-DP QRIS), `payment_reference` wajib `/^\d{4}$/`. |
| **Piutang & Tempo** | `ReceivableFilterSchema`, `RecordReceivablePaymentSchema`, `UpdateDueDateSchema`, `IsoDateStringSchema` | Pembayaran cicilan wajib `idempotency_key` UUIDv7, `amount` integer $> 0$, `payment_date` (`YYYY-MM-DD` WIB), dan `payment_method` (`CASH` \| `QRIS` \| `TRANSFER`). |
| **Import & Pengeluaran** | `AdminBulkImportProductItemSchema`, `CreateExpenseSchema` | Validasi baris Excel wajib 6 kolom (`sku`, `name`, `category`, `inventory_type` [`AVAILABILITY_ONLY`/`TRACKED_STOCK`], `cost_price`, `sell_price`). Pengeluaran mewajibkan `amount` integer $> 0$. |
| **Analitik & Export** | `AnalyticsFilterQuerySchema`, `RawExportRowSchema` | Default `period = 'WEEKLY'`, `category = 'ALL'`, `product_id = 'ALL'`, `payment_method = 'ALL'`. |

---

## 3. Kode Error Standar Tambahan
- `400 QRIS_REFERENCE_REQUIRED`: Metode pembayaran `QRIS` wajib menyertakan tepat 4 digit angka referensi terakhir.
- `409 USERNAME_ALREADY_EXISTS`: Username kasir sudah digunakan oleh akun lain.
- `400 INVALID_EXCEL_ROW`: Data baris file Excel tidak memenuhi skema `SKU`, `Kategori`, `Jenis penyimpanan`, atau `HPP`.
