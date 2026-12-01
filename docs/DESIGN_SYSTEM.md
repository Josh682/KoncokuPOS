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
   - **`Stok Shift`**, **`Antrean & Riwayat`** (`/orders`), dan **`Piutang`** (`/receivables`): Kontrol ketersediaan menu shift serta navigasi cepat ke antrean bar dan daftar piutang Tempo.
2. **Grid Kartu Produk & Visualisasi Harga Coret (Diskon):**
   - Jika produk memiliki diskon `PRODUCT` yang sedang aktif (`now` berada di antara `start_at` dan `end_at`), kartu produk wajib menampilkan:
     - *Badge* diskon berwarna ungu/oranye di sudut atas (contoh: `"Hemat 20%"` atau `"-Rp 3.000"`).
     - **Harga asli dicoret** (`line-through text-slate-400 text-xs`: `Rp 18.000`) tepat di atas/samping **Harga setelah diskon** (`font-bold text-emerald-600`: `Rp 15.000`).

### 2.2. Panel Kanan ($35\%$ Lebar): Keranjang, Membership, Tempo, & Validasi QRIS
1. **Pemilih Tipe Pembelian (`order_type`) & Membership (`KONCO` vs `KOMPENI`):**
   - *Segmented toggle* di atas form pelanggan: **`DINE_IN` (Makan di Tempat — Default)** atau **`TAKEAWAY` (Bungkus)**.
   - Pilihan jenis membership: **`KONCO`** (Perseorangan — Default) atau **`KOMPENI`** (B2B / *owner* toko kopi lain). Memilih `KOMPENI` otomatis mengunci `order_type = 'DINE_IN'` (tombol `Takeaway` dinonaktifkan) serta menampilkan toggle **`Penjualan Tempo`**.
   - Saat kasir mengetik $\ge 4\text{ digit}$ nomor WA dan memilih pelanggan dari *auto-complete* `Dexie.js`, kolom `Nama` dan pilihan `Membership` (`KONCO`/`KOMPENI`) otomatis terisi.
2. **Pemilih Metode Bayar, Tempo, & Kewajiban 4 Digit QRIS:**
   - **`QRIS`:** Input **`4 Digit Terakhir Kode Referensi QRIS`** bersifat **WAJIB (`required`, tepat 4 digit angka)**. Tombol Bayar dinonaktifkan hingga 4 digit terisi (juga berlaku jika Tempo memakai DP via QRIS $> 0$).
   - **`CASH`:** Tombol nominal cepat (**Uang Pas**, **Rp 50.000**, **Rp 100.000**) & kalkulasi kembalian *real-time*.
   - **`TRANSFER`:** Menampilkan info rekening *Owner* & input referensi opsional.
   - **`Tempo (Piutang — Khusus KOMPENI)`:** Menyediakan input `Tanggal Jatuh Tempo` (`due_date` wajib) dan `Uang Muka / DP` opsional via `CASH`, `QRIS`, atau `TRANSFER`.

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
2. **Dashboard Back-Office Owner (`/owner` — 8 Modul Tab Navigasi):**
   - **Tab 1 — `Ringkasan Laba & HPP` (`REPORTS`):** Filter tanggal global WIB (`7 Hari`, `28 Hari`, `12 Bulan`, atau rentang kustom), kartu Bento Omzet / Total Pengeluaran / Hero Net Margin, waterfall laba, rincian pembayaran (klik untuk *cross-filter*), **Panel Export Excel Raw** 10 kolom, **Diagram Pie Chart** & **Line Chart** (`Omzet`, `Pengeluaran`, `Net Margin`).
   - **Tab 2 — `Piutang` (`RECEIVABLES`):** Pemantauan nota Tempo, filter jatuh tempo (`OVERDUE`, `DUE_SOON`, `NOT_DUE_YET`, `PAID`), pencatatan pembayaran cicilan/pelunasan, & audit perubahan tanggal jatuh tempo.
   - **Tab 3 — `Katalog & Ketersediaan Cepat` (`CATALOG`):** Tabel produk + *toggle* cepat Ready/Habis + tombol **"Import Menu Excel"** (6 kolom wajib termasuk **`Tipe Inventory`** & **`Harga Jual`**, plus opsional **`Nama File Foto`** `.webp < 40 KB` via `/api/images/...`).
   - **Tab 4 — `Diskon & Promosi` (`DISCOUNTS`):** Form tambah/edit diskon (`Per Menu` / `Per Keranjang`, `Rupiah` / `Persen`, dan rentang periode aktif WIB).
   - **Tab 5 — `Database Customer` (`CUSTOMERS`):** Menampilkan **2 Tabel Terpisah** (`KONCO` dan `KOMPENI`) dengan kolom `Nama Customer`, `No HP`, dan `Total Expenses (Rp)` diurutkan descending.
   - **Tab 6 — `Restock & Stok Opname` (`INVENTORY`):** Form `RESTOCK` / `OPNAME_ADJUST`, form & riwayat belanja mendadak (`expenses` termasuk pembatalan hari ini), serta buku besar `inventory_logs`.
   - **Tab 7 — `Kasir & Absensi` (`CASHIERS`):** Tabel CRUD akun kasir (`Tambah Kasir`, `Edit Username/Password`, `Aktif/Nonaktif`) dan tabel riwayat absensi login & logout kasir.
   - **Tab 8 — `Profil Owner` (`PROFILE`):** Tampilan & pembaruan mandiri `username`, `name`, dan `password` Owner (penggantian `password` memicu modal verifikasi OTP 6 digit yang dikirim via Telegram Owner).
