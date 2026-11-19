# 05 — Antrean Bar, Pengeluaran Mendadak, & Back-Office Owner (Excel, Grafik, CRM, Absensi)

## 1. Antrean Pemenuhan Pesanan Bar/Dapur (`OrderStatus`)
1. **State Machine `order_status`:**
   - `'PROCESSING'` (Default saat *checkout*): Tampil di antrean aktif bar/dapur (`/orders`) beserta label `DINE_IN` / `TAKEAWAY`.
   - `'COMPLETED'`: Diselesaikan via `PATCH /api/transactions/:id/complete-order` (menolak transaksi `VOIDED`).
2. **Rumus Durasi Pemenuhan (*Lead Time*):**
   $$\text{duration\_minutes} = \max\left(1, \text{round}\left(\frac{\text{order\_completed\_at} - \text{created\_at}}{60000}\right)\right)$$
   - Pesanan `'PROCESSING'` dengan waktu tunggu $> 10\text{ menit}$ ditandai *badge* merah **`URGENT`**.

---

## 2. Pencatatan Belanja / Pengeluaran Mendadak (`POST /api/expenses`)
1. **Aktor & Kasus Penggunaan:**
   - Baik `CASHIER` maupun `OWNER` dapat mencatat pengeluaran operasional darurat di tengah shift (contoh: beli es batu, air galon, gas, plastik kemasan).
2. **Aturan Buku Besar Pengeluaran (`expenses`):**
   - Bersifat **Append-Only** dan idempoten (`idempotency_key` UUIDv7).
   - Menyimpan `description`, `amount` (`INTEGER > 0`), `payment_method` (`'CASH' | 'QRIS' | 'TRANSFER'`), `created_by`, dan `created_at`.
   - Seluruh catatan `expenses` pada periode laporan dijumlahkan ke dalam komponen **Pengeluaran** pada laporan keuangan dan grafik garis *Owner*.

---

## 3. Back-Office Owner: CRUD Kasir & Laporan Absensi Silent
1. **CRUD Akun Kasir (`/api/admin/users` — Khusus `OWNER`):**
   - Owner dapat menambah kasir baru (`username`, `password`, `name`), mereset password/mengubah nama, atau menonaktifkan akun.
   - Jika kasir yang dihapus sudah memiliki referensi di `transactions`, `inventory_logs`, atau `attendance_logs`, sistem otomatis melakukan *soft-delete* (`is_active = 0`) agar integritas buku besar historis tetap terjaga.
2. **Pencatatan & Laporan Absensi Kasir (`attendance_logs`):**
   - Saat akun dengan `role === 'CASHIER'` berhasil login di `POST /api/auth/login`, server mencatat waktu login (`login_at`) ke tabel `attendance_logs` **tanpa mengirimkan notifikasi/pemberitahuan apa pun di layar kasir**.
   - Owner dapat memantau riwayat jam masuk kasir di halaman Owner melalui `GET /api/admin/attendance?from=&to=`.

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
     5. `Jumlah Penjualan (Rp)` (`subtotal` bersih baris item setelah diskon)
     6. `Jumlah HPP` ($\text{round}(\text{qty} \times \text{cost\_price\_snapshot})$)
     7. `Net Margin` ($\text{subtotal} - \text{Jumlah HPP}$)
     8. `Nama Pelanggan` (`customer_name_snapshot || '-'`)
     9. `Membership Type` (`customer_membership_snapshot || '-'`)
     10. `Transaction ID` (`invoice_number`)
2. **Diagram Analitik Terpadu (`GET /api/admin/reports/analytics`):**
   - **Filter Global Reaktif:** Pilihan `period` (**`'WEEKLY'` [Default]**, `'MONTHLY'`, `'YEARLY'`), `category` (**`'ALL'` [Default]** / Kategori), dan `productId` (**`'ALL'` [Default]** / Item). Saat salah satu filter diubah, kedua diagram langsung diperbarui serentak:
     - **Sumbu Grafik & Granularitas Waktu:** Sumbu Y menunjukkan **nominal (Rp)**, sedangkan sumbu X menunjukkan **rentang waktu sesuai filter** (**`WEEKLY`**: 1 titik/batang = **1 hari** selama 7 hari; **`MONTHLY`**: 1 titik/batang = **1 minggu** selama 4 minggu terakhir; **`YEARLY`**: 1 titik/batang = **1 bulan** selama 12 bulan terakhir).
     - **Pie Chart (Penjualan per Item):** Menampilkan distribusi penjualan per item (`sales_amount` dalam Rp, `total_qty`, dan persentase) berdasarkan filter aktif.
     - **Line Chart (Grafik Garis Waktu):** Menampilkan 3 kurva/seri berdasar nominal (Rp) per bucket waktu:
       $$\text{Omzet}_t = \sum \text{penjualan bersih}_t$$
       $$\text{Pengeluaran}_t = \sum \text{HPP terjual}_t + \sum \text{expenses}_t$$
       $$\text{Net Margin}_t = \text{Omzet}_t - \text{Pengeluaran}_t$$
       *(Catatan: Saat filter `category` atau `productId` spesifik dipilih, komponen `expenses` umum dapat disesuaikan atau ditampilkan proporsional/HPP item agar kurva tetap akurat).*

---

## 6. Back-Office Owner: Halaman Customer (2 Tabel Membership)
- Endpoint `GET /api/admin/customers` mengembalikan dua daftar terpisah berdasarkan `membership_type`:
  1. **Tabel Pelanggan `KONCO` (Perseorangan)**
  2. **Tabel Pelanggan `KOMPENI` (Owner Toko Kopi Lain / B2B)**
- Setiap tabel menampilkan kolom: **`Nama Customer`** (`name`), **`No HP`** (`phone`), dan **`Total Expenses (Rp)`** (`total_spent`), diurutkan dari nilai `total_spent` tertinggi ke terendah (`ORDER BY total_spent DESC`).
