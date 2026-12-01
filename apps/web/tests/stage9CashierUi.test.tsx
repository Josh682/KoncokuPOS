import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { LocalDiscount, LocalProduct, PublicReceiptData } from '@koncoku/shared';
import { useCartStore } from '../src/stores/cartStore';
import { ProductCard } from '../src/components/pos/ProductCard';
import { ProductCustomizeModal } from '../src/components/pos/ProductCustomizeModal';
import { CustomMenuModal } from '../src/components/pos/CustomMenuModal';
import { ExpenseModal } from '../src/components/pos/ExpenseModal';
import { ActiveCartPanel } from '../src/components/pos/ActiveCartPanel';
import { PosPage } from '../src/pages/PosPage';
import { SuccessReceiptModal } from '../src/components/pos/SuccessReceiptModal';
import { PublicReceiptPage } from '../src/pages/PublicReceiptPage';
import { OfflineConflictModal } from '../src/components/pos/OfflineConflictModal';

describe('Stage 9 — Cashier UI Components (Discounts, Custom Menu, Expense, Order Type, Membership, QRIS 4-Digit)', () => {
  const latte: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000002',
    sku: 'COF-LATTE-01',
    name: 'Cafe Latte',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 25000,
    stock_qty: 0,
    unit: 'cup',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  const now = Date.now();
  const activeLattePromo: LocalDiscount = {
    id: '01931000-0000-7000-8000-000000000701',
    name: 'Latte 20% Off',
    scope: 'PRODUCT',
    product_id: latte.id,
    discount_type: 'PERCENTAGE',
    discount_value: 20,
    start_at: now - 60_000,
    end_at: now + 3_600_000,
    is_active: 1,
  };

  const activeCartPromo: LocalDiscount = {
    id: '01931000-0000-7000-8000-000000000702',
    name: 'Diskon Nota 2.000',
    scope: 'CART',
    product_id: null,
    discount_type: 'FIXED',
    discount_value: 2000,
    start_at: now - 60_000,
    end_at: now + 3_600_000,
    is_active: 1,
  };

  beforeEach(() => {
    useCartStore.getState().setDiscounts([]);
    useCartStore.getState().clearCart();
    useCartStore.getState().resetCheckout();
  });

  it('renders promo badge and crossed-out original price on ProductCard & ProductCustomizeModal', () => {
    useCartStore.getState().setDiscounts([activeLattePromo]);
    const discounts = useCartStore.getState().activeDiscounts;

    const cardHtml = renderToStaticMarkup(
      <ProductCard product={latte} discountsOverride={discounts} />
    );
    expect(cardHtml).toContain(`data-testid="discount-badge-${latte.id}"`);
    expect(cardHtml).toContain('PROMO -20%');
    expect(cardHtml).toContain(`data-testid="original-price-${latte.id}"`);
    expect(cardHtml).toContain('Rp 25.000');
    expect(cardHtml).toContain(`data-testid="discounted-price-${latte.id}"`);
    expect(cardHtml).toContain('Rp 20.000');

    const modalHtml = renderToStaticMarkup(
      <ProductCustomizeModal
        product={latte}
        isOpen={true}
        onClose={() => {}}
        onConfirm={() => {}}
        discountsOverride={discounts}
      />
    );
    expect(modalHtml).toContain('line-through');
    expect(modalHtml).toContain('Rp 25.000');
    expect(modalHtml).toContain('Rp 20.000');
  });

  it('renders CustomMenuModal with native <dialog>, closed null behavior, and 1-cart disclaimer', () => {
    expect(
      renderToStaticMarkup(
        <CustomMenuModal isOpen={false} onClose={() => {}} onAddCustomItem={() => true} />
      )
    ).toBe('');

    const html = renderToStaticMarkup(
      <CustomMenuModal isOpen={true} onClose={() => {}} onAddCustomItem={() => true} />
    );
    expect(html).toContain('<dialog');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('aria-modal');
    expect(html).not.toContain('aria-required');
    expect(html).toContain('Tambah Menu Custom');
    expect(html).toContain('1 keranjang aktif');
    expect(html).toContain('bg-[#0d4715]');
    expect(html).not.toContain('Item dadakan di luar daftar menu utama kasir');
    expect(html).not.toContain('Maksimal 100 karakter');
    expect(html).not.toContain('Bilangan bulat');
  });

  it('renders ExpenseModal with native <dialog>, closed null behavior, aria-pressed selectors, and Belanja Hari Ini list', () => {
    expect(
      renderToStaticMarkup(<ExpenseModal isOpen={false} onClose={() => {}} />)
    ).toBe('');

    const html = renderToStaticMarkup(<ExpenseModal isOpen={true} onClose={() => {}} />);
    expect(html).toContain('<dialog');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('aria-modal');
    expect(html).not.toContain('aria-required');
    expect(html).toContain('Belanja / Pengeluaran Mendadak');
    expect(html).not.toContain('Catat pengeluaran shift');
    expect(html).not.toContain('Minimal 3 karakter, tercatat permanen');
    expect(html).not.toContain('Masukkan nominal bulat tanpa titik/koma');
    expect(html).toContain('Operasional Toko');
    expect(html).toContain('Bahan Baku &amp; Stok');
    expect(html).toContain('Keperluan Lainnya');
    expect(html).not.toContain('max-h-64');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Belanja Hari Ini');
    expect(html).toContain('Simpan Pengeluaran');
  });

  it('renders ActiveCartPanel with OrderType/Membership toggles, CUSTOM badge, stacked discounts, and mandatory 4-digit QRIS input', () => {
    useCartStore.getState().setDiscounts([activeLattePromo, activeCartPromo]);
    useCartStore.getState().addItem(latte); // 25.000 -> 20.000
    useCartStore.getState().addCustomItem('Kopi Susu Request', 18000, 1);
    useCartStore.getState().setPaymentMethod('QRIS');

    const html = renderToStaticMarkup(<ActiveCartPanel ssrSnapshot={useCartStore.getState()} />);
    expect(html).toContain('data-testid="order-type-DINE_IN"');
    expect(html).toContain('data-testid="order-type-TAKEAWAY"');
    expect(html).not.toContain('🍽️');
    expect(html).not.toContain('🛍️');
    expect(html).toContain('data-testid="membership-KONCO"');
    expect(html).toContain('data-testid="membership-KOMPENI"');
    expect(html).not.toContain('#KCK-Draft');
    expect(html).not.toContain('Data Pelanggan');
    expect(html).not.toContain('*Wajib Nama');
    // OrderType toggle sits right above Membership (after cart items)
    expect(html.indexOf('Kopi Susu Request')).toBeLessThan(
      html.indexOf('data-testid="order-type-DINE_IN"')
    );
    expect(html.indexOf('data-testid="order-type-TAKEAWAY"')).toBeLessThan(
      html.indexOf('data-testid="membership-KONCO"')
    );
    expect(html).toContain('CUSTOM');
    expect(html).toContain('Kopi Susu Request');
    expect(html).toContain('data-testid="cart-discount-summary"');
    expect(html).toContain('Diskon Menu');
    expect(html).toContain('Diskon Keranjang');
    // 20.000 + 18.000 - 2.000 = 36.000
    expect(html).toContain('Rp 36.000');

    // Mandatory 4-digit numeric QRIS input without aria-required and without QRIS CODE box
    expect(html).toContain('data-testid="qris-ref-input"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('maxLength="4"');
    expect(html).toContain('required=""');
    expect(html).not.toContain('aria-required');
    expect(html).not.toContain('QRIS CODE');

    // Active Dine In/Takeaway and active payment method use #0d4715 instead of black (bg-stone-900)
    const dineInBtnMatch = html.match(/<button[^>]*data-testid="order-type-DINE_IN"[^>]*>/);
    expect(dineInBtnMatch?.[0]).toContain('bg-[#0d4715]');
    expect(dineInBtnMatch?.[0]).not.toContain('bg-stone-900');
    const qrisBtnMatch = html.match(/<button[^>]*data-testid="payment-method-QRIS"[^>]*>/);
    expect(qrisBtnMatch?.[0]).toContain('bg-[#0d4715]');
    expect(qrisBtnMatch?.[0]).not.toContain('bg-stone-900');

    // Membership KONCO uses #ed7a32 and KOMPENI uses explicit #5C3D28 coffee brown background
    const koncoBtnMatch = html.match(/<button[^>]*data-testid="membership-KONCO"[^>]*>/);
    expect(koncoBtnMatch?.[0]).toContain('bg-[#ed7a32]');
    useCartStore.getState().setCustomerMembership('KOMPENI');
    const kompeniHtml = renderToStaticMarkup(<ActiveCartPanel ssrSnapshot={useCartStore.getState()} />);
    const kompeniBtnMatch = kompeniHtml.match(/<button[^>]*data-testid="membership-KOMPENI"[^>]*>/);
    expect(kompeniBtnMatch?.[0]).toContain('bg-[#5C3D28]');
    expect(kompeniBtnMatch?.[0]).toContain('text-white');
    const koncoInactiveMatch = kompeniHtml.match(/<button[^>]*data-testid="membership-KONCO"[^>]*>/);
    expect(koncoInactiveMatch?.[0]).not.toContain('bg-[#ed7a32]');

    // CASH input renders type="number" with no-spinner CSS class and Uang Pas beside it (without 50k/100k presets)
    useCartStore.getState().setPaymentMethod('CASH');
    const cashHtml = renderToStaticMarkup(<ActiveCartPanel ssrSnapshot={useCartStore.getState()} />);
    const cashBtnMatch = cashHtml.match(/<button[^>]*data-testid="payment-method-CASH"[^>]*>/);
    expect(cashBtnMatch?.[0]).toContain('bg-[#0d4715]');
    const cashInputMatch = cashHtml.match(/<input[^>]*data-testid="cash-received-input"[^>]*>/);
    expect(cashInputMatch).not.toBeNull();
    expect(cashInputMatch?.[0]).toContain('type="number"');
    expect(cashInputMatch?.[0]).toContain('no-spinner');
    expect(cashHtml).toContain('data-testid="cash-preset-exact"');
    expect(cashHtml).toContain('Uang Pas');
    expect(cashHtml).not.toContain('data-testid="cash-preset-50k"');
    expect(cashHtml).not.toContain('data-testid="cash-preset-100k"');
  });

  it('renders Toko Kopi Koncoku logo, Cari menu search, no Sync button, no header tab icons, #0d4715 active filter, no Role prefix, and Menu Custom inside Keranjang', () => {
    const html = renderToStaticMarkup(<PosPage />);
    expect(html).toContain('Toko Kopi Koncoku');
    expect(html).not.toContain('KONCOKU POS');
    expect(html).toContain('placeholder="Cari menu"');
    expect(html).not.toContain('data-testid="sync-catalog-button"');
    expect(html).not.toContain('🧾');
    expect(html).not.toContain('📦');
    expect(html).not.toContain('🕒');
    const activeCatBtnMatch = html.match(/<button[^>]*data-testid="category-tab-ALL"[^>]*>/);
    expect(activeCatBtnMatch?.[0]).toContain('bg-[#0d4715]');
    expect(activeCatBtnMatch?.[0]).not.toContain('bg-stone-900');
    expect(html).not.toContain('Role:');
    expect(html).toContain('data-testid="open-custom-menu-button"');
    expect(html).toContain('Menu Custom');
    expect(html.indexOf('KERANJANG')).toBeLessThan(
      html.indexOf('data-testid="open-custom-menu-button"')
    );
    expect(html).toContain('data-testid="open-expense-modal-button"');
    expect(html).toContain('Belanja Mendadak');
    expect(html).toContain('data-testid="open-shift-stock-button"');
    expect(html).toContain('Stok Shift');
    expect(html).toContain('data-testid="open-history-button"');
    expect(html).toContain('Riwayat &amp; Antrean');
  });

  it('renders order_type, CUSTOM item, and discount breakdown without membership badge on SuccessReceiptModal & PublicReceiptPage', () => {
    const v2Receipt: PublicReceiptData = {
      invoice_number: 'KCK-261115-0010',
      created_at: Date.now(),
      status: 'COMPLETED',
      order_type: 'TAKEAWAY',
      payment_method: 'QRIS',
      payment_reference: '4829',
      subtotal_before_discount: 43000,
      discount_amount: 7000,
      total_amount: 36000,
      customer_name_snapshot: 'Kedai Mitra',
      customer_phone_snapshot: '628123456789',
      customer_membership_snapshot: 'KOMPENI',
      cashier_name: 'Kasir Shift',
      items: [
        {
          product_id: latte.id,
          product_name_snapshot: 'Cafe Latte',
          category_snapshot: 'COFFEE',
          qty: 1,
          base_price_snapshot: 25000,
          discount_amount_snapshot: 5000,
          sell_price_snapshot: 20000,
          subtotal: 20000,
        },
        {
          product_id: null,
          sku_snapshot: 'CUSTOM',
          is_custom_item: 1,
          product_name_snapshot: 'Espresso Custom Mix',
          category_snapshot: 'CUSTOM',
          qty: 1,
          base_price_snapshot: 18000,
          discount_amount_snapshot: 0,
          sell_price_snapshot: 18000,
          subtotal: 18000,
        },
      ],
    };

    const modalHtml = renderToStaticMarkup(
      <SuccessReceiptModal
        receipt={v2Receipt}
        onClose={() => {}}
        onStartNewOrder={() => {}}
      />
    );
    expect(modalHtml).toContain('Takeaway');
    expect(modalHtml).not.toContain('KOMPENI');
    expect(modalHtml).not.toContain('KONCO');
    expect(modalHtml).toContain('CUSTOM');
    expect(modalHtml).toContain('Subtotal Awal');
    expect(modalHtml).toContain('Total Diskon');
    expect(modalHtml).toContain('-Rp 7.000');

    const publicHtml = renderToStaticMarkup(
      <PublicReceiptPage
        invoiceNumber="KCK-261115-0010"
        initialReceipt={v2Receipt}
      />
    );
    expect(publicHtml).toContain('Takeaway');
    expect(publicHtml).not.toContain('KOMPENI');
    expect(publicHtml).not.toContain('KONCO');
    expect(publicHtml).toContain('CUSTOM');
    expect(publicHtml).toContain('-Rp 7.000');

    // Legacy / PRODUCT-only discount where header discount_amount === 0 still shows savings from items
    const productOnlyReceipt: PublicReceiptData = {
      ...v2Receipt,
      subtotal_before_discount: 20000,
      discount_amount: 0,
      total_amount: 20000,
      items: [v2Receipt.items[0]!],
    };
    const prodOnlyHtml = renderToStaticMarkup(
      <SuccessReceiptModal receipt={productOnlyReceipt} onClose={() => {}} />
    );
    expect(prodOnlyHtml).toContain('Subtotal Awal');
    expect(prodOnlyHtml).toContain('Rp 25.000');
    expect(prodOnlyHtml).toContain('-Rp 5.000');

    const conflictHtml = renderToStaticMarkup(
      <OfflineConflictModal
        isOpen={true}
        onClose={() => {}}
        onResolved={() => {}}
        initialItems={[
          {
            idempotency_key: '01931000-0000-7000-8000-000000000abc',
            created_at: Date.now(),
            status: 'FAILED_CONFLICT',
            error_message: 'Stok produk tidak cukup',
            payload: {
              idempotency_key: '01931000-0000-7000-8000-000000000abc',
              payment_method: 'CASH',
              cash_received: 25000,
              customer: { name: 'Tamu Gagal' },
              items: [{ is_custom_item: true, custom_name: 'Kopi', custom_price: 25000, qty: 1 }],
            },
          },
        ]}
      />
    );
    expect(conflictHtml).toContain('Antrean Gagal Sinkronisasi');
    expect(conflictHtml).toContain('Stok produk tidak cukup');
    expect(conflictHtml).toContain('Coba Sinkron Ulang');
    expect(conflictHtml).toContain('Hapus Antrean');
  });
});
