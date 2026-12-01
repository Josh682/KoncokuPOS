# ARCHITECTURE.md — Topologi Local-First SPA, Edge Serverless, & Port/Adapter

## 1. Diagram Alir Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Client["BROWSER KASIR / OWNER (Local-First SPA)"]
        UI["React 19 + Tailwind UI\n+ XLSX & Analytics Charts"]
        Zustand["Zustand Cart Store\n(UUIDv7, Custom Items, Discounts)"]
        Repo["IPosRepository\n(Data Abstraction)"]
        Dexie[("Dexie.js / IndexedDB\nProducts, Discounts, Customers, Queue")]
        UI <--> Zustand
        UI <--> Repo
        Repo <--> Dexie
    end

    subgraph Edge["CLOUDFLARE WORKERS / VPS (Hono.js API)"]
        API["Hono.js REST Router\n+ Zod Validator + RBAC"]
        NotifPort["INotificationProvider\n(Port Interface)"]
        D1[("Cloudflare D1 / SQLite\n16 Core, Ledger & Fallback Tables")]
        R2[("Cloudflare R2 / D1 Fallback\nWebP < 40KB")]
        API <--> D1
        API <--> R2
        API --> NotifPort
    end

    subgraph External["KANAL EKSTERNAL (Owner & Pelanggan)"]
        TG["Telegram Bot API\n(Inline 1-Click Approve)"]
        WA["WhatsApp Gateway / wa.me\n(Struk Digital & Audit)"]
    end

    Repo -- "1. Sync Version (Products + Discounts + Customers)\n2. Atomic Checkout & Ad-Hoc Expenses\n3. Silent Attendance on Login" --> API
    NotifPort --> TG
    NotifPort --> WA
```

---

## 2. Strategi Portabilitas & Anti-Vendor Lock-In

| Layer | Implementasi Forever-Free | Jalur Migrasi VPS (Zero Business Logic Change) |
| :--- | :--- | :--- |
| **Frontend Hosting & Proxy** | Cloudflare Pages (SPA Build + Functions Service Binding `/api/*` $\rightarrow$ `koncoku-api-production`) | Sajikan folder statis `dist/` via Nginx/Caddy + *reverse proxy* `/api` ke server Node/Bun. |
| **Client Storage** | `Dexie.js` (IndexedDB) + `Zustand` | $100\%$ berjalan di browser klien, tidak ada perubahan kode. |
| **Backend Compute** | Hono.js di Cloudflare Workers | Gunakan `@hono/node-server` atau adapter Bun di VPS tanpa mengubah rute API. |
| **Database** | Cloudflare D1 (SQLite Edge, 16 tabel) | Pindahkan skema SQLite ke `better-sqlite3` / `libSQL` di VPS. |
| **Object Storage** | Cloudflare R2 (dengan *fallback* otomatis ke tabel D1 `product_images`) | Gunakan endpoint S3-Compatible (MinIO / AWS S3) atau penyimpanan D1/SQLite yang sama. |
| **Notifikasi** | Telegram Bot API + `wa.me` | Ganti implementasi `INotificationProvider` ke container GOWA (WhatsApp Self-Hosted) atau Fonnte. |

---

## 3. Kontrak Abstraksi Wajib (Ports & Adapters)

### 3.1. Frontend Repository Port (`apps/web/src/services/posRepository.ts`)
Komponen React **dilarang keras** memanggil `fetch()` atau mengakses tabel `Dexie` secara langsung. Seluruh operasi wajib melewati antarmuka `IPosRepository`:

```typescript
export interface IPosRepository {
  // Autentikasi Username & Password
  login(username: string, password: string): Promise<LoginResponse>;

  // Katalog, Diskon Aktif, & Sinkronisasi Lokal (<10ms read)
  syncCatalogIfNeeded(): Promise<{ updated: boolean; version: number }>;
  searchProductsLocal(query: string, category: ProductCategory | 'ALL'): Promise<LocalProductWithDiscount[]>;
  getActiveCartDiscountsLocal(): Promise<LocalDiscount[]>;

  // CRM Lokal (Membership KONCO & KOMPENI)
  searchCustomersByPhonePrefix(partialPhone: string): Promise<LocalCustomer[]>;

  // Transaksi, Pengeluaran Mendadak, & Offline Resilience
  submitTransaction(payload: CreateTransactionInput): Promise<PublicReceiptData>;
  submitExpense(payload: CreateExpenseInput): Promise<ExpenseEntity>;

  // Alur Pembatalan (Void)
  requestVoid(payload: CreateVoidRequestInput): Promise<{ voidRequestId: string; expiresAt: number }>;
  verifyVoidOtp(voidRequestId: string, otpCode: string): Promise<{ status: 'VOIDED' }>;
  pollVoidStatus(voidRequestId: string): Promise<{ status: VoidRequestStatus }>;
}
```

### 3.2. Backend Notification Port (`apps/api/src/providers/notification.ts`)
Rute API Hono.js dilarang memanggil URL API Telegram atau WhatsApp secara langsung. Gunakan injeksi `INotificationProvider` yang dieksekusi di latar belakang menggunakan `executionCtx.waitUntil()` agar tidak memperlambat respons kasir:

```typescript
export interface INotificationProvider {
  sendVoidApprovalRequest(payload: VoidApprovalNotificationPayload): Promise<void>;
  sendOwnerAuditReceipt(receipt: OwnerAuditReceiptPayload): Promise<void>;
  sendOwnerPasswordOtp(payload: OwnerPasswordOtpNotificationPayload): Promise<void>;
}
```

---

## 4. Matriks Peran, Autentikasi, & Pencatatan Absensi Silent (RBAC)
1. **Autentikasi Username & Password:**
   - Seluruh pengguna (`CASHIER` dan `OWNER`) login melalui `POST /api/auth/login` menggunakan `username` (unik, *case-insensitive*) dan `password` (khusus akun `CASHIER`, password ditetapkan tepat **4 digit angka** `/^\d{4}$/`).
   - Verifikasi menggunakan Web Crypto `PBKDF2-SHA256` dengan salt acak 16-byte per user (`pbkdf2_sha256$<iter>$<salt>$<hash>`, default `10.000` iterasi yang dapat diubah tanpa migrasi) dan perbandingan *constant-time*.
   - **Masa Berlaku & Pencabutan JWT:** Token `CASHIER` berlaku **12 jam**, token `OWNER` berlaku **7 hari**. Setiap token menyematkan klaim `tv` (`token_version`) sehingga perubahan password atau penonaktifan akun langsung mencabut seluruh sesi lama seketika.
2. **Pencatatan Absensi Kasir Otomatis (*Silent Attendance*):**
   - Saat akun `CASHIER` login (`POST /api/auth/login`), server menyisipkan baris ke `attendance_logs` (`login_at`); saat logout (`POST /api/auth/logout`), server mengisi `logout_at`.
   - **Aturan Silent:** Respons login/logout dan antarmuka kasir **dilarang** menampilkan *toast*, *banner*, atau indikator apa pun bahwa jam kerja sedang dicatat. Data absensi eksklusif hanya dapat dilihat oleh `OWNER`.
3. **Tata Kelola Akun & Hak Akses:**
   - `CASHIER`: Membaca katalog & diskon, memilih tipe pesanan (`DINE_IN` / `TAKEAWAY`) & membership pelanggan (`KONCO` / `KOMPENI`), penjualan Tempo khusus `KOMPENI` & manajemen piutang (`/receivables`), menambah *Menu Custom* (1x keranjang), mencatat/membatalkan pengeluaran mendadak hari ini (`expenses`), mengatur ketersediaan stok shift, serta mengajukan *void*. **Dilarang** mengelola akun user, melihat HPP (`cost_price`), atau melihat log absensi.
   - `OWNER`: Memiliki seluruh akses `CASHIER`, ditambah **CRUD akun kasir & profil Owner** (`/api/admin/users`, `/api/admin/owner/profile`), manajemen diskon/promosi, *bulk import* menu via Excel, *export raw report* ke Excel, grafik analitik, tabel pelanggan `KONCO` vs `KOMPENI`, dan laporan absensi kasir.
