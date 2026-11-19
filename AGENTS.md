# AGENTS.md — Koncoku POS (Cafe, Roastery & B2B Supplier Edition)

## 1. Identitas & Misi Sistem
**Koncoku POS** adalah aplikasi *Point of Sale* (POS), manajemen B2B/B2C pelanggan (*Konco* & *Kompeni*), dan audit inventori/keuangan berarsitektur **Local-First SPA + Edge Serverless** untuk operasional Cafe & Roastery.
- **Target Biaya Operasional:** $\text{Rp } 0\text{ / bulan}$ (*Forever-Free Tier* di Cloudflare Pages, Workers, D1, R2, dan Telegram Bot API), namun $100\%$ siap dipindahkan ke VPS (*Portable*).

## 2. Enam Hukum Invarian Bisnis (DILARANG DILANGGAR)
1. **Zero-Latency Cashier Read ($< 10\text{ ms}$):** Pencarian produk, perpindahan kategori, kalkulasi tampilan harga coret diskon, dan *auto-complete* pelanggan di layar kasir **DILARANG** memanggil HTTP API ke server. Seluruhnya wajib bersumber dari `IndexedDB (Dexie.js)` di browser lokal.
2. **Zero-Trust Client Pricing:** Server **DILARANG** mempercayai `subtotal`, diskon, atau `total_amount` kiriman *frontend* untuk produk katalog. Saat *checkout*, *backend* wajib menghitung ulang harga jual, potongan diskon aktif (`PRODUCT` & `CART`), serta mengunci `sell_price_snapshot` dan `cost_price_snapshot` (HPP). Pengecualian hanya untuk baris **Menu Custom** (`product_id = NULL`, 1x keranjang) yang wajib divalidasi sebagai `INTEGER > 0`.
3. **Append-Only Financial & Operational Ledger:** Tabel `transactions`, `transaction_items`, `inventory_logs`, `expenses`, dan `attendance_logs` bersifat **Immutable** (dilarang menjalankan `DELETE` atau mengubah nominal lewat `UPDATE`). Pembatalan struk (*Void*) wajib mengubah status menjadi `VOIDED` dan menyisipkan baris jurnal balik (`VOID_RETURN`) pada `inventory_logs`.
4. **Integer Currency Only:** Seluruh nilai mata uang (Rupiah: harga, HPP, nominal diskon, belanja mendadak, total) wajib disimpan dan dihitung sebagai bilangan bulat `INTEGER` murni (contoh: `25000`, bukan `FLOAT`).
5. **Hybrid Inventory Behavior:**
   - `TRACKED_STOCK` (*Tools*, *Roasted Beans*, *Raw Material*, *Snack* kemasan): Stok numerik wajib dipotong secara atomik saat *checkout* dan dikembalikan saat *void*.
   - `AVAILABILITY_ONLY` (*Coffee*, *Non Coffee*, *Manual Brew*): Tidak memotong angka stok saat *checkout*; dikontrol lewat *toggle* `is_available` ($1$ = Ready, $0$ = Habis).
6. **Idempotent Mutations:** Setiap pembuatan transaksi dan pencatatan pengeluaran wajib menyertakan `idempotency_key` berbasis **UUIDv7** yang dibuat klien guna mencegah duplikasi saat koneksi Wi-Fi tidak stabil.

## 3. Tech Stack & Struktur Monorepo
- **Frontend:** React 19 (Vite SPA) + TypeScript + Tailwind CSS + Zustand + Dexie.js + SheetJS (`xlsx`) + SVG/Canvas Charts.
- **Backend:** Hono.js + TypeScript + Zod di atas Cloudflare Workers (kompatibel penuh dengan Node.js / Bun).
- **Database & Storage:** Cloudflare D1 (SQLite Edge, 11 tabel) + Cloudflare R2 (kompresi gambar klien `.webp` $< 40\text{ KB}$).
- **Notifikasi & Struk:** Telegram Bot API (Inline *One-Click Approve*) + WhatsApp Gateway Adapter + Deep-Link `wa.me`.

```text
koncoku-pos/
├── AGENTS.md                                # [Lapis 1] Hukum sistem & peta navigasi agen
├── BACKLOG.md                               # [Lapis 3] Pelacak milestone pembangunan
├── docs/                                    # [Lapis 2] Konteks modular sesuai tugas
│   ├── ARCHITECTURE.md                      # Topologi Local-First + Edge, RBAC, & Port/Adapter
│   ├── DESIGN_SYSTEM.md                     # Ergonomi kasir (65/35), harga coret, & dashboard Owner
│   └── specs/
│       ├── 01-schema-and-dexie.md           # Skema SQL D1 (11 tabel), Dexie.js, & Zero-Read Sync
│       ├── 02-catalog-and-checkout.md       # Katalog, Diskon, Menu Custom, QRIS 4-Digit, & Checkout
│       ├── 03-void-and-wa-receipt.md        # 2-Stage Cancel/Void, Membership CRM, & WA Receipt
│       ├── 04-api-contracts.md              # Kontrak Endpoint REST, Skema Zod, & Kode Error
│       └── 05-order-queue-and-backoffice.md # Antrean Bar, CRUD Kasir/Absen, Excel, Grafik, & Expense
├── packages/shared/ (symlink: shared/)      # [Lapis 3] Single Source of Truth: domain.ts & contracts.ts
├── apps/api/        (symlink: backend/)     # [Lapis 3] Aplikasi Hono.js, migrasi D1, & Notification Adapter
└── apps/web/        (symlink: frontend/)    # Aplikasi React 19, Dexie DB, Zustand store, & UI
```

## 4. Peta Navigasi Konteks (Selective Context Loading & Code-as-Docs)
> **INSTRUKSI WAJIB BAGI AGEN:** Jangan memuat seluruh isi folder `docs/` sekaligus. Muat hanya dokumen yang relevan dengan tugas di `BACKLOG.md` yang sedang dikerjakan:
1. Merancang struktur folder, *Repository/Adapter Pattern*, login `username/password`, CRUD kasir, atau *silent attendance* $\rightarrow$ Baca `docs/ARCHITECTURE.md` & `docs/specs/05-order-queue-and-backoffice.md`.
2. Membuat/memigrasi skema tabel D1 (11 tabel) atau sinkronisasi `Dexie.js` $\rightarrow$ Baca `docs/specs/01-schema-and-dexie.md` & `apps/api/migrations/`.
3. Membuat validasi *payload* Zod atau rute endpoint Hono.js $\rightarrow$ Baca `docs/specs/04-api-contracts.md` & `packages/shared/src/contracts.ts`.
4. Mengimplementasikan katalog, diskon (`PRODUCT`/`CART`), menu custom 1x keranjang, tipe pesanan (`DINE_IN`/`TAKEAWAY`), atau *checkout* atomik $\rightarrow$ Baca `docs/specs/02-catalog-and-checkout.md`.
5. Mengimplementasikan pembatalan struk (*Void*), membership pelanggan (`KONCO`/`KOMPENI`), atau Struk Digital WA $\rightarrow$ Baca `docs/specs/03-void-and-wa-receipt.md`.
6. Mengimplementasikan antrean pesanan (`/orders`), belanja mendadak (`expenses`), *Back-Office Owner* (import/export Excel, grafik analitik, absensi, diskon, CRM 2-tabel) $\rightarrow$ Baca `docs/specs/05-order-queue-and-backoffice.md`.
7. Mengerjakan komponen tampilan React/Tailwind $\rightarrow$ Baca `docs/DESIGN_SYSTEM.md`.

> **Aturan Single Source of Truth (Code-as-Docs):** Jadikan `packages/shared/src/domain.ts`, `packages/shared/src/contracts.ts`, dan `apps/api/migrations/` sebagai rujukan kebenaran utama struktur data. Saat menambah fitur, perbarui kontrak di `packages/shared/` terlebih dahulu.

## 5. Perintah Verifikasi Mandiri (Self-Verification Commands)
- **Typecheck:** `npm run typecheck` | **Test:** `npm run test` | **Linter:** `npm run lint`
