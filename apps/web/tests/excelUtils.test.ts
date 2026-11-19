import { describe, expect, it } from 'vitest';
import {
  buildRawSalesExportSheetObjects,
  matchPhotoFilesToRows,
  parseMenuSheetRows,
} from '../src/utils/excelUtils';

describe('Stage 10 Excel Utilities (Menu Bulk Import & Raw Sales Export)', () => {
  describe('parseMenuSheetRows (6 Kolom Wajib + Opsional Nama File Foto)', () => {
    it('parses valid 6-column rows including exact enum, human-friendly aliases, and optional Nama File Foto', () => {
      const result = parseMenuSheetRows([
        {
          SKU: 'COF-ESP-01',
          'Nama Item': 'Espresso Double',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 6500,
          'Harga Jual': 22000,
          'Nama File Foto': 'assets/espresso.jpg',
        },
        {
          SKU: 'BNS-KINT-250',
          'Nama Item': 'Kintamani Washed 250g',
          Kategori: 'Biji Kopi',
          'Jenis penyimpanan': 'Stok Dihitung',
          HPP: 'Rp 60.000',
          'Harga Jual': '110,000',
        },
      ]);

      expect(result.invalidCount).toBe(0);
      expect(result.validItems).toEqual([
        {
          sku: 'COF-ESP-01',
          name: 'Espresso Double',
          category: 'COFFEE',
          inventory_type: 'AVAILABILITY_ONLY',
          cost_price: 6500,
          sell_price: 22000,
        },
        {
          sku: 'BNS-KINT-250',
          name: 'Kintamani Washed 250g',
          category: 'ROASTED_BEANS',
          inventory_type: 'TRACKED_STOCK',
          cost_price: 60000,
          sell_price: 110000,
        },
      ]);
      expect(result.rows[0]?.imageFileName).toBe('espresso.jpg');
      expect(result.rows[1]?.imageFileName).toBeNull();
      expect(result.rows.every((r) => r.isValid)).toBe(true);
    });

    it('matches local multi-selected photo files to rows (exact, stem fallback, missing, ambiguous, unused, deduped)', () => {
      const parsed = parseMenuSheetRows([
        {
          SKU: 'SKU-1',
          'Nama Item': 'Latte',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 8000,
          'Harga Jual': 25000,
          'Nama File Foto': 'Latte.JPG',
        },
        {
          SKU: 'SKU-2',
          'Nama Item': 'Matcha Latte',
          Kategori: 'NON_COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 9000,
          'Harga Jual': 27000,
          'Nama File Foto': 'latte.jpg', // same photo referenced twice -> deduped upload
        },
        {
          SKU: 'SKU-3',
          'Nama Item': 'Americano',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 5000,
          'Harga Jual': 18000,
          'Nama File Foto': 'americano', // extensionless unique stem fallback
        },
        {
          SKU: 'SKU-4',
          'Nama Item': 'Cappuccino',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 8000,
          'Harga Jual': 24000,
          'Nama File Foto': 'capp', // ambiguous stem if both capp.jpg & capp.png exist
        },
        {
          SKU: 'SKU-5',
          'Nama Item': 'Croissant',
          Kategori: 'SNACK',
          'Tipe Inventory': 'TRACKED_STOCK',
          HPP: 10000,
          'Harga Jual': 22000,
          'Nama File Foto': 'croissant.webp', // missing in local files
        },
        {
          SKU: 'SKU-6',
          'Nama Item': 'Air Mineral',
          Kategori: 'NON_COFFEE',
          'Tipe Inventory': 'TRACKED_STOCK',
          HPP: 2000,
          'Harga Jual': 6000,
        },
      ]);

      const fLatte = new File([new Uint8Array(100)], 'latte.jpg', { type: 'image/jpeg' });
      const fAmericano = new File([new Uint8Array(100)], 'Americano.png', { type: 'image/png' });
      const fCapp1 = new File([new Uint8Array(100)], 'capp.jpg', { type: 'image/jpeg' });
      const fCapp2 = new File([new Uint8Array(100)], 'capp.png', { type: 'image/png' });
      const fExtra = new File([new Uint8Array(100)], 'extra.jpg', { type: 'image/jpeg' });

      const matchResult = matchPhotoFilesToRows(parsed.rows, [
        fLatte,
        fAmericano,
        fCapp1,
        fCapp2,
        fExtra,
      ]);

      expect(matchResult.matchedRowCount).toBe(3); // SKU-1, SKU-2, SKU-3
      expect(matchResult.missingRowCount).toBe(1); // SKU-5
      expect(matchResult.ambiguousRowCount).toBe(1); // SKU-4
      expect(matchResult.matchedUniqueFiles.map((m) => m.displayName)).toEqual([
        'latte.jpg',
        'Americano.png',
      ]);
      expect(matchResult.byRowNumber[2]?.status).toBe('MATCHED');
      expect(matchResult.byRowNumber[3]?.status).toBe('MATCHED');
      expect(matchResult.byRowNumber[4]?.status).toBe('MATCHED');
      expect(matchResult.byRowNumber[5]?.status).toBe('AMBIGUOUS');
      expect(matchResult.byRowNumber[6]?.status).toBe('MISSING');
      expect(matchResult.byRowNumber[7]?.status).toBe('NONE');
      expect(matchResult.unusedFiles.map((f) => f.name)).toEqual([
        'capp.jpg',
        'capp.png',
        'extra.jpg',
      ]);
    });

    it('rejects rows missing required Harga Jual or Tipe Inventory', () => {
      const result = parseMenuSheetRows([
        {
          SKU: 'COF-MISS-PRICE',
          'Nama Item': 'Kopi Tanpa Harga',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 8000,
          'Harga Jual': '',
        },
        {
          SKU: 'TOOL-MISS-INV',
          'Nama Item': 'V60 Dripper',
          Kategori: 'TOOLS',
          'Tipe Inventory': 'CUSTOM_INVALID',
          HPP: 45000,
          'Harga Jual': 95000,
        },
      ]);

      expect(result.invalidCount).toBe(2);
      expect(result.validItems).toHaveLength(0);
      expect(result.rows[0]?.errors).toContain('Harga Jual wajib diisi');
      expect(result.rows[1]?.errors).toContain(
        'Tipe Inventory wajib diisi: AVAILABILITY_ONLY atau TRACKED_STOCK'
      );
    });

    it('rejects decimal or negative Rupiah integers in HPP or Harga Jual', () => {
      const result = parseMenuSheetRows([
        {
          SKU: 'COF-DEC-01',
          'Nama Item': 'Menu Desimal',
          Kategori: 'COFFEE',
          'Tipe Inventory': 'AVAILABILITY_ONLY',
          HPP: 8500.5,
          'Harga Jual': -20000,
        },
      ]);

      expect(result.invalidCount).toBe(1);
      expect(result.validItems).toHaveLength(0);
      expect(result.rows[0]?.errors).toContain('HPP harus bilangan bulat >= 0');
      expect(result.rows[0]?.errors).toContain('Harga Jual harus bilangan bulat >= 0');
    });
  });

  describe('buildRawSalesExportSheetObjects (10 Kolom Laporan Raw)', () => {
    it('maps RawExportRow objects strictly to the 10 Indonesian Excel columns', () => {
      const sheetRows = buildRawSalesExportSheetObjects([
        {
          transaction_datetime: '2026-11-15 10:30:00 WIB',
          sku: 'COF-LAT-01',
          item_name: 'Cafe Latte',
          qty: 2,
          sales_amount: 50000,
          hpp_amount: 18000,
          net_margin: 32000,
          customer_name: 'Kedai Kopi Nusantara',
          membership_type: 'KOMPENI',
          transaction_id: 'trx-1001',
        },
      ]);

      expect(sheetRows).toHaveLength(1);
      expect(Object.keys(sheetRows[0]!)).toEqual([
        'Tanggal & Waktu Transaksi',
        'SKU',
        'Nama Item',
        'Jumlah Penjualan (Qty)',
        'Jumlah Penjualan (Rp)',
        'Jumlah HPP (Rp)',
        'Net Margin (Rp)',
        'Nama Pelanggan',
        'Membership Type',
        'Transaction-ID',
      ]);
      expect(sheetRows[0]).toEqual({
        'Tanggal & Waktu Transaksi': '2026-11-15 10:30:00 WIB',
        SKU: 'COF-LAT-01',
        'Nama Item': 'Cafe Latte',
        'Jumlah Penjualan (Qty)': 2,
        'Jumlah Penjualan (Rp)': 50000,
        'Jumlah HPP (Rp)': 18000,
        'Net Margin (Rp)': 32000,
        'Nama Pelanggan': 'Kedai Kopi Nusantara',
        'Membership Type': 'KOMPENI',
        'Transaction-ID': 'trx-1001',
      });
    });
  });
});
