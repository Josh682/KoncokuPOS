# BACKLOG.md — Peta Jalan Implementasi Koncoku POS

> **Aturan Agen:** Kerjakan satu *milestone* per sesi. Ubah status `[ ]` menjadi `[~]` saat mulai bekerja, dan ubah menjadi `[x]` hanya setelah `npm run typecheck`, `npm run lint`, dan `npm run test` lulus $100\%$.

## Arsip Fondasi Selesai (Stages 1–6)
- [x] **Stage 1 (`M1.1–M1.2`):** Monorepo Workspace, Shared Zod Contracts (`packages/shared/`), & Migrasi Awal SQLite/D1 (`0001_init_schema.sql`).
- [x] **Stage 2 (`M2.1–M2.3`):** Backend Edge Core (Hono.js, Zero-Read Catalog Sync `304`, Checkout Atomik `db.batch()`, Notification Port, & Struk Publik).
- [x] **Stage 3 (`M3.1–M3.2`):** Local-First POS Frontend (`Dexie.js`, `IPosRepository`, Layout Kasir 65/35, 7 Kategori, & Keranjang `Zustand`).
- [x] **Stage 4 (`M4.1–M4.2`):** Integrasi Void 2-Tahap (Polling OTP + One-Click Approval Web) & Struk Digital WhatsApp (`/r/:invoice`).
- [x] **Stage 5 (`M5.1–M5.3`):** Owner Back-Office Awal, Mutasi `RESTOCK`/`OPNAME_ADJUST`, Kompresi R2 `< 40KB` WebP, & Worker `offline_tx_queue`.
- [x] **Stage 6 (`M6.1–M6.4`):** Kustomisasi Item (`Hot/Ice`, Gula, Es, Catatan), Antrean Pesanan Bar/Dapur (`/orders`), & Modal Stok Shift Kasir.

---

## Stage 7: Migrasi Skema v2, Kontrak Zod Baru, & Autentikasi Username/Password
- [x] **M7.1 — Pembaruan Kontrak Domain & Skema Zod (`packages/shared/src/domain.ts` & `contracts.ts`)**
  - Referensi: `AGENTS.md`, `docs/specs/01-schema-and-dexie.md`, `docs/specs/04-api-contracts.md`
  - Tambahkan tipe & validator Zod untuk: login `username/password` (password kasir 4 digit angka), CRUD kasir, `MembershipType` (`'KONCO' | 'KOMPENI'`), `OrderType` (`'DINE_IN' | 'TAKEAWAY'`), `DiscountEntity` (`'PRODUCT' | 'CART'`, `'FIXED' | 'PERCENTAGE'`), baris `Menu Custom` (`is_custom_item`, `CustomCartItemInputSchema`), kewajiban 4 digit referensi `QRIS` (`QrisReferenceSchema`, `/^\d{4}$/`), `ExpenseEntity`, bulk import Excel, dan query grafik/export laporan.
- [x] **M7.2 — Migrasi Database D1 ke 11 Tabel (`apps/api/migrations/0002_v2_features.sql`, `0001_init_schema.sql`, & `scripts/lib/applyMigrations.ts`)**
  - Referensi: `docs/specs/01-schema-and-dexie.md`
  - Tambahkan kolom `username` & `password_hash` pada `users`, `membership_type` pada `customers`, kolom `order_type`, `customer_membership_snapshot`, & diskon pada `transactions`/`transaction_items` (`product_id` nullable untuk Menu Custom), buat tabel baru `attendance_logs`, `discounts`, dan `expenses`, serta runner migrasi idempoten `scripts/lib/applyMigrations.ts` beserta unit test migrasinya.
- [x] **M7.3 — Login Username/Password, Silent Attendance Kasir, & CRUD Kasir oleh Owner (`apps/api/src/routes/auth.ts`, `adminUsers.ts`, & Login UI Web)**
  - Referensi: `docs/ARCHITECTURE.md`, `docs/specs/04-api-contracts.md`, `docs/specs/05-order-queue-and-backoffice.md`
  - Ubah `POST /api/auth/login` menggunakan `username` + `password` (verifikasi PBKDF2-SHA256 10.000 iterasi, TTL token kasir 12 jam setelah login) dan catat otomatis ke `attendance_logs` secara *silent* saat `CASHIER` login. Implementasikan `GET / POST / PATCH / DELETE /api/admin/users` (khusus `CASHIER` dengan password 4 digit angka; *soft-delete* `is_active = 0` jika memiliki histori), `GET /api/admin/attendance`, serta pembaruan login UI Web (`LoginModal`, `OwnerDashboardPage`, `authStore`, `posRepository`) ke `username` + `password` tanpa notifikasi absensi di kasir.

---

## Stage 8: Backend Diskon, Menu Custom, Belanja Mendadak, & Analitik/Excel API
- [x] **M8.1 — API Diskon Promosi, Sync Diskon Lokal, & Checkout v2 (`apps/api/src/routes/catalog.ts`, `transactions.ts`, `adminDiscounts.ts`, `admin.ts`)**
  - Referensi: `docs/specs/02-catalog-and-checkout.md`, `docs/specs/03-void-and-wa-receipt.md`, `docs/specs/04-api-contracts.md`
  - Implementasikan CRUD `/api/admin/discounts`, sertakan diskon aktif di `GET /api/catalog/sync`, dan perbarui `POST /api/transactions` (termasuk mengaitkan `QrisReferenceSchema` & `CustomCartItemInputSchema` pada `CreateTransactionSchema`) untuk menghitung ulang diskon ter-stack (`PRODUCT` terlebih dahulu lalu `CART`), memproses `Menu Custom` (`is_custom_item = 1`, `product_id = NULL`), menyimpan `order_type` (`DINE_IN`/`TAKEAWAY`) & `membership_type` (`KONCO`/`KOMPENI`), serta memvalidasi 4 digit `QRIS`.
- [x] **M8.2 — API Pengeluaran Mendadak, Bulk Import Menu, CRM 2-Membership, & Export/Grafik (`apps/api/src/routes/expenses.ts`, `adminReports.ts`, `admin.ts`)**
  - Referensi: `docs/specs/04-api-contracts.md`, `docs/specs/05-order-queue-and-backoffice.md`
  - Implementasikan `POST & GET /api/expenses` (Kasir & Owner), `POST /api/admin/products/bulk-import` (upsert SKU), `GET /api/admin/customers` (terpisah `konco` & `kompeni` urut `total_spent DESC`), `GET /api/admin/reports/raw-export` (10 kolom), dan `GET /api/admin/reports/analytics` (Pie Chart per item & Line Chart `omzet`, `expenses`, `net_margin` dengan filter `WEEKLY`/`MONTHLY`/`YEARLY`, kategori, & item).

---

## Stage 9: Revisi Antarmuka Kasir (`apps/web/`)
- [x] **M9.1 — Dexie v2 (`discounts` & `membership_type`) & Modal Belanja Mendadak**
  - Referensi: `docs/ARCHITECTURE.md`, `docs/DESIGN_SYSTEM.md`, `docs/specs/01-schema-and-dexie.md`
  - Perbarui `KoncokuLocalDB` & `posRepository.ts` untuk menyimpan `discounts` dan `membership_type` pelanggan, serta tambahkan modal `+ Belanja Mendadak` di header kasir.
- [x] **M9.2 — Harga Coret Diskon, Menu Custom 1x Keranjang, Membership/Order Type, & QRIS 4-Digit Wajib**
  - Referensi: `docs/DESIGN_SYSTEM.md`, `docs/specs/02-catalog-and-checkout.md`
  - Tampilkan **Harga Coret** pada `ProductCard` untuk menu yang sedang diskon, tambahkan modal `+ Menu Custom` (1x keranjang) di `cartStore`, tambahkan pemilih `Dine In / Takeaway` dan membership `Konco / Kompeni` di `ActiveCartPanel`, tampilkan potongan diskon keranjang, dan wajibkan input 4 digit kode referensi saat memilih pembayaran `QRIS`.

---

## Stage 10: Revisi Antarmuka Back-Office Owner (`apps/web/src/pages/OwnerDashboardPage.tsx`)
- [x] **M10.1 — Tab Diskon Promosi, Bulk Import Menu Excel, & Tab CRUD Kasir + Laporan Absensi**
  - Referensi: `docs/DESIGN_SYSTEM.md`, `docs/specs/05-order-queue-and-backoffice.md`
  - Bangun antarmuka manajemen diskon (`Rupiah`/`Persen`, `Per Menu`/`Per Keranjang`, periode aktif), fitur unggah file Excel (`.xlsx`) pada CRUD Menu dengan 6 kolom wajib (`SKU`, `Nama Item`, `Kategori`, `Tipe Inventory` [`AVAILABILITY_ONLY`/`TRACKED_STOCK`], `HPP`, `Harga Jual`), sub-panel Belanja Mendadak (`expenses`) pada Tab Restock & Stok Opname, serta tab pengelolaan akun kasir (PIN 4 digit) & tabel riwayat jam login kasir.
- [x] **M10.2 — Tab Customer 2-Membership (`Konco` & `Kompeni`), Export Laporan Raw Excel (10 Kolom), & Grafik Analitik**
  - Referensi: `docs/DESIGN_SYSTEM.md`, `docs/specs/05-order-queue-and-backoffice.md`
  - Bangun halaman Customer dengan 2 tabel terpisah (`KONCO` & `KOMPENI` urut `Total Expenses DESC`), fitur download laporan raw `.xlsx` 10 kolom per periode tanggal, serta dashboard grafik interaktif (**Pie Chart** penjualan per item & **Line Chart** Omzet, Pengeluaran, Net Margin) dengan filter global terpadu (`Mingguan` [Default]/`Bulanan`/`Tahunan`, Kategori, & Item).
