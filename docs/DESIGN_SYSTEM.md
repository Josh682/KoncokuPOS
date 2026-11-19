# DESIGN_SYSTEM.md — Ergonomi Layar Kasir, Harga Coret, & Dashboard Analitik Owner

## 1. Prinsip Ergonomi Kasir: Kecepatan Tangan & Zero-Reload
Kasir bekerja dalam kondisi antrean ramai. Antarmuka wajib meminimalkan gerakan tangan, mendukung pintasan *keyboard*, dan memberikan umpan balik visual instan ($< 16\text{ ms}$, $1\text{ frame}$) setiap kali produk, diskon, atau tipe membership disentuh tanpa menunggu respons jaringan.

---

## 2. Tata Letak Split-Screen Kasir (Desktop & Tablet Landscape $\ge 1024\text{px}$)

```text
+--------------------------------------------------+----------------------------+
| [Koncoku] [+Menu Custom] [+Belanja] [Stok Shift] | KERANJANG (#KCK-Draft) [X] |
| [ / Cari nama kopi, SKU... ] [Antrean(2)] [Sync] | Tipe : (● Dine In)(Takeaway|
| (ALL)(COFFEE)(NON_COFFEE)(MANUAL_BREW)(SNACK)... | -------------------------- |
| +--------------+ +--------------+ +------------+ | 1x Kopi Susu Konco  15.000 |
| | [Diskon -3rb]| | [Foto/Inis.] | | [ Sisa 2 ] | |    ~Rp 18.000~ Ice, Low Sgr|
| | Kopi Susu    | | V60 Gayo     | | V60 Dripper| | 1x [CUSTOM] Kue Tart 45.000|
| | ~Rp 18.000~  | | Rp 25.000    | | Rp 145.000 | | -------------------------- |
| | Rp 15.000    | | [  Ready   ] | | [ Stok: 2] | | Member: (● Konco)(Kompeni) |
| | [  Ready   ] | +--------------+ +------------+ | No WA : [628123456789    ] |
| +--------------+                                 | Nama  : [Budi (Auto)     ] |
|                                                  | Bayar : (● QRIS)(CASH)(TF) |
|                                                  | Kode 4 Digit QRIS*: [4829] |
|                                                  | Diskon Keranjang : -Rp 5.000|
|                                                  | TOTAL : Rp 55.000          |
|                                                  | [ BAYAR & STRUK WA (Enter)]|
+--------------------------------------------------+----------------------------+
| <---------------- 65% Lebar Layar -------------> | <----- 35% Lebar Layar --> |
```

### 2.1. Header Navigasi & Panel Kiri ($65\%$ Lebar)
1. **Bar Aksi Cepat Header Kasir:**
   - **`+ Menu Custom`**: Membuka modal input cepat untuk menambahkan item *off-menu* (`Nama Menu` & `Harga Jual Rp`) yang hanya berlaku untuk **1 keranjang aktif** saat ini.
   - **`+ Belanja Mendadak`**: Membuka modal pencatatan pengeluaran darurat tengah shift (contoh: beli es batu/galon).
   - **`Stok Shift`** & **`Riwayat & Antrean`**: Kontrol ketersediaan menu shift & navigasi ke `/orders`.
2. **Grid Kartu Produk & Visualisasi Harga Coret (Diskon):**
   - Jika produk memiliki diskon `PRODUCT` yang sedang aktif (`now` berada di antara `start_at` dan `end_at`), kartu produk wajib menampilkan:
     - *Badge* diskon berwarna ungu/oranye di sudut atas (contoh: `"Hemat 20%"` atau `"-Rp 3.000"`).
     - **Harga asli dicoret** (`line-through text-slate-400 text-xs`: `Rp 18.000`) tepat di atas/samping **Harga setelah diskon** (`font-bold text-emerald-600`: `Rp 15.000`).

### 2.2. Panel Kanan ($35\%$ Lebar): Keranjang, Membership, & Validasi QRIS
1. **Pemilih Tipe Pembelian (`order_type`):**
   - *Segmented toggle* di atas daftar item: **`DINE_IN` (Makan di Tempat — Default)** atau **`TAKEAWAY` (Bungkus)**.
2. **Form Pelanggan & Membership (`KONCO` vs `KOMPENI`):**
   - Pilihan jenis membership pelanggan:
     - **`KONCO` (Default):** Pelanggan perseorangan.
     - **`KOMPENI`:** Pelanggan B2B / *owner* toko kopi lain.
   - Saat kasir mengetik $\ge 4\text{ digit}$ nomor WA dan memilih pelanggan dari *auto-complete* `Dexie.js`, kolom `Nama` dan pilihan `Membership` (`KONCO`/`KOMPENI`) otomatis terisi.
3. **Pemilih Metode Bayar & Kewajiban 4 Digit QRIS:**
   - **`QRIS`:** Input **`4 Digit Terakhir Kode Referensi QRIS`** bersifat **WAJIB (`required`, tepat 4 digit angka)**. Tombol Bayar dinonaktifkan hingga 4 digit terisi.
   - **`CASH`:** Tombol nominal cepat (**Uang Pas**, **Rp 50.000**, **Rp 100.000**) & kalkulasi kembalian *real-time*.
   - **`TRANSFER`:** Menampilkan info rekening *Owner* & input referensi opsional.

---

## 3. Aturan Indikator Visual Stok (Hybrid Inventory Badges)

| Tipe Inventori | Kondisi Data Produk | Warna & Teks Badge | Perilaku Kartu Produk |
| :--- | :--- | :--- | :--- |
| `AVAILABILITY_ONLY` | `is_available == 1` | Hijau (`#10B981`) — `"Ready"` | Aktif, dapat diklik masuk keranjang. |
| `AVAILABILITY_ONLY` | `is_available == 0` | Merah (`#EF4444`) — `"Habis"` | `opacity-50`, kursor `not-allowed`, klik dinonaktifkan. |
| `TRACKED_STOCK` | `stock_qty > 3` dan `is_available == 1` | Netral/Biru — `"Stok: {stock_qty} {unit}"` | Aktif; total kuantitas di keranjang dibatasi $\le \text{stock\_qty}$. |
| `TRACKED_STOCK` | `1 <= stock_qty <= 3` dan `is_available == 1` | Kuning Amber (`#F59E0B`) — `"Sisa {stock_qty}"` | Aktif dengan peringatan stok menipis. |
| `TRACKED_STOCK` | `stock_qty <= 0` atau `is_available == 0` | Merah (`#EF4444`) — `"Habis"` | `opacity-50`, kursor `not-allowed`, klik dinonaktifkan. |

---

## 4. Spesifikasi Halaman Login & Back-Office Owner (`/owner`)

1. **Halaman Login Terpadu (`Username` & `Password`):**
   - Form bersih dengan input `Username` dan `Password`. Untuk kasir, proses pencatatan jam masuk ke `attendance_logs` berjalan 100% di latar belakang (**dilarang menampilkan pesan/indikator bahwa absensi dicatat**).
2. **Dashboard Back-Office Owner (`/owner` — 6 Modul Navigasi):**
   - **Tab 1 — Analitik Grafik & Export Laporan Raw:**
     - **Bar Filter Global Analitik:** Dropdown `Periode` (**`Mingguan` [Default]**, `Bulanan`, `Tahunan`), `Kategori` (**`Semua Kategori` [Default]** / 7 Kategori), dan `Item` (**`Semua Item` [Default]** / Produk spesifik). Mengubah satu filter langsung memperbarui seluruh diagram secara reaktif.
     - **Diagram Pie Chart:** Proporsi penjualan per item.
     - **Diagram Garis (Line Chart):** Menampilkan 3 kurva waktu: **Omzet** (hijau), **Pengeluaran** (merah: HPP + belanja mendadak), dan **Net Margin** (biru).
     - **Panel Export Excel Raw:** Pemilih `Tanggal Awal` & `Tanggal Akhir` + tombol **"Download Excel Raw (.xlsx)"** yang menghasilkan tabel 10 kolom (`Tanggal & Waktu`, `SKU`, `Nama Item`, `Qty`, `Penjualan Rp`, `HPP`, `Net Margin`, `Nama Pelanggan`, `Membership Type`, `Transaction ID`).
   - **Tab 2 — Katalog Menu & Import Excel:**
     - Tabel produk + tombol **"Import Excel (.xlsx)"** (menerima kolom `SKU`, `Nama Item`, `Kategori`, `Jenis penyimpanan`, `HPP`, serta opsional `Harga Jual`) dengan pratinjau validasi sebelum disimpan.
   - **Tab 3 — Diskon & Promosi:**
     - Form tambah/edit diskon: cakupan (`Per Menu` / `Per Keranjang`), tipe (`Rupiah` / `Persen`), nilai diskon, pemilih menu (jika Per Menu), dan rentang tanggal periode aktif.
   - **Tab 4 — Database Customer (`KONCO` & `KOMPENI`):**
     - Menampilkan **2 Tabel Terpisah**: Tabel 1 khusus pelanggan **KONCO** dan Tabel 2 khusus pelanggan **KOMPENI**. Kolom wajib: `Nama Customer`, `No HP`, dan `Total Expenses (Rp)` yang diurutkan dari nominal terbesar (`DESC`).
   - **Tab 5 — Inventori & Pengeluaran Mendadak:**
     - Form `RESTOCK` / `OPNAME_ADJUST`, form & tabel pengeluaran mendadak (`expenses`), serta buku besar `inventory_logs`.
   - **Tab 6 — Akun Kasir & Laporan Absensi:**
     - Tabel CRUD akun kasir (`Tambah Kasir`, `Edit Username/Password`, `Aktif/Nonaktif`) dan tabel riwayat absensi login kasir (`Nama Kasir`, `Username`, `Waktu Login`).
