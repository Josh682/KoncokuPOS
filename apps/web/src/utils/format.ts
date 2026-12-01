import type { LocalProduct, PublicReceiptData } from '@koncoku/shared';

/**
 * Formatting & Display Helpers for Koncoku POS UI
 */

export function formatRupiah(amount: number): string {
  return 'Rp ' + Math.round(amount).toLocaleString('id-ID');
}

export function formatStockUnit(unit: string): string {
  const normalized = unit.trim().toLowerCase();
  if (normalized === 'gram' || normalized === 'grams' || normalized === 'gr') {
    return 'g';
  }
  if (normalized === 'kilogram' || normalized === 'kilograms' || normalized === 'kilo') {
    return 'kg';
  }
  if (normalized === 'miligram' || normalized === 'milligram' || normalized === 'milligrams') {
    return 'mg';
  }
  if (normalized === 'liter' || normalized === 'liters' || normalized === 'litre') {
    return 'L';
  }
  if (normalized === 'mililiter' || normalized === 'milliliter' || normalized === 'milliliters') {
    return 'ml';
  }
  return unit;
}

export function isProductOutOfStock(
  product: Pick<LocalProduct, 'is_available' | 'inventory_type' | 'stock_qty'>
): boolean {
  return (
    product.is_available === 0 ||
    (product.inventory_type === 'TRACKED_STOCK' && product.stock_qty <= 0)
  );
}

export function getProductInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const second = parts[1];
  if (!first) return 'KP';
  if (!second) return first.slice(0, 2).toUpperCase();
  const c1 = first[0] ?? 'K';
  const c2 = second[0] ?? 'P';
  return (c1 + c2).toUpperCase();
}

export const CATEGORY_LABELS: Record<string, string> = {
  ALL: 'Semua',
  COFFEE: 'Kopi',
  NON_COFFEE: 'Non-Kopi',
  MANUAL_BREW: 'Manual Brew',
  SNACK: 'Snack',
  ROASTED_BEANS: 'Roasted Beans',
  RAW_MATERIAL: 'Bahan Baku',
  TOOLS: 'Alat Kopi',
};

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Converts YYYY-MM-DD in Asia/Jakarta (+07:00) to Unix ms start of day (00:00:00.000). */
export function dateStrToWibStartMs(dateStr: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return undefined;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0) - WIB_OFFSET_MS;
}

/** Converts YYYY-MM-DD in Asia/Jakarta (+07:00) to Unix ms end of day (23:59:59.999). */
export function dateStrToWibEndMs(dateStr: string): number | undefined {
  const start = dateStrToWibStartMs(dateStr);
  if (start === undefined) return undefined;
  return start + 86_399_999;
}

/** Returns today's YYYY-MM-DD string in WIB (+07:00). */
export function todayWibDateStr(nowMs = Date.now()): string {
  const d = new Date(nowMs + WIB_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Returns Unix ms for 00:00:00.000 WIB on the 1st of the WIB month containing `nowMs`. */
export function getWibMonthStartMs(nowMs = Date.now()): number {
  const d = new Date(nowMs + WIB_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
}

/** Checks whether `timestampMs` falls on the same WIB calendar date as `referenceMs`. */
export function isSameWibDay(timestampMs: number, referenceMs = Date.now()): boolean {
  return todayWibDateStr(timestampMs) === todayWibDateStr(referenceMs);
}

/** Formats Unix ms timestamp cleanly in Asia/Jakarta time. */
export function formatWibTimestamp(ms: number): string {
  return new Date(ms).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Formats time only (HH:mm) cleanly in Asia/Jakarta time. */
export function formatWibTime(ms: number, includeSeconds = false): string {
  return new Date(ms).toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
  });
}

export interface ReceiptDiscountSummary {
  initialSubtotal: number;
  totalDiscount: number;
  hasDiscount: boolean;
}

/**
 * Resolves true pre-discount gross subtotal and combined item + cart savings
 * cleanly across online, offline, and legacy historical receipts.
 */
export function resolveReceiptDiscountSummary(receipt: PublicReceiptData): ReceiptDiscountSummary {
  const derivedGrossSubtotal = receipt.items.reduce((sum, item) => {
    const unitBase = item.base_price_snapshot ?? item.sell_price_snapshot;
    return sum + Math.round(unitBase * item.qty);
  }, 0);
  const derivedItemDiscount = receipt.items.reduce(
    (sum, item) => sum + Math.round(item.discount_amount_snapshot ?? 0),
    0
  );

  if (derivedGrossSubtotal > 0) {
    const totalDiscount = Math.max(0, derivedGrossSubtotal - receipt.total_amount);
    return {
      initialSubtotal: derivedGrossSubtotal,
      totalDiscount,
      hasDiscount: totalDiscount > 0,
    };
  }

  const storedDiscount = (receipt.discount_amount ?? 0) + derivedItemDiscount;
  return {
    initialSubtotal: receipt.subtotal_before_discount ?? receipt.total_amount + storedDiscount,
    totalDiscount: storedDiscount,
    hasDiscount: storedDiscount > 0,
  };
}