# 02 — Katalog, Diskon Harga Coret, Menu Custom, QRIS 4-Digit, & Checkout Atomik

## 1. Modul Katalog, Pencarian Lokal ($< 10\text{ ms}$), & Sinkronisasi Diskon
1. **7 Kategori Produk (+ Filter Virtual `ALL`):**
   - `ALL`, `COFFEE`, `NON_COFFEE`, `MANUAL_BREW`, `SNACK`, `ROASTED_BEANS`, `RAW_MATERIAL`, `TOOLS`.
2. **Sinkronisasi Katalog, Diskon, & Pelanggan (`GET /api/catalog/sync?version=X`):**
   - Memerlukan autentikasi (`CASHIER` atau `OWNER`). Jika `X == catalog_version` di `system_meta`, server mengembalikan `304 Not Modified`.
   - Jika berbeda, server mengembalikan `{ version, products, discounts, customers }` untuk disimpan ke `Dexie.js` (`KoncokuLocalDB`).
3. **Ketersediaan Menu & Stok Shift (`PATCH /api/catalog/products/:id/availability`):**
   - Kasir maupun Owner dapat mengubah `is_available` (`0 | 1`) dan `stock_qty` saat buka shift atau bahan habis.

---

## 2. Aturan Diskon Promosi (`PRODUCT` & `CART`) dan Harga Coret
Suatu diskon di tabel `discounts` dianggap **Aktif** pada waktu transaksi $t$ jika `is_active === 1` dan $\text{start\_at} \le t \le \text{end\_at}$:

1. **Diskon Per Menu (`scope === 'PRODUCT'`):**
   - Berlaku pada produk dengan `product_id` yang cocok (jika ada $>1$ diskon aktif pada produk yang sama, ambil potongan nominal terbesar):
     - Jika `discount_type === 'FIXED'`:
       $$\text{unit\_discount} = \min(\text{sell\_price}, \text{discount\_value})$$
     - Jika `discount_type === 'PERCENTAGE'` ($1 \le \text{discount\_value} \le 100$):
       $$\text{unit\_discount} = \text{round}\left(\frac{\text{sell\_price} \times \text{discount\_value}}{100}\right)$$
     - Harga jual efektif per unit:
       $$\text{effective\_sell\_price} = \text{sell\_price} - \text{unit\_discount}$$
   - **Tampilan Layar Kasir:** Kartu produk menampilkan harga asli tercoret (`sell_price`) dan harga efektif (`effective_sell_price`).
2. **Diskon Per Keranjang (`scope === 'CART'`):**
   - Dihitung terhadap total belanja kotor setelah diskon item ($\text{subtotal\_after\_item\_disc} = \sum \text{subtotal}_i$):
     - Jika `discount_type === 'FIXED'`:
       $$\text{cart\_discount} = \min(\text{subtotal\_after\_item\_disc}, \text{discount\_value})$$
     - Jika `discount_type === 'PERCENTAGE'`:
       $$\text{cart\_discount} = \text{round}\left(\frac{\text{subtotal\_after\_item\_disc} \times \text{discount\_value}}{100}\right)$$
     - Total tagihan akhir:
       $$\text{total\_amount} = \max(0, \text{subtotal\_after\_item\_disc} - \text{cart\_discount})$$

---

## 3. Menu Custom (1x Keranjang), Kustomisasi Item, & Tipe Pesanan
1. **Menu Custom 1x Keranjang (`is_custom_item = true`):**
   - Kasir dapat menginput menu di luar katalog utama dengan mengisi `custom_name` (wajib, $1–100\text{ karakter}$) dan `custom_price` (`INTEGER > 0`).
   - Menu Custom **hanya berlaku untuk 1 keranjang (1x pesanan)** yang sedang aktif dan **tidak** disimpan ke tabel `products`.
   - Di keranjang `Zustand`, baris Menu Custom menggunakan kunci `custom:${uuid}` dan saat *checkout* dikirim dengan `{ is_custom_item: true, custom_name, custom_price, qty, notes? }`.
2. **Kustomisasi Minuman & Catatan (`ItemCustomization`):**
   - Opsi `temperature` (`'HOT' | 'ICE'`), `sugar_level` (`'NO' | 'LOW' | 'NORMAL'`), `ice_level` (`'NO' | 'LOW' | 'NORMAL'`), dan `notes`.
   - Item reguler di keranjang digabungkan berdasarkan kombinasi unik `product_id + customization + notes`.
3. **Pilihan Tipe Pembelian (`order_type`) & Membership Customer (`membership_type`):**
   - Kasir memilih `order_type`: **`'DINE_IN'`** (Default) atau **`'TAKEAWAY'`**.
   - Kasir memilih `membership_type`: **`'KONCO'`** (Perseorangan — Default) atau **`'KOMPENI'`** (Owner toko kopi B2B).
   - Pada UI kasir (`cartStore` & `ActiveCartPanel`), memilih **`KOMPENI`** otomatis mengunci `order_type = 'DINE_IN'` dan membuka opsi penjualan **Tempo** (`is_tempo`).

---

## 4. Metode Pembayaran, Tempo, & Kewajiban Kode 4 Digit QRIS
1. **`QRIS` (Wajib 4 Digit Kode Referensi):**
   - `payment_reference` **WAJIB diisi** tepat **4 digit angka terakhir** kode referensi/RRN transaksi QRIS (`regex: /^\d{4}$/`). Request ditolak (`400 VALIDATION_ERROR`) jika kosong atau bukan 4 digit angka.
   - `cash_received = total_amount` dan `change_amount = 0`.
2. **`CASH` (Tunai):**
   - Wajib menyertakan `cash_received >= total_amount`, dengan `change_amount = cash_received - total_amount`.
3. **`TRANSFER`:**
   - `cash_received = total_amount`, `change_amount = 0`, dan `payment_reference` opsional.
4. **`TEMPO` (Piutang — Khusus Pelanggan `KOMPENI`):**
   - Diaktifkan lewat toggle `is_tempo: true` (atau `payment_method: 'TEMPO'`). Wajib menyertakan `customer.name`, `customer.membership_type === 'KOMPENI'`, dan `due_date` (`YYYY-MM-DD`).
   - Mendukung uang muka opsional (`0 <= down_payment_amount < total_amount`) via `CASH`, `QRIS` (wajib 4 digit `payment_reference` jika `down_payment_amount > 0`), atau `TRANSFER`. Jika `down_payment_amount > 0`, server otomatis mencatat baris pembuka pada tabel `receivable_payments`.

---

## 5. Urutan Eksekusi Checkout Atomik di Server (`POST /api/transactions`)
1. **Cek Idempotensi:** Jika `idempotency_key` sudah ada di `transactions`, kembalikan struk yang ada (`200 OK`).
2. **Zero-Trust Recalculation (Produk Katalog + Diskon + Menu Custom):**
   - Untuk setiap item katalog (`is_custom_item !== true`): ambil baris `products` dari D1, validasi `is_available === 1` dan stok agregat `TRACKED_STOCK` (`stock_qty >= totalQty`), lalu hitung `base_price_snapshot = product.sell_price`, potongan diskon `PRODUCT` aktif di server, `sell_price_snapshot = effective_sell_price`, dan `cost_price_snapshot = product.cost_price`.
   - Untuk setiap baris **Menu Custom** (`is_custom_item === true`): validasi `custom_price` sebagai `INTEGER > 0`, set `product_id = NULL`, `sku_snapshot = 'CUSTOM'`, `category_snapshot = 'CUSTOM'`, `base_price_snapshot = custom_price`, `sell_price_snapshot = custom_price`, dan `cost_price_snapshot = 0`.
   - Hitung potongan diskon `CART` aktif (jika `discount_id` dikirim atau diskon keranjang aktif berlaku), lalu kunci `subtotal_before_discount`, `discount_amount`, dan `total_amount`.
3. **Eksekusi `db.batch()` Atomik di D1:**
   - Naikkan counter harian `invoice_counters` (`YYMMDD` WIB) secara atomik untuk menghasilkan nomor invoice `KCK-YYMMDD-XXXX`.
   - *Upsert* `customers` beserta `membership_type` (`'KONCO'` / `'KOMPENI'`).
   - Simpan header `transactions` (`order_type`, `customer_membership_snapshot`, `due_date`, `status = 'COMPLETED'`, `order_status = 'PROCESSING'`) dan baris `transaction_items` (plus baris DP awal di `receivable_payments` bila Tempo dengan DP $> 0$).
   - Potong `stock_qty` untuk item katalog `TRACKED_STOCK`, catat `SALE` di `inventory_logs`, dan naikkan `catalog_version`.
