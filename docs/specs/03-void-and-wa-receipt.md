# 03 — Siklus Pembatalan (Void Flow), Membership CRM (Konco & Kompeni), & Struk WA

## 1. Pemisahan Tegas 2 Tahap Pembatalan Order

### Kondisi A: Sebelum Jadi Struk (`CART_DRAFT`)
- Status pesanan masih berada di memori lokal `Zustand` dan belum memiliki `invoice_number`.
- Kasir menekan tombol **"Batal / Kosongkan Keranjang"** $\rightarrow$ muncul *Modal Konfirmasi* $\rightarrow$ jika disetujui, keranjang (termasuk item *Menu Custom*) di-reset dan `idempotency_key` di-regenerasi secara lokal **tanpa memanggil API server**.

### Kondisi B: Sesudah Jadi Struk (`ISSUED_RECEIPT`)
Transaksi yang sudah berstatus `COMPLETED` di database **tidak bisa dibatalkan langsung oleh kasir** tanpa otorisasi *Owner*.

```mermaid
sequenceDiagram
    participant C as Layar Kasir (SPA)
    participant S as Hono Edge API + D1
    participant O as HP Owner (WA / Telegram)

    C->>S: 1. POST /api/void/request (txId, reason)
    Note over S: Buat OTP 6-digit + Token 5 menit.<br/>Simpan SHA-256 hash di void_requests.<br/>Ubah tx.status = VOID_PENDING.
    S-->>C: 201 Created (voidRequestId, expiresAt)
    S->>O: Kirim Ringkasan Struk + Kode OTP + Link One-Click

    par Jalur 1: One-Click Link oleh Owner
        O->>S: 2a. GET /api/void/approve-info?token=XYZ
        S-->>O: Tampilkan Kartu Detail Struk (Tanpa mutasi DB!)
        O->>S: 3a. POST /api/void/approve-one-click (token=XYZ)
    and Jalur 2: Kasir Ketik OTP dari Owner
        C->>S: 3b. POST /api/void/verify-otp (voidRequestId, otpCode)
    and Polling Layar Kasir (Tiap 3 Detik)
        loop Setiap 3 detik selama modal terbuka
            C->>S: GET /api/void/status/:voidRequestId
        end
    end

    Note over S: Saat 3a atau 3b valid & belum expired:<br/>1. tx.status = VOIDED<br/>2. Kembalikan stok TRACKED_STOCK (item katalog)<br/>3. Insert inventory_logs (VOID_RETURN, +qty)<br/>4. Kurangi customer.total_spent
    S-->>C: Status = APPROVED / VOIDED (Tutup modal otomatis)
```

---

## 2. Aturan Keamanan Void & Jurnal Balik
1. **Kerahasiaan OTP & Pembatasan Brute-Force:**
   - Database `void_requests` hanya menyimpan hasil hash SHA-256 (`otp_hash` dan `token_hash`) dengan masa berlaku `expires_at = created_at + 300_000` ($5\text{ menit}$) serta penghitung `otp_attempts`.
   - **DILARANG KERAS** mengembalikan `otp_code` atau `approval_token` mentah ke browser kasir. Nota berstatus `VOID_PENDING` / `VOIDED` diblokir dari pencatatan pembayaran piutang baru.
2. **Mitigasi Bot Link Preview (Anti-Prefetch Bug):**
   - Rute `GET /api/void/approve-info?token=...` **DILARANG** mengubah status database. Pembatalan hanya dieksekusi saat tombol konfirmasi memanggil `POST /api/void/approve-one-click`.
3. **Jurnal Balik Inventori & CRM Saat Void Disetujui:**
   - Ubah `transactions.status = 'VOIDED'`, isi `voided_at`, `void_reason`, dan `void_approved_by`.
   - Untuk setiap item transaksi yang merujuk ke produk katalog (`product_id != NULL`) bertipe `TRACKED_STOCK`, kembalikan `products.stock_qty = stock_qty + item.qty` dan sisipkan `inventory_logs` (`change_type = 'VOID_RETURN'`, `qty_delta = +item.qty`). Baris *Menu Custom* (`product_id == NULL`) tidak memengaruhi stok katalog.
   - Jika transaksi terhubung ke `customer_id`, kurangi `customers.total_spent = MAX(0, total_spent - total_amount)`.
   - Naikkan `catalog_version` di `system_meta`.

---

## 3. Dua Jenis Membership CRM (`KONCO` & `KOMPENI`) dan Struk Digital WA
Karena Koncoku beroperasi sebagai *Coffeeshop* sekaligus *B2B Supplier* untuk toko kopi lain, setiap pelanggan diklasifikasikan ke dalam 2 jenis membership:

1. **Definisi Membership (`MembershipType`):**
   - **`'KONCO'` (Default):** Pelanggan ritel / perseorangan yang membeli minuman atau produk untuk konsumsi sendiri.
   - **`'KOMPENI'`:** Pelanggan B2B / pemilik toko kopi lain yang membeli *roasted beans*, bahan baku, atau perlengkapan.
2. **Akuisisi & Auto-Complete di Kasir:**
   - Nomor WhatsApp dinormalisasi otomatis (`08xx` / `+628xx` $\rightarrow$ `628xx`).
   - Saat kasir mengetik $\ge 4\text{ digit}$ nomor WA, *auto-complete* dari tabel `customers` di `Dexie.js` mengisi otomatis `Nama Pelanggan` beserta pilihan `membership_type` (`KONCO` / `KOMPENI`).
   - Saat *checkout*, sistem melakukan *upsert* pada tabel `customers` (memperbarui `name`, `membership_type`, `visit_count + 1`, `total_spent + total_amount`, dan `last_visit_at`) serta menyimpan `customer_membership_snapshot` pada tabel `transactions`.
3. **Struk Digital Web (`/r/:invoice_number`) & Deep-Link WhatsApp:**
   - Menampilkan Nomor Invoice, Waktu, Kasir, Tipe Pesanan (`Dine In` / `Takeaway`), Nama Pelanggan, rincian item (termasuk harga coret diskon & *Menu Custom*), potongan diskon keranjang, Total Bayar, status Tempo (`due_date`, `paid_amount`, `remaining_amount` jika berlaku), dan Metode Bayar (**tanpa** membocorkan `cost_price` maupun badge internal membership di struk pelanggan).
