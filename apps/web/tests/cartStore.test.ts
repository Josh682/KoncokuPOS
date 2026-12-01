import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isValidUUIDv7,
  type LocalDiscount,
  type LocalProduct,
  type PublicReceiptData,
} from '@koncoku/shared';
import { useCartStore } from '../src/stores/cartStore';
import type { IPosRepository } from '../src/services/posRepository';

describe('Stage 3 & Stage 9 — Zustand Cart & Checkout Store', () => {
  const trackedProductLowStock: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000006',
    sku: 'BNS-GAYO-200G',
    name: 'Roasted Beans Aceh Gayo 200g',
    category: 'ROASTED_BEANS',
    inventory_type: 'TRACKED_STOCK',
    sell_price: 85000,
    stock_qty: 2, // Sisa 2
    unit: 'pack',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  const trackedProductOutOfStock: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000008',
    sku: 'TLS-V60-02',
    name: 'Hario V60 Plastic 02',
    category: 'TOOLS',
    inventory_type: 'TRACKED_STOCK',
    sell_price: 95000,
    stock_qty: 0, // Habis
    unit: 'pcs',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  const unavailableProduct: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000009',
    sku: 'COF-COLD-01',
    name: 'Cold Brew Bottled',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 25000,
    stock_qty: 0,
    unit: 'bottle',
    is_available: 0, // Unavailable
    image_url: null,
    version: 1,
  };

  const availableDrinkProduct: LocalProduct = {
    id: '01931000-0000-7000-8000-000000000002',
    sku: 'COF-LATTE-01',
    name: 'Cafe Latte',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 22000,
    stock_qty: 0,
    unit: 'cup',
    is_available: 1,
    image_url: null,
    version: 1,
  };

  beforeEach(() => {
    // Reset store before each test
    useCartStore.getState().setDiscounts([]);
    useCartStore.getState().clearCart();
    useCartStore.getState().resetCheckout();
  });

  describe('1. Siklus Hidup Idempotency Key (Hukum Invarian 6)', () => {
    it('initializes with a valid UUIDv7 idempotency_key', () => {
      const key = useCartStore.getState().idempotencyKey;
      expect(isValidUUIDv7(key)).toBe(true);
    });

    it('maintains the same idempotency_key when adding or modifying items', () => {
      const initialKey = useCartStore.getState().idempotencyKey;

      useCartStore.getState().addItem(availableDrinkProduct);
      expect(useCartStore.getState().idempotencyKey).toBe(initialKey);

      useCartStore.getState().updateQty(availableDrinkProduct.id, 1);
      expect(useCartStore.getState().idempotencyKey).toBe(initialKey);

      useCartStore.getState().addItem(trackedProductLowStock);
      expect(useCartStore.getState().idempotencyKey).toBe(initialKey);
    });

    it('locks the SAME idempotency_key during network retry failure', async () => {
      useCartStore.getState().addItem(availableDrinkProduct);
      useCartStore.getState().setCustomerName('Andi Wijaya');
      useCartStore.getState().setPaymentMethod('QRIS');
      useCartStore.getState().setPaymentReference('4829');

      const lockedKey = useCartStore.getState().idempotencyKey;

      // Mock repository that simulates a network disconnection error
      const mockRepo = {
        submitCheckout: vi.fn().mockRejectedValue(new Error('Network offline or gateway timeout')),
      } as unknown as IPosRepository;

      // Attempt 1: Fails
      await expect(useCartStore.getState().submitCheckout(mockRepo)).rejects.toThrow(
        'Network offline or gateway timeout'
      );

      // Verify that idempotencyKey was NOT rotated on failure (retained for retry!)
      expect(useCartStore.getState().idempotencyKey).toBe(lockedKey);
      expect(useCartStore.getState().items.length).toBe(1);
      expect(useCartStore.getState().error).toBe('Network offline or gateway timeout');

      // Attempt 2 (Retry): Verifies that same key is passed in payload
      const mockSuccessReceipt: PublicReceiptData = {
        invoice_number: 'KCK-261109-0099',
        created_at: Date.now(),
        status: 'COMPLETED',
        payment_method: 'QRIS',
        payment_reference: '4829',
        total_amount: 22000,
        cash_received: 22000,
        change_amount: 0,
        items: [],
      };

      (mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mockResolvedValueOnce(mockSuccessReceipt);

      const receipt = await useCartStore.getState().submitCheckout(mockRepo);
      expect(receipt.invoice_number).toBe('KCK-261109-0099');

      // Check that the retry passed the exact lockedKey
      expect((mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mock.calls[1][0].idempotency_key).toBe(lockedKey);

      // Verify that after SUCCESS, idempotency_key is rotated to a BRAND NEW UUIDv7
      const nextKey = useCartStore.getState().idempotencyKey;
      expect(nextKey).not.toBe(lockedKey);
      expect(isValidUUIDv7(nextKey)).toBe(true);
      expect(useCartStore.getState().items.length).toBe(0);
    });

    it('generates a new UUIDv7 idempotency_key upon clearCart()', () => {
      const keyBefore = useCartStore.getState().idempotencyKey;
      useCartStore.getState().addItem(availableDrinkProduct);

      useCartStore.getState().clearCart();

      const keyAfter = useCartStore.getState().idempotencyKey;
      expect(keyAfter).not.toBe(keyBefore);
      expect(isValidUUIDv7(keyAfter)).toBe(true);
      expect(useCartStore.getState().items.length).toBe(0);
    });
  });

  describe('2. Aturan Stok & Validasi Interaksi (Hukum Invarian 5)', () => {
    it('caps TRACKED_STOCK item addition at stock_qty (rejects 3rd item when stock = 2)', () => {
      // Stock = 2
      const firstAdd = useCartStore.getState().addItem(trackedProductLowStock);
      expect(firstAdd).toBe(true);
      expect(useCartStore.getState().items[0]?.qty).toBe(1);

      const secondAdd = useCartStore.getState().addItem(trackedProductLowStock);
      expect(secondAdd).toBe(true);
      expect(useCartStore.getState().items[0]?.qty).toBe(2);

      // Third addition MUST be rejected
      const thirdAdd = useCartStore.getState().addItem(trackedProductLowStock);
      expect(thirdAdd).toBe(false);
      expect(useCartStore.getState().items[0]?.qty).toBe(2); // Still 2
      expect(useCartStore.getState().error).toContain('tidak mencukupi (Maksimal: 2)');

      // Updating qty via updateQty beyond stock must also be rejected
      const updateResult = useCartStore.getState().updateQty(trackedProductLowStock.id, 1);
      expect(updateResult).toBe(false);
      expect(useCartStore.getState().items[0]?.qty).toBe(2);
    });

    it('rejects adding product with stock_qty <= 0 or is_available === 0', () => {
      // Out of stock tracked product
      const outOfStockAdd = useCartStore.getState().addItem(trackedProductOutOfStock);
      expect(outOfStockAdd).toBe(false);
      expect(useCartStore.getState().items.length).toBe(0);
      expect(useCartStore.getState().error).toContain('telah habis');

      // Unavailable product
      const unavailableAdd = useCartStore.getState().addItem(unavailableProduct);
      expect(unavailableAdd).toBe(false);
      expect(useCartStore.getState().items.length).toBe(0);
      expect(useCartStore.getState().error).toContain('sedang tidak tersedia');
    });

    it('allows repeated addition for AVAILABILITY_ONLY product when is_available === 1', () => {
      useCartStore.getState().addItem(availableDrinkProduct);
      useCartStore.getState().addItem(availableDrinkProduct);
      useCartStore.getState().addItem(availableDrinkProduct);

      expect(useCartStore.getState().items[0]?.qty).toBe(3);
      expect(useCartStore.getState().error).toBeNull();
    });
  });

  describe('3. Normalisasi WhatsApp & CRM Data', () => {
    it('normalizes 08xx and +628xx input to standard 628xx format', () => {
      useCartStore.getState().setCustomerPhone('081234567890');
      expect(useCartStore.getState().customerPhone).toBe('6281234567890');

      useCartStore.getState().setCustomerPhone('+6289876543210');
      expect(useCartStore.getState().customerPhone).toBe('6289876543210');

      useCartStore.getState().setCustomerPhone('85511223344');
      expect(useCartStore.getState().customerPhone).toBe('6285511223344');

      useCartStore.getState().setCustomerName('Budi Santoso');
      expect(useCartStore.getState().customerName).toBe('Budi Santoso');
    });

    it('requires mandatory customerName before allowing checkout even without phone', async () => {
      useCartStore.getState().addItem(availableDrinkProduct); // 22.000
      useCartStore.getState().setPaymentMethod('QRIS');
      useCartStore.getState().setPaymentReference('4829');

      // Initially customerName is empty -> cannot checkout
      expect(useCartStore.getState().canCheckout()).toBe(false);

      const mockRepo = {
        submitCheckout: vi.fn().mockResolvedValue({
          invoice_number: 'KCK-261109-0100',
          created_at: Date.now(),
          status: 'COMPLETED',
          payment_method: 'QRIS',
          payment_reference: '4829',
          total_amount: 22000,
          items: [],
        } as PublicReceiptData),
      } as unknown as IPosRepository;

      await expect(useCartStore.getState().submitCheckout(mockRepo)).rejects.toThrow(
        'Nama pelanggan wajib diisi sebelum checkout'
      );
      expect(mockRepo.submitCheckout).not.toHaveBeenCalled();

      // Fill only whitespace -> still invalid
      useCartStore.getState().setCustomerName('   ');
      expect(useCartStore.getState().canCheckout()).toBe(false);

      // Fill customerName WITHOUT phone -> valid and submits customer.name + default membership_type KONCO
      useCartStore.getState().setCustomerName('Siti Aminah');
      expect(useCartStore.getState().canCheckout()).toBe(true);

      await useCartStore.getState().submitCheckout(mockRepo);
      expect(mockRepo.submitCheckout).toHaveBeenCalledTimes(1);
      const sentPayload = (mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(sentPayload.customer).toEqual({ name: 'Siti Aminah', membership_type: 'KONCO' });
      expect(sentPayload.customer.phone).toBeUndefined();
      expect(sentPayload.order_type).toBe('DINE_IN');
    });
  });

  describe('4. Metode Bayar & Kalkulasi Kembalian CASH', () => {
    it('calculates total and change accurately in INTEGER Rupiah', () => {
      useCartStore.getState().addItem(availableDrinkProduct); // 22.000
      useCartStore.getState().addItem(trackedProductLowStock); // 85.000
      useCartStore.getState().setCustomerName('Pelanggan Tunai');

      const total = useCartStore.getState().getTotalAmount();
      expect(total).toBe(107000);
      expect(Number.isInteger(total)).toBe(true);

      // CASH Payment
      useCartStore.getState().setPaymentMethod('CASH');

      // Insufficient cash: 100.000 < 107.000
      useCartStore.getState().setCashReceived(100000);
      expect(useCartStore.getState().isCashSufficient()).toBe(false);
      expect(useCartStore.getState().getChangeAmount()).toBe(0);
      expect(useCartStore.getState().canCheckout()).toBe(false);

      // Sufficient cash: 150.000 >= 107.000 -> change = 43.000
      useCartStore.getState().setCashReceived(150000);
      expect(useCartStore.getState().isCashSufficient()).toBe(true);
      expect(useCartStore.getState().getChangeAmount()).toBe(43000);
      expect(useCartStore.getState().canCheckout()).toBe(true);
    });
  });

  describe('5. Stage 9 — Stacked Discounts, Menu Custom, Order Type, Membership & QRIS 4-Digit', () => {
    const now = Date.now();
    const productPromo: LocalDiscount = {
      id: '01931000-0000-7000-8000-000000000701',
      name: 'Diskon Latte 2.000',
      scope: 'PRODUCT',
      product_id: availableDrinkProduct.id,
      discount_type: 'FIXED',
      discount_value: 2000,
      start_at: now - 60_000,
      end_at: now + 3_600_000,
      is_active: 1,
    };

    const cartPromo: LocalDiscount = {
      id: '01931000-0000-7000-8000-000000000702',
      name: 'Promo Keranjang 10%',
      scope: 'CART',
      product_id: null,
      discount_type: 'PERCENTAGE',
      discount_value: 10,
      start_at: now - 60_000,
      end_at: now + 3_600_000,
      is_active: 1,
    };

    it('calculates stacked PRODUCT discount first then CART discount and attaches discount_id on checkout', async () => {
      useCartStore.getState().setDiscounts([productPromo, cartPromo]);
      useCartStore.getState().addItem(availableDrinkProduct); // 22.000 - 2.000 = 20.000

      expect(useCartStore.getState().getGrossSubtotal()).toBe(22000);
      expect(useCartStore.getState().getItemDiscountsTotal()).toBe(2000);
      expect(useCartStore.getState().getSubtotalAfterItemDiscount()).toBe(20000);
      // 10% of 20.000 = 2.000 -> 18.000
      expect(useCartStore.getState().getCartDiscountResolution().cartDiscount).toBe(2000);
      expect(useCartStore.getState().getTotalAmount()).toBe(18000);

      useCartStore.getState().setCustomerName('Budi Promo');
      useCartStore.getState().setOrderType('TAKEAWAY');
      useCartStore.getState().setCustomerMembership('KONCO');
      useCartStore.getState().setPaymentMethod('CASH');
      useCartStore.getState().setCashReceived(20000);

      const mockRepo = {
        submitCheckout: vi.fn().mockResolvedValue({
          invoice_number: 'KCK-261115-0001',
          created_at: Date.now(),
          status: 'COMPLETED',
          order_type: 'TAKEAWAY',
          payment_method: 'CASH',
          subtotal_before_discount: 22000,
          discount_amount: 4000,
          discount_id: cartPromo.id,
          total_amount: 18000,
          cash_received: 20000,
          change_amount: 2000,
          customer_membership_snapshot: 'KONCO',
          items: [],
        } as PublicReceiptData),
      } as unknown as IPosRepository;

      await useCartStore.getState().submitCheckout(mockRepo);

      const sentPayload = (mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(sentPayload.order_type).toBe('TAKEAWAY');
      expect(sentPayload.discount_id).toBe(cartPromo.id);
      expect(sentPayload.customer).toEqual({ name: 'Budi Promo', membership_type: 'KONCO' });

      // Switching to KOMPENI automatically resets orderType back to DINE_IN
      useCartStore.getState().setOrderType('TAKEAWAY');
      expect(useCartStore.getState().orderType).toBe('TAKEAWAY');
      useCartStore.getState().setCustomerMembership('KOMPENI');
      expect(useCartStore.getState().customerMembership).toBe('KOMPENI');
      expect(useCartStore.getState().orderType).toBe('DINE_IN');

      // Resets orderType & membership back to defaults
      useCartStore.getState().clearCart();
      expect(useCartStore.getState().orderType).toBe('DINE_IN');
      expect(useCartStore.getState().customerMembership).toBe('KONCO');
    });

    it('adds 1-cart ephemeral Menu Custom items and includes custom_name/custom_price in payload', async () => {
      const ok = useCartStore.getState().addCustomItem('Kopi Request Oat Milk', 35000, 2, 'Gelas terpisah');
      expect(ok).toBe(true);
      expect(useCartStore.getState().items).toHaveLength(1);
      expect(useCartStore.getState().items[0]?.isCustom).toBe(true);
      expect(useCartStore.getState().getTotalAmount()).toBe(70000);

      // Re-pricing discounts leaves custom item discount at 0 while allowing stacked CART discount
      useCartStore.getState().setDiscounts([cartPromo]);
      expect(useCartStore.getState().getItemDiscountsTotal()).toBe(0);
      expect(useCartStore.getState().getTotalAmount()).toBe(63000); // 70.000 - 10%

      useCartStore.getState().setDiscounts([]);
      useCartStore.getState().setCustomerName('Tamu Custom');
      useCartStore.getState().setPaymentMethod('CASH');
      useCartStore.getState().setCashReceived(70000);

      const mockRepo = {
        submitCheckout: vi.fn().mockResolvedValue({
          invoice_number: 'KCK-261115-0002',
          created_at: Date.now(),
          status: 'COMPLETED',
          payment_method: 'CASH',
          total_amount: 70000,
          items: [],
        } as PublicReceiptData),
      } as unknown as IPosRepository;

      await useCartStore.getState().submitCheckout(mockRepo);
      const sentPayload = (mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(sentPayload.items[0]).toEqual({
        is_custom_item: true,
        custom_name: 'Kopi Request Oat Milk',
        custom_price: 35000,
        qty: 2,
        notes: 'Gelas terpisah',
      });
      // Custom item does not linger in next cart
      expect(useCartStore.getState().items).toHaveLength(0);
    });

    it('enforces mandatory exact 4-digit QRIS reference code and preserves leading zeros', async () => {
      useCartStore.getState().addItem(availableDrinkProduct);
      useCartStore.getState().setCustomerName('Pelanggan QRIS');
      useCartStore.getState().setPaymentMethod('QRIS');

      // Empty or <4 digits rejected
      expect(useCartStore.getState().isQrisReferenceValid()).toBe(false);
      expect(useCartStore.getState().canCheckout()).toBe(false);

      useCartStore.getState().setPaymentReference('123');
      expect(useCartStore.getState().isQrisReferenceValid()).toBe(false);
      expect(useCartStore.getState().canCheckout()).toBe(false);

      const mockRepo = {
        submitCheckout: vi.fn(),
      } as unknown as IPosRepository;

      await expect(useCartStore.getState().submitCheckout(mockRepo)).rejects.toThrow(/4 digit/i);
      expect(mockRepo.submitCheckout).not.toHaveBeenCalled();

      // Leading zero 4-digit accepted cleanly
      useCartStore.getState().setPaymentReference('0042');
      expect(useCartStore.getState().isQrisReferenceValid()).toBe(true);
      expect(useCartStore.getState().canCheckout()).toBe(true);

      // Switching payment method clears stale reference
      useCartStore.getState().setPaymentMethod('TRANSFER');
      expect(useCartStore.getState().paymentReference).toBe('');
    });

    it('rejects non-zero TEMPO DP when total is 0 and enforces 4-digit QRIS reference on TEMPO DP > 0', async () => {
      const freeCartPromo = {
        ...cartPromo,
        id: '01931000-0000-7000-8000-000000000999',
        discount_value: 100,
      };
      useCartStore.getState().setDiscounts([freeCartPromo]);
      useCartStore.getState().addItem(availableDrinkProduct);
      useCartStore.getState().setCustomerMembership('KOMPENI');
      useCartStore.getState().setCustomerName('B2B Gratis');
      useCartStore.getState().setIsTempo(true);
      useCartStore.getState().setDueDate('2026-12-31');
      expect(useCartStore.getState().getTotalAmount()).toBe(0);

      useCartStore.getState().setDownPaymentAmount(5000);
      expect(useCartStore.getState().isDownPaymentValid()).toBe(false);
      expect(useCartStore.getState().canCheckout()).toBe(false);

      // With non-zero total & QRIS DP > 0, require exact 4-digit QRIS reference
      useCartStore.getState().setDiscounts([]);
      useCartStore.getState().setDownPaymentAmount(10000);
      useCartStore.getState().setPaymentMethod('QRIS');
      expect(useCartStore.getState().isQrisReferenceValid()).toBe(false);
      expect(useCartStore.getState().canCheckout()).toBe(false);

      useCartStore.getState().setPaymentReference('1234');
      expect(useCartStore.getState().isQrisReferenceValid()).toBe(true);
      expect(useCartStore.getState().canCheckout()).toBe(true);

      const mockRepo = {
        submitCheckout: vi.fn().mockResolvedValue({
          invoice_number: 'KCK-261201-0099',
          created_at: Date.now(),
          status: 'COMPLETED',
          payment_method: 'TEMPO',
          payment_reference: '1234',
          total_amount: 22000,
          paid_amount: 10000,
          remaining_amount: 12000,
          items: [],
        } as PublicReceiptData),
      } as unknown as IPosRepository;

      await useCartStore.getState().submitCheckout(mockRepo);
      const sent = (mockRepo.submitCheckout as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(sent.is_tempo).toBe(true);
      expect(sent.payment_method).toBe('QRIS');
      expect(sent.down_payment_amount).toBe(10000);
      expect(sent.payment_reference).toBe('1234');
    });
  });
});
