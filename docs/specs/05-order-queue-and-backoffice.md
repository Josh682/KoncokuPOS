# 05 — Antrean Bar, Pengeluaran Mendadak, & Back-Office Owner (Excel, Grafik, CRM, Absensi)

## 1. Antrean Pemenuhan Pesanan Bar/Dapur (`OrderStatus`)
1. **State Machine `order_status`:**
   - `'PROCESSING'` (Default saat *checkout*): Tampil di antrean aktif bar/dapur (`/orders`) beserta label `DINE_IN` / `TAKEAWAY`.
   - `'COMPLETED'`: Diselesaikan via `PATCH /api/transactions/:id/complete-order` (menolak transaksi `VOIDED`).
2. **Rumus Durasi Pemenuhan (*Lead Time*):**
   $$\text{duration\_minutes} = \max\left(1, \text{round}\left(\frac{\text{order\_completed\_at} - \text{created\_at}}{60000}\right)\right)$$
   - Pesanan `'PROCESSING'` dengan waktu tunggu $> 10\text{ menit}$ ditandai *badge* merah **`URGENT`**.

---

## 2. Pencatatan & Pembatalan Belanja Mendadak (`POST /api/expenses` & `POST /api/expenses/:id/void`)
1. **Aktor & Kasus Penggunaan:**
   - Baik `CASHIER` maupun `OWNER` dapat mencatat pengeluaran operasional darurat di tengah shift (contoh: beli es batu, air galon, gas, plastik kemasan).
2. **Aturan Buku Besar Pengeluaran (`expenses`):**
   - Bersifat **Append-Only** dan idempoten (`idempotency_key` UUIDv7). Pembatalan hanya mengubah `status = 'VOIDED'` pada catatan di hari WIB yang sama tanpa `DELETE`.
   - Menyimpan `description`, `amount` (`INTEGER > 0`), `payment_method` (`'CASH' | 'QRIS' | 'TRANSFER'`), `status` (`'ACTIVE' | 'VOIDED'`), `created_by`, dan `created_at`.
   - Hanya catatan berstatus `'ACTIVE'` pada periode laporan yang dijumlahkan ke dalam komponen **Pengeluaran** pada laporan keuangan dan grafik *Owner*.

---

## 3. Back-Office Owner: CRUD Kasir, Profil Owner, & Laporan Absensi Silent
1. **CRUD Akun Kasir (`/api/admin/users` — Khusus `OWNER`):**
   - Owner dapat menambah kasir baru (`username`, `password`, `name`), mereset password/mengubah nama, atau menonaktifkan akun.
   - Jika kasir yang dihapus sudah memiliki referensi di `transactions`, `inventory_logs`, atau `attendance_logs`, sistem otomatis melakukan *soft-delete* (`is_active = 0`) agar integritas buku besar historis tetap terjaga.
2. **Profil Owner Mandiri (`GET / PATCH /api/admin/owner/profile` & `POST /api/admin/owner/profile/password-otp`):**
   - Owner dapat melihat dan memperbarui `username`, `name`, atau `password` miliknya sendiri. Khusus penggantian `password`, sistem mengirim kode OTP 6 digit angka ke Telegram Owner ($5\text{ menit}$ *TTL*, maks. $5\text{ kali}$ salah) dan baru mengizinkan penyimpanan + menaikkan `token_version` setelah kode OTP valid diverifikasi.
3. **Pencatatan & Laporan Absensi Kasir (`attendance_logs`):**
   - Saat akun dengan `role === 'CASHIER'` berhasil login di `POST /api/auth/login`, server mencatat waktu login (`login_at`) dan saat logout di `POST /api/auth/logout` mencatat `logout_at` **tanpa mengirimkan notifikasi/pemberitahuan apa pun di layar kasir**.
   - Owner dapat memantau riwayat jam masuk/keluar kasir di halaman Owner melalui `GET /api/admin/attendance?from=&to=`.

---

## 4. Back-Office Owner: Bulk Import Menu via Excel (`.xlsx`)
1. **Format Kolom File Excel (`POST /api/admin/products/bulk-import`):**
   - File `.xlsx` / `.csv` yang diunggah pada halaman CRUD Menu diparse di browser menggunakan `SheetJS (xlsx)` dengan memetakan 6 kolom wajib + 1 kolom opsional berikut:
     - `SKU` $\rightarrow$ `sku` (kode unik produk)
     - `Nama Item` $\rightarrow$ `name`
     - `Kategori` $\rightarrow$ `category` (`COFFEE`, `NON_COFFEE`, `MANUAL_BREW`, `SNACK`, `ROASTED_BEANS`, `RAW_MATERIAL`, `TOOLS`)
     - `Tipe Inventory` (atau `Jenis penyimpanan`) $\rightarrow$ `inventory_type` (`TRACKED_STOCK` atau `AVAILABILITY_ONLY`, wajib diisi)
     - `HPP` $\rightarrow$ `cost_price` (`INTEGER >= 0`)
     - `Harga Jual` $\rightarrow$ `sell_price` (`INTEGER >= 0`, wajib diisi)
     - `Nama File Foto` *(Opsional)* $\rightarrow$ nama file foto lokal yang dicocokkan terhadap input multi-file di modal import, dikompresi ke `.webp < 40 KB`, dan diunggah bertahap (antrean 3 foto per giliran dengan opsi ulangi jika gagal) ke `/api/admin/upload-image` menjadi `image_url`.
2. **Eksekusi Batch Atomik:**
   - Server menjalankan *upsert* (`ON CONFLICT(sku) DO UPDATE`) di dalam satu `db.batch()` dan menaikkan `catalog_version` di `system_meta`. Saat *update*, `image_url` lama dipertahankan jika `image_url` baru tidak dikirim.

---

## 5. Back-Office Owner: Export Laporan Raw Excel & Diagram Analitik
1. **Export Laporan Penjualan Raw ke Excel (`GET /api/admin/reports/raw-export?from=&to=`):**
   - Mengekspor seluruh baris item dari transaksi berstatus `'COMPLETED'` pada rentang `[from, to]` ke file `.xlsx` dengan **10 kolom berurutan**:
     1. `Tanggal dan Waktu Transaksi` (`YYYY-MM-DD HH:mm:ss` WIB)
     2. `SKU` (`sku_snapshot` / `'CUSTOM'`)
     3. `Nama Item` (`product_name_snapshot`)
     4. `Jumlah Penjualan (Qty)` (`qty`)
     5. `Jumlah Penjualan (Rp)` (`sales_amount`: `subtotal` bersih baris item dengan alokasi proporsional diskon keranjang `CART` sehingga total baris Excel konsisten dengan omzet bersih)
     6. `Jumlah HPP` ($\text{round}(\text{qty} \times \text{cost\_price\_snapshot})$)
     7. `Net Margin` ($\text{sales\_amount} - \text{Jumlah HPP}$)
     8. `Nama Pelanggan` (`customer_name_snapshot || '-'`)
     9. `Membership Type` (`customer_membership_snapshot || '-'`)
     10. `Transaction ID` (`invoice_number`)
2. **Diagram Analitik Terpadu (`GET /api/admin/reports/analytics`):**
   - **Filter Global Reaktif:** Pilihan `from` / `to` (preset `WEEKLY` 7 hari, `MONTHLY` 28 hari, `YEARLY` 12 bulan, atau rentang kustom WIB), `category` (`'ALL'` / Kategori), `product_id` (`'ALL'` / Item), dan cross-filter `payment_method`.
   - **Sumbu Grafik & Granularitas Waktu (WIB + Penyelarasan Bucket Panjang):** Sumbu Y menunjukkan **nominal (Rp)**, sedangkan sumbu X menyesuaikan panjang rentang (`WEEKLY` harian dengan penggabungan otomatis $> 90\text{ hari}$; `MONTHLY` mingguan; `YEARLY` bulanan).
   - **Pie Chart (Penjualan per Item & Beban Pengeluaran):** Menampilkan distribusi penjualan per item serta pie pengeluaran (`expenses_pie_chart`, dikosongkan menjadi `[]` ketika filter kategori/item produk aktif agar biaya umum tidak tercampur dengan margin spesifik item).
   - **Line Chart (Grafik Garis Waktu):** Menampilkan 3 kurva waktu (`omzet`, `expenses`, `net_margin`) yang totalnya konsisten dengan ringkasan periode.

---

## 6. Back-Office Owner: Halaman Customer (2 Tabel Membership)
- Endpoint `GET /api/admin/customers` mengembalikan dua daftar terpisah berdasarkan `membership_type`:
  1. **Tabel Pelanggan `KONCO` (Perseorangan)**
  2. **Tabel Pelanggan `KOMPENI` (Owner Toko Kopi Lain / B2B)**
- Setiap tabel menampilkan kolom: **`Nama Customer`** (`name`), **`No HP`** (`phone`), dan **`Total Expenses (Rp)`** (`total_spent`), diurutkan dari nilai `total_spent` tertinggi ke terendah (`ORDER BY total_spent DESC`).

---

## 7. Daftar Piutang Tempo & Penagihan (`/receivables` & Tab Piutang Owner)
- Kasir (`/receivables`) maupun Owner (Tab **`Piutang`** di `/owner`) dapat memantau seluruh nota penjualan **`TEMPO`**, memfilter status (`ALL`, `NOT_DUE_YET`, `DUE_SOON`, `OVERDUE`, `PAID`), mencatat pembayaran cicilan/pelunasan (`POST /api/receivables/:id/payments`), serta mengubah tanggal jatuh tempo dengan alasan tercatat (`PATCH /api/receivables/:id/due-date`).
