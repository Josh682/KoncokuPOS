import type { DiscountType, LocalDiscount } from './domain';

export interface ProductDiscountResolution {
  discount: LocalDiscount | null;
  unitDiscount: number;
  effectiveSellPrice: number;
}

export interface CartDiscountResolution {
  discount: LocalDiscount | null;
  cartDiscount: number;
  totalAmount: number;
}

/**
 * Checks whether a discount rule is active at a given Unix ms timestamp.
 */
export function isDiscountActiveAt(
  discount: Pick<LocalDiscount, 'is_active' | 'start_at' | 'end_at'>,
  nowMs: number
): boolean {
  return discount.is_active === 1 && discount.start_at <= nowMs && nowMs <= discount.end_at;
}

/**
 * Computes integer Rupiah discount amount without floating-point drift.
 */
export function calculateDiscountNominal(
  baseAmount: number,
  discountType: DiscountType,
  discountValue: number
): number {
  const safeBase = Math.max(0, Math.round(baseAmount));
  if (safeBase === 0 || discountValue <= 0) return 0;

  if (discountType === 'FIXED') {
    return Math.min(safeBase, Math.round(discountValue));
  }

  const pct = Math.min(100, Math.max(0, Math.round(discountValue)));
  return Math.min(safeBase, Math.round((safeBase * pct) / 100));
}

/**
 * Selects the active PRODUCT-scope discount yielding the largest nominal per-unit reduction.
 * Applied FIRST before cart-level discounts (stacked pricing).
 */
export function resolveBestProductDiscount(
  productId: string,
  sellPrice: number,
  discounts: readonly LocalDiscount[],
  nowMs: number
): ProductDiscountResolution {
  const safePrice = Math.max(0, Math.round(sellPrice));
  let bestDiscount: LocalDiscount | null = null;
  let bestUnitDiscount = 0;

  for (const discount of discounts) {
    if (discount.scope !== 'PRODUCT' || discount.product_id !== productId) continue;
    if (!isDiscountActiveAt(discount, nowMs)) continue;

    const candidate = calculateDiscountNominal(
      safePrice,
      discount.discount_type,
      discount.discount_value
    );
    if (candidate > bestUnitDiscount) {
      bestUnitDiscount = candidate;
      bestDiscount = discount;
    }
  }

  return {
    discount: bestDiscount,
    unitDiscount: bestUnitDiscount,
    effectiveSellPrice: Math.max(0, safePrice - bestUnitDiscount),
  };
}

/**
 * Selects the active CART-scope discount yielding the largest reduction on the post-item subtotal,
 * or applies a specific preferredDiscountId when explicitly provided.
 * Stacks on top of item-level discounts already deducted from subtotalAfterItemDiscount.
 */
export function resolveBestCartDiscount(
  subtotalAfterItemDiscount: number,
  discounts: readonly LocalDiscount[],
  nowMs: number,
  preferredDiscountId?: string | null
): CartDiscountResolution {
  const safeSubtotal = Math.max(0, Math.round(subtotalAfterItemDiscount));
  if (safeSubtotal === 0) {
    return { discount: null, cartDiscount: 0, totalAmount: 0 };
  }

  let bestDiscount: LocalDiscount | null = null;
  let bestCartDiscount = 0;

  for (const discount of discounts) {
    if (discount.scope !== 'CART') continue;
    if (preferredDiscountId && discount.id !== preferredDiscountId) continue;
    if (!isDiscountActiveAt(discount, nowMs)) continue;

    const candidate = calculateDiscountNominal(
      safeSubtotal,
      discount.discount_type,
      discount.discount_value
    );
    if (candidate > bestCartDiscount) {
      bestCartDiscount = candidate;
      bestDiscount = discount;
    }
  }

  return {
    discount: bestDiscount,
    cartDiscount: bestCartDiscount,
    totalAmount: Math.max(0, safeSubtotal - bestCartDiscount),
  };
}
