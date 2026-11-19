import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { LocalProduct, PublicReceiptData } from '@koncoku/shared';
import { useCartStore } from '../src/stores/cartStore';
import type { IPosRepository } from '../src/services/posRepository';

describe('Zustand Cart Drink Customization & Notes Integration', () => {
  const latteProduct: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000002',
    sku: 'COF-LATTE-01',
    name: 'Caffe Latte',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 25000,
    stock_qty: 0,
    unit: 'cup',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  const croissantProduct: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000005',
    sku: 'SNK-CRS-01',
    name: 'Butter Croissant',
    category: 'SNACK',
    inventory_type: 'TRACKED_STOCK',
    sell_price: 20000,
    stock_qty: 10,
    unit: 'pcs',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  beforeEach(() => {
    useCartStore.getState().clearCart();
    useCartStore.getState().resetCheckout();
  });

  it('adds customized drink with Ice, Low Sugar, and Normal Ice', () => {
    useCartStore.getState().addItem(
      latteProduct,
      {
        temperature: 'ICE',
        sugar_level: 'LOW',
        ice_level: 'NORMAL',
      },
      'tambah alat makan'
    );

    const items = useCartStore.getState().items;
    expect(items.length).toBe(1);
    expect(items[0]?.product.name).toBe('Caffe Latte');
    expect(items[0]?.customization?.temperature).toBe('ICE');
    expect(items[0]?.customization?.sugar_level).toBe('LOW');
    expect(items[0]?.customization?.ice_level).toBe('NORMAL');
    expect(items[0]?.notes).toBe('tambah alat makan');
  });

  it('creates separate cart items for same drink with different temperature or sugar', () => {
    // 1x Caffe Latte Iced Low Sugar
    useCartStore.getState().addItem(latteProduct, {
      temperature: 'ICE',
      sugar_level: 'LOW',
      ice_level: 'NORMAL',
    });

    // 1x Caffe Latte Hot No Sugar
    useCartStore.getState().addItem(latteProduct, {
      temperature: 'HOT',
      sugar_level: 'NO',
    });

    const items = useCartStore.getState().items;
    expect(items.length).toBe(2);
    expect(items[0]?.customization?.temperature).toBe('ICE');
    expect(items[1]?.customization?.temperature).toBe('HOT');
    expect(useCartStore.getState().getTotalItemsCount()).toBe(2);
    expect(useCartStore.getState().getTotalAmount()).toBe(50000);
  });

  it('increments quantity when adding same drink with identical customization', () => {
    // Add 1st item
    useCartStore.getState().addItem(latteProduct, {
      temperature: 'ICE',
      sugar_level: 'NORMAL',
      ice_level: 'NORMAL',
    });

    // Add 2nd item with same options
    useCartStore.getState().addItem(latteProduct, {
      temperature: 'ICE',
      sugar_level: 'NORMAL',
      ice_level: 'NORMAL',
    });

    const items = useCartStore.getState().items;
    expect(items.length).toBe(1);
    expect(items[0]?.qty).toBe(2);
    expect(items[0]?.subtotal).toBe(50000);
  });

  it('supports food/snack with custom text notes like "tambah alat makan/tanpa nasi"', () => {
    useCartStore.getState().addItem(
      croissantProduct,
      undefined,
      'tambah alat makan/tanpa nasi',
      2
    );

    const items = useCartStore.getState().items;
    expect(items.length).toBe(1);
    expect(items[0]?.qty).toBe(2);
    expect(items[0]?.notes).toBe('tambah alat makan/tanpa nasi');
    expect(items[0]?.subtotal).toBe(40000);
  });

  it('updates item customization and notes in cart', () => {
    useCartStore.getState().addItem(latteProduct, {
      temperature: 'ICE',
      sugar_level: 'NORMAL',
    });

    const cartItemId = useCartStore.getState().items[0]?.id || '';
    expect(cartItemId).toBeTruthy();

    useCartStore.getState().updateItemCustomization(
      cartItemId,
      {
        temperature: 'HOT',
        sugar_level: 'NO',
      },
      'ekstra panas'
    );

    const updated = useCartStore.getState().items[0];
    expect(updated?.customization?.temperature).toBe('HOT');
    expect(updated?.customization?.sugar_level).toBe('NO');
    expect(updated?.notes).toBe('ekstra panas');
  });

  it('passes formatted notes to backend during checkout submission', async () => {
    useCartStore.getState().addItem(
      latteProduct,
      {
        temperature: 'ICE',
        sugar_level: 'LOW',
        ice_level: 'NORMAL',
      },
      'tambah alat makan'
    );

    useCartStore.getState().setCustomerName('Rina');
    useCartStore.getState().setPaymentMethod('CASH');
    useCartStore.getState().setCashReceived(50000);

    let submittedPayload: unknown = null;
    const mockRepo = {
      submitCheckout: vi.fn().mockImplementation(async (payload) => {
        submittedPayload = payload;
        return {
          invoice_number: 'KCK-261109-0001',
          created_at: Date.now(),
          status: 'COMPLETED',
          payment_method: 'CASH',
          total_amount: 25000,
          items: [],
        } as PublicReceiptData;
      }),
    } as unknown as IPosRepository;

    await useCartStore.getState().submitCheckout(mockRepo);

    expect(mockRepo.submitCheckout).toHaveBeenCalledTimes(1);
    const p = submittedPayload as { items: Array<{ product_id: string; qty: number; notes?: string }> };
    expect(p.items.length).toBe(1);
    expect(p.items[0]?.product_id).toBe(latteProduct.id);
    expect(p.items[0]?.notes).toContain('Ice');
    expect(p.items[0]?.notes).toContain('Low Sugar');
    expect(p.items[0]?.notes).toContain('tambah alat makan');
  });
});
