import { describe, it, expect } from 'vitest';
import {
  calculateDiscountNominal,
  resolveBestProductDiscount,
  resolveBestCartDiscount,
  type LocalDiscount,
} from '../src';

describe('Stage 8 — Pure Discount Resolution & Stacking Rules', () => {
  const now = 1763200000000;
  const prodA = '01931000-0000-7000-8000-000000000010';
  const prodB = '01931000-0000-7000-8000-000000000011';

  const discounts: LocalDiscount[] = [
    {
      id: 'd-prod-pct',
      name: 'Diskon 20% Prod A',
      scope: 'PRODUCT',
      product_id: prodA,
      discount_type: 'PERCENTAGE',
      discount_value: 20, // 20% of 25000 = 5000
      start_at: now - 60_000,
      end_at: now + 60_000,
      is_active: 1,
    },
    {
      id: 'd-prod-fixed-smaller',
      name: 'Diskon Rp 3.000 Prod A',
      scope: 'PRODUCT',
      product_id: prodA,
      discount_type: 'FIXED',
      discount_value: 3000,
      start_at: now - 60_000,
      end_at: now + 60_000,
      is_active: 1,
    },
    {
      id: 'd-prod-expired',
      name: 'Diskon Expired',
      scope: 'PRODUCT',
      product_id: prodB,
      discount_type: 'FIXED',
      discount_value: 10000,
      start_at: now - 120_000,
      end_at: now - 10_000,
      is_active: 1,
    },
    {
      id: 'd-cart-pct',
      name: 'Promo Keranjang 10%',
      scope: 'CART',
      product_id: null,
      discount_type: 'PERCENTAGE',
      discount_value: 10,
      start_at: now - 60_000,
      end_at: now + 60_000,
      is_active: 1,
    },
    {
      id: 'd-cart-fixed',
      name: 'Promo Keranjang Rp 2.000',
      scope: 'CART',
      product_id: null,
      discount_type: 'FIXED',
      discount_value: 2000,
      start_at: now - 60_000,
      end_at: now + 60_000,
      is_active: 1,
    },
  ];

  it('computes integer discounts and caps at baseAmount', () => {
    expect(calculateDiscountNominal(20000, 'FIXED', 25000)).toBe(20000);
    expect(calculateDiscountNominal(25000, 'PERCENTAGE', 15)).toBe(3750);
    expect(calculateDiscountNominal(18500, 'PERCENTAGE', 33)).toBe(6105);
  });

  it('picks the largest active PRODUCT discount and ignores expired/inactive rules', () => {
    const resA = resolveBestProductDiscount(prodA, 25000, discounts, now);
    expect(resA.discount?.id).toBe('d-prod-pct');
    expect(resA.unitDiscount).toBe(5000);
    expect(resA.effectiveSellPrice).toBe(20000);

    const resB = resolveBestProductDiscount(prodB, 28000, discounts, now);
    expect(resB.discount).toBeNull();
    expect(resB.unitDiscount).toBe(0);
    expect(resB.effectiveSellPrice).toBe(28000);
  });

  it('stacks PRODUCT discount first and then applies CART discount on the discounted subtotal', () => {
    // 2 x Prod A (25000 -> after 20% menu discount = 20000 each -> subtotal = 40000)
    const itemRes = resolveBestProductDiscount(prodA, 25000, discounts, now);
    const subtotalAfterItemDisc = itemRes.effectiveSellPrice * 2; // 40000

    // Cart discount applied AFTER item discount: 10% of 40000 = 4000 (> Rp 2.000)
    const cartRes = resolveBestCartDiscount(subtotalAfterItemDisc, discounts, now);
    expect(cartRes.discount?.id).toBe('d-cart-pct');
    expect(cartRes.cartDiscount).toBe(4000);
    expect(cartRes.totalAmount).toBe(36000);
  });
});
