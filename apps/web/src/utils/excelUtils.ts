import {
  AdminBulkImportProductItemSchema,
  type AdminBulkImportProductItem,
  type InventoryType,
  type ProductCategory,
  type RawExportRow,
} from '@koncoku/shared';

export interface ParsedMenuImportRow {
  rowNumber: number;
  sku: string;
  name: string;
  categoryLabel: string;
  inventoryTypeLabel: string;
  costPriceLabel: string;
  sellPriceLabel: string;
  imageFileName: string | null;
  item?: AdminBulkImportProductItem;
  errors: string[];
  isValid: boolean;
}

export interface ParseMenuImportResult {
  rows: ParsedMenuImportRow[];
  validItems: AdminBulkImportProductItem[];
  invalidCount: number;
}

export type PhotoMatchStatus = 'NONE' | 'MATCHED' | 'MISSING' | 'AMBIGUOUS';

export interface MatchedPhotoEntry {
  rowNumber: number;
  sku: string;
  requestedName: string | null;
  status: PhotoMatchStatus;
  file?: File;
  matchKey?: string;
}

export interface MatchPhotoFilesResult {
  byRowNumber: Record<number, MatchedPhotoEntry>;
  matchedUniqueFiles: Array<{ key: string; displayName: string; file: File }>;
  unusedFiles: File[];
  matchedRowCount: number;
  missingRowCount: number;
  ambiguousRowCount: number;
}

const CATEGORY_ALIASES: Record<string, ProductCategory> = {
  COFFEE: 'COFFEE',
  KOPI: 'COFFEE',
  NON_COFFEE: 'NON_COFFEE',
  NONCOFFEE: 'NON_COFFEE',
  NON_KOPI: 'NON_COFFEE',
  MANUAL_BREW: 'MANUAL_BREW',
  MANUALBREW: 'MANUAL_BREW',
  SNACK: 'SNACK',
  MAKANAN: 'SNACK',
  MAKANAN_RINGAN: 'SNACK',
  ROASTED_BEANS: 'ROASTED_BEANS',
  ROASTEDBEANS: 'ROASTED_BEANS',
  BEANS: 'ROASTED_BEANS',
  BIJI_KOPI: 'ROASTED_BEANS',
  RAW_MATERIAL: 'RAW_MATERIAL',
  RAWMATERIAL: 'RAW_MATERIAL',
  BAHAN_BAKU: 'RAW_MATERIAL',
  TOOLS: 'TOOLS',
  ALAT: 'TOOLS',
  ALAT_KOPI: 'TOOLS',
};

const INVENTORY_TYPE_ALIASES: Record<string, InventoryType> = {
  TRACKED_STOCK: 'TRACKED_STOCK',
  TRACKEDSTOCK: 'TRACKED_STOCK',
  TRACKED: 'TRACKED_STOCK',
  STOK_DIHITUNG: 'TRACKED_STOCK',
  DIHITUNG: 'TRACKED_STOCK',
  AVAILABILITY_ONLY: 'AVAILABILITY_ONLY',
  AVAILABILITYONLY: 'AVAILABILITY_ONLY',
  AVAILABLE_ONLY: 'AVAILABILITY_ONLY',
  SIAP_SAJI: 'AVAILABILITY_ONLY',
  READY_ONLY: 'AVAILABILITY_ONLY',
};

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s\-()]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildNormalizedRowLookup(rawRow: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    out[normalizeHeaderKey(k)] = v;
  }
  return out;
}

function pickCell(lookup: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(lookup, key)) {
      const val = lookup[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return val;
      }
    }
  }
  return undefined;
}

export function normalizeCategoryInput(raw: unknown): ProductCategory | null {
  if (raw === undefined || raw === null) return null;
  const normalized = String(raw)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return CATEGORY_ALIASES[normalized] ?? null;
}

export function normalizeInventoryTypeInput(raw: unknown): InventoryType | null {
  if (raw === undefined || raw === null) return null;
  const normalized = String(raw)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return INVENTORY_TYPE_ALIASES[normalized] ?? null;
}

export function parseRupiahIntegerCell(
  raw: unknown,
  fieldLabel: string
): { value: number } | { error: string } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { error: `${fieldLabel} wajib diisi` };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) {
      return { error: `${fieldLabel} harus bilangan bulat >= 0` };
    }
    return { value: raw };
  }

  const trimmed = String(raw).trim();
  // Accept integers or thousand-grouped Indonesian/US currency strings (e.g. "Rp 15.000", "15,000", "15000")
  const match = /^(?:rp\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)$/i.exec(trimmed);
  if (!match) {
    return { error: `${fieldLabel} harus angka Rupiah bulat valid (tanpa desimal/minus)` };
  }

  const digitsOnly = match[1]!.replace(/[.,]/g, '');
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { error: `${fieldLabel} melebihi batas integer valid` };
  }
  return { value: parsed };
}

export function normalizeExcelPhotoFilename(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const segments = trimmed.split(/[/\\]+/).filter(Boolean);
  const basename = segments[segments.length - 1]?.trim() ?? '';
  return basename.length > 0 ? basename : null;
}

function stripFileExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  return dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
}

/**
 * Pure parser & validator for SheetJS worksheet JSON rows.
 * Enforces 6 mandatory fields: SKU, Nama Item, Kategori, Tipe Inventory (AVAILABILITY_ONLY / TRACKED_STOCK), HPP, Harga Jual.
 * Optionally parses Nama File Foto for local multi-file photo matching.
 */
export function parseMenuSheetRows(rawRows: Array<Record<string, unknown>>): ParseMenuImportResult {
  const rows: ParsedMenuImportRow[] = [];
  const validItems: AdminBulkImportProductItem[] = [];
  let invalidCount = 0;

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // Excel row index (row 1 is header)
    const lookup = buildNormalizedRowLookup(rawRow);

    const rawSku = pickCell(lookup, ['sku', 'kode_sku', 'kode_produk']);
    const rawName = pickCell(lookup, ['nama_item', 'nama', 'nama_produk', 'name', 'item_name']);
    const rawCategory = pickCell(lookup, ['kategori', 'category']);
    const rawInventoryType = pickCell(lookup, [
      'tipe_inventory',
      'inventory_type',
      'tipe_inventori',
      'jenis_penyimpanan',
    ]);
    const rawCost = pickCell(lookup, ['hpp', 'modal', 'cost_price', 'harga_pokok']);
    const rawSell = pickCell(lookup, ['harga_jual', 'sell_price', 'harga']);
    const rawPhotoFile = pickCell(lookup, [
      'nama_file_foto',
      'file_foto',
      'foto',
      'image_file',
      'image_filename',
      'gambar',
    ]);

    const sku = rawSku !== undefined ? String(rawSku).trim() : '';
    const name = rawName !== undefined ? String(rawName).trim() : '';
    const category = normalizeCategoryInput(rawCategory);
    const inventoryType = normalizeInventoryTypeInput(rawInventoryType);
    const costResult = parseRupiahIntegerCell(rawCost, 'HPP');
    const sellResult = parseRupiahIntegerCell(rawSell, 'Harga Jual');
    const imageFileName = normalizeExcelPhotoFilename(rawPhotoFile);

    const errors: string[] = [];
    if (!sku) errors.push('SKU wajib diisi');
    if (!name) errors.push('Nama Item wajib diisi');
    if (!category) {
      errors.push(
        'Kategori wajib salah satu dari COFFEE, NON_COFFEE, MANUAL_BREW, SNACK, ROASTED_BEANS, RAW_MATERIAL, TOOLS'
      );
    }
    if (!inventoryType) {
      errors.push('Tipe Inventory wajib diisi: AVAILABILITY_ONLY atau TRACKED_STOCK');
    }
    if ('error' in costResult) errors.push(costResult.error);
    if ('error' in sellResult) errors.push(sellResult.error);

    let validatedItem: AdminBulkImportProductItem | undefined;
    if (
      errors.length === 0 &&
      category &&
      inventoryType &&
      'value' in costResult &&
      'value' in sellResult
    ) {
      const schemaResult = AdminBulkImportProductItemSchema.safeParse({
        sku,
        name,
        category,
        inventory_type: inventoryType,
        cost_price: costResult.value,
        sell_price: sellResult.value,
      });
      if (!schemaResult.success) {
        errors.push(schemaResult.error.errors[0]?.message || 'Baris tidak sesuai skema');
      } else {
        validatedItem = schemaResult.data;
        validItems.push(schemaResult.data);
      }
    }

    const isValid = errors.length === 0 && Boolean(validatedItem);
    if (!isValid) invalidCount += 1;

    rows.push({
      rowNumber,
      sku,
      name,
      categoryLabel: category ?? (rawCategory !== undefined ? String(rawCategory).trim() : '-'),
      inventoryTypeLabel:
        inventoryType ?? (rawInventoryType !== undefined ? String(rawInventoryType).trim() : '-'),
      costPriceLabel:
        'value' in costResult
          ? String(costResult.value)
          : rawCost !== undefined
            ? String(rawCost)
            : '-',
      sellPriceLabel:
        'value' in sellResult
          ? String(sellResult.value)
          : rawSell !== undefined
            ? String(rawSell)
            : '-',
      imageFileName,
      item: validatedItem,
      errors,
      isValid,
    });
  });

  return { rows, validItems, invalidCount };
}

/**
 * Matches locally selected photo files to parsed Excel rows using optional Nama File Foto.
 * Case-insensitive exact filename match takes precedence, falling back to unique extensionless stem match.
 */
export function matchPhotoFilesToRows(
  rows: ParsedMenuImportRow[],
  files: File[]
): MatchPhotoFilesResult {
  const dedupedByLowerName = new Map<string, File>();
  for (const file of files) {
    const key = file.name.trim().toLowerCase();
    if (key) {
      dedupedByLowerName.set(key, file);
    }
  }

  const byStemLower = new Map<string, File[]>();
  for (const file of dedupedByLowerName.values()) {
    const stem = stripFileExtension(file.name.trim()).toLowerCase();
    const list = byStemLower.get(stem) ?? [];
    list.push(file);
    byStemLower.set(stem, list);
  }

  const byRowNumber: Record<number, MatchedPhotoEntry> = {};
  const uniqueFileByKey = new Map<string, { key: string; displayName: string; file: File }>();
  const usedKeys = new Set<string>();
  let matchedRowCount = 0;
  let missingRowCount = 0;
  let ambiguousRowCount = 0;

  for (const row of rows) {
    if (!row.imageFileName) {
      byRowNumber[row.rowNumber] = {
        rowNumber: row.rowNumber,
        sku: row.sku,
        requestedName: null,
        status: 'NONE',
      };
      continue;
    }

    const reqLower = row.imageFileName.trim().toLowerCase();
    const exactMatch = dedupedByLowerName.get(reqLower);

    if (exactMatch) {
      const matchKey = exactMatch.name.trim().toLowerCase();
      usedKeys.add(matchKey);
      matchedRowCount += 1;
      if (!uniqueFileByKey.has(matchKey)) {
        uniqueFileByKey.set(matchKey, {
          key: matchKey,
          displayName: exactMatch.name,
          file: exactMatch,
        });
      }
      byRowNumber[row.rowNumber] = {
        rowNumber: row.rowNumber,
        sku: row.sku,
        requestedName: row.imageFileName,
        status: 'MATCHED',
        file: exactMatch,
        matchKey,
      };
      continue;
    }

    // Fallback: if Excel omitted extension (e.g. "latte"), match unique basename stem
    if (!reqLower.includes('.')) {
      const stemCandidates = byStemLower.get(reqLower) ?? [];
      if (stemCandidates.length === 1) {
        const match = stemCandidates[0]!;
        const matchKey = match.name.trim().toLowerCase();
        usedKeys.add(matchKey);
        matchedRowCount += 1;
        if (!uniqueFileByKey.has(matchKey)) {
          uniqueFileByKey.set(matchKey, {
            key: matchKey,
            displayName: match.name,
            file: match,
          });
        }
        byRowNumber[row.rowNumber] = {
          rowNumber: row.rowNumber,
          sku: row.sku,
          requestedName: row.imageFileName,
          status: 'MATCHED',
          file: match,
          matchKey,
        };
        continue;
      }
      if (stemCandidates.length > 1) {
        ambiguousRowCount += 1;
        byRowNumber[row.rowNumber] = {
          rowNumber: row.rowNumber,
          sku: row.sku,
          requestedName: row.imageFileName,
          status: 'AMBIGUOUS',
        };
        continue;
      }
    }

    missingRowCount += 1;
    byRowNumber[row.rowNumber] = {
      rowNumber: row.rowNumber,
      sku: row.sku,
      requestedName: row.imageFileName,
      status: 'MISSING',
    };
  }

  const unusedFiles = Array.from(dedupedByLowerName.entries())
    .filter(([key]) => !usedKeys.has(key))
    .map(([, file]) => file);

  return {
    byRowNumber,
    matchedUniqueFiles: Array.from(uniqueFileByKey.values()),
    unusedFiles,
    matchedRowCount,
    missingRowCount,
    ambiguousRowCount,
  };
}

export async function parseMenuExcelFile(file: File): Promise<ParseMenuImportResult> {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel tidak memiliki worksheet.');
  }
  const worksheet = workbook.Sheets[firstSheetName];
  if (!worksheet) {
    throw new Error('Worksheet pertama tidak dapat dibaca.');
  }
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
  return parseMenuSheetRows(rawRows);
}

export async function downloadMenuTemplateXlsx(): Promise<void> {
  const XLSX = await import('xlsx');
  const sampleRows = [
    {
      SKU: 'COF-VAN-01',
      'Nama Item': 'Vanilla Latte Signature',
      Kategori: 'COFFEE',
      'Tipe Inventory': 'AVAILABILITY_ONLY',
      HPP: 9000,
      'Harga Jual': 28000,
      'Nama File Foto': 'vanilla-latte.jpg',
    },
    {
      SKU: 'BNS-GAYO-250',
      'Nama Item': 'Roasted Beans Gayo 250g',
      Kategori: 'ROASTED_BEANS',
      'Tipe Inventory': 'TRACKED_STOCK',
      HPP: 65000,
      'Harga Jual': 115000,
      'Nama File Foto': '',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 18 },
    { wch: 22 },
    { wch: 12 },
    { wch: 14 },
    { wch: 24 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template Menu');
  XLSX.writeFile(workbook, 'template-import-menu-koncoku.xlsx');
}

export type RawExportExcelRecord = Record<
  | 'Tanggal & Waktu Transaksi'
  | 'SKU'
  | 'Nama Item'
  | 'Jumlah Penjualan (Qty)'
  | 'Jumlah Penjualan (Rp)'
  | 'Jumlah HPP (Rp)'
  | 'Net Margin (Rp)'
  | 'Nama Pelanggan'
  | 'Membership Type'
  | 'Transaction-ID',
  string | number
>;

/**
 * Maps API RawExportRow[] strictly to the 10-column Indonesian Raw Sales Report specification.
 */
export function buildRawSalesExportSheetObjects(rows: RawExportRow[]): RawExportExcelRecord[] {
  return rows.map((row) => ({
    'Tanggal & Waktu Transaksi': row.transaction_datetime,
    SKU: row.sku,
    'Nama Item': row.item_name,
    'Jumlah Penjualan (Qty)': row.qty,
    'Jumlah Penjualan (Rp)': row.sales_amount,
    'Jumlah HPP (Rp)': row.hpp_amount,
    'Net Margin (Rp)': row.net_margin,
    'Nama Pelanggan': row.customer_name,
    'Membership Type': row.membership_type,
    'Transaction-ID': row.transaction_id,
  }));
}

export async function exportRawSalesToXlsx(
  rows: RawExportRow[],
  filename: string
): Promise<void> {
  const XLSX = await import('xlsx');
  const sheetObjects = buildRawSalesExportSheetObjects(rows);
  const worksheet = XLSX.utils.json_to_sheet(sheetObjects);
  worksheet['!cols'] = [
    { wch: 22 },
    { wch: 16 },
    { wch: 26 },
    { wch: 20 },
    { wch: 22 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 16 },
    { wch: 20 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Laporan Penjualan Raw');
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
