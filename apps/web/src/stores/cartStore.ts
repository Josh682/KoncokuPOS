/**
 * Zustand Cart & Checkout Store
 * References:
 * - docs/specs/02-catalog-and-checkout.md
 * - docs/DESIGN_SYSTEM.md (Section 2.2)
 *
 * Enforces:
 * - 0 network calls during cart operations (<16ms instant feedback)
 * - UUIDv7 Idempotency Key Lifecycle (preserved across retries, rotated only on clear/complete)
 * - Hybrid inventory stock validation (TRACKED_STOCK capped at stock_qty)
 * - Integer currency calculations
 * - Stacked discounts (PRODUCT first, then CART)
 */

import { create } from 'zustand';
import {
  generateUUIDv7,
  normalizeIndonesianPhone,
  formatCustomizationNotes,
  isValidIsoDateString,
  QrisReferenceSchema,
  resolveBestProductDiscount,
  resolveBestCartDiscount,
  type LocalProduct,
  type LocalDiscount,
  type CartDiscountResolution,
  type OrderType,
  type MembershipType,
  type PaymentMethod,
  type PublicReceiptData,
  type CreateTransactionInput,
  type ItemCustomization,
} from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../services/posRepository';

export interface CartItem {
  id: string; // Unique cart item UUID (or 'custom:<uuid>' for 1-cart custom items)
  product: LocalProduct;
  qty: number;
  baseUnitPrice: number; // Base sell_price before product discount (Integer Rupiah)
  unitDiscount: number; // Per-unit product discount (Integer Rupiah)
  effectiveUnitPrice: number; // Effective unit price after product discount (Integer Rupiah)
  subtotal: number; // qty * effectiveUnitPrice (Integer Rupiah)
  customization?: ItemCustomization;
  notes?: string;
  isCustom?: boolean;
  customName?: string;
  customPrice?: number;
}

export interface CartState {
  // Idempotency Key (UUIDv7)
  idempotencyKey: string;

  // Active Draft Items & Order Metadata
  items: CartItem[];
  orderType: OrderType;

  // CRM Customer Data
  customerPhone: string;
  customerName: string;
  customerMembership: MembershipType;

  // Local Cached Discounts & Selected Cart Promo
  activeDiscounts: LocalDiscount[];
  selectedCartDiscountId: string | null;

  // Payment Options
  paymentMethod: PaymentMethod;
  cashReceived: number; // Integer Rupiah
  paymentReference: string; // Last 4 digits (QRIS) or Sender Note (TRANSFER)
  isTempo: boolean; // Separated Tempo toggle (KOMPENI only)
  downPaymentAmount: number; // Optional DP / partial payment when isTempo === true
  dueDate: string; // YYYY-MM-DD (WIB), required when isTempo === true

  // Checkout Status & Modals
  isSubmitting: boolean;
  isConfirmationOpen: boolean;
  lastReceipt: PublicReceiptData | null;
  error: string | null;

  // Computed Helpers
  getGrossSubtotal: () => number;
  getItemDiscountsTotal: () => number;
  getSubtotalAfterItemDiscount: () => number;
  getCartDiscountResolution: () => CartDiscountResolution;
  getTotalAmount: () => number;
  getTotalItemsCount: () => number;
  getChangeAmount: () => number;
  isCashSufficient: () => boolean;
  isQrisReferenceValid: () => boolean;
  isTempoDueDateValid: () => boolean;
  isDownPaymentValid: () => boolean;
  isPaymentValid: () => boolean;
  canCheckout: () => boolean;

  // Actions
  addItem: (
    product: LocalProduct,
    customization?: ItemCustomization,
    notes?: string,
    qty?: number
  ) => boolean;
  addCustomItem: (name: string, price: number, qty?: number, notes?: string) => boolean;
  removeItem: (itemIdOrProductId: string) => void;
  updateQty: (itemIdOrProductId: string, delta: number) => boolean;
  setQty: (itemIdOrProductId: string, qty: number) => boolean;
  updateItemCustomization: (
    itemId: string,
    customization?: ItemCustomization,
    notes?: string
  ) => void;

  setOrderType: (orderType: OrderType) => void;
  setCustomerPhone: (phone: string) => void;
  setCustomerName: (name: string) => void;
  setCustomerMembership: (membership: MembershipType) => void;
  setDiscounts: (discounts: LocalDiscount[]) => void;
  setSelectedCartDiscountId: (discountId: string | null) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setCashReceived: (amount: number) => void;
  setPaymentReference: (ref: string) => void;
  setIsTempo: (isTempo: boolean) => void;
  setDownPaymentAmount: (amount: number) => void;
  setDueDate: (dueDate: string) => void;
  setConfirmationOpen: (open: boolean) => void;

  clearCart: () => void;
  resetError: () => void;
  resetCheckout: () => void;
  submitCheckout: (repo?: IPosRepository) => Promise<PublicReceiptData>;
}

function isSameCustomization(
  a?: ItemCustomization,
  b?: ItemCustomization,
  notesA?: string,
  notesB?: string
): boolean {
  const tempA = a?.temperature || null;
  const tempB = b?.temperature || null;
  const sugarA = a?.sugar_level || null;
  const sugarB = b?.sugar_level || null;
  const iceA = a?.ice_level || null;
  const iceB = b?.ice_level || null;
  const nA = (notesA || a?.notes || '').trim();
  const nB = (notesB || b?.notes || '').trim();

  return tempA === tempB && sugarA === sugarB && iceA === iceB && nA === nB;
}

function computeItemPricing(
  product: LocalProduct,
  qty: number,
  activeDiscounts: readonly LocalDiscount[],
  nowMs: number,
  isCustom?: boolean,
  customPrice?: number
): Pick<CartItem, 'baseUnitPrice' | 'unitDiscount' | 'effectiveUnitPrice' | 'subtotal'> {
  if (isCustom) {
    const unit = Math.round(customPrice ?? product.sell_price);
    return {
      baseUnitPrice: unit,
      unitDiscount: 0,
      effectiveUnitPrice: unit,
      subtotal: Math.round(qty * unit),
    };
  }

  const baseUnitPrice = Math.round(product.sell_price);
  const res = resolveBestProductDiscount(product.id, baseUnitPrice, activeDiscounts, nowMs);
  return {
    baseUnitPrice,
    unitDiscount: res.unitDiscount,
    effectiveUnitPrice: res.effectiveSellPrice,
    subtotal: Math.round(qty * res.effectiveSellPrice),
  };
}

export const useCartStore = create<CartState>((set, get) => ({
  // Initialize with UUIDv7
  idempotencyKey: generateUUIDv7(),
  items: [],
  orderType: 'DINE_IN',
  customerPhone: '',
  customerName: '',
  customerMembership: 'KONCO',
  activeDiscounts: [],
  selectedCartDiscountId: null,
  paymentMethod: 'CASH',
  cashReceived: 0,
  paymentReference: '',
  isTempo: false,
  downPaymentAmount: 0,
  dueDate: '',
  isSubmitting: false,
  isConfirmationOpen: false,
  lastReceipt: null,
  error: null,

  getGrossSubtotal: () => {
    return get().items.reduce((sum, item) => {
      const unit = item.isCustom
        ? Math.round(item.customPrice ?? item.product.sell_price)
        : Math.round(item.baseUnitPrice ?? item.product.sell_price);
      return sum + Math.round(item.qty * unit);
    }, 0);
  },

  getItemDiscountsTotal: () => {
    return get().items.reduce((sum, item) => {
      if (item.isCustom) return sum;
      return sum + Math.round(item.qty * (item.unitDiscount ?? 0));
    }, 0);
  },

  getSubtotalAfterItemDiscount: () => {
    return get().items.reduce((sum, item) => sum + item.subtotal, 0);
  },

  getCartDiscountResolution: () => {
    const { items, activeDiscounts, selectedCartDiscountId, getSubtotalAfterItemDiscount } = get();
    const subtotalAfterItems = getSubtotalAfterItemDiscount();
    if (items.length === 0 || subtotalAfterItems <= 0) {
      return {
        discount: null,
        cartDiscount: 0,
        totalAmount: subtotalAfterItems,
      };
    }
    return resolveBestCartDiscount(
      subtotalAfterItems,
      activeDiscounts,
      Date.now(),
      selectedCartDiscountId
    );
  },

  getTotalAmount: () => {
    return get().getCartDiscountResolution().totalAmount;
  },

  getTotalItemsCount: () => {
    return get().items.reduce((sum, item) => sum + item.qty, 0);
  },

  getChangeAmount: () => {
    const { paymentMethod, cashReceived, isTempo, getTotalAmount } = get();
    if (paymentMethod !== 'CASH' || isTempo) return 0;
    const total = getTotalAmount();
    return cashReceived >= total ? cashReceived - total : 0;
  },

  isCashSufficient: () => {
    const { paymentMethod, cashReceived, isTempo, getTotalAmount } = get();
    if (paymentMethod !== 'CASH' || isTempo) return true;
    return cashReceived >= getTotalAmount();
  },

  isQrisReferenceValid: () => {
    const { paymentMethod, paymentReference, isTempo, downPaymentAmount } = get();
    if (paymentMethod !== 'QRIS') return true;
    if (isTempo && downPaymentAmount <= 0) return true;
    return QrisReferenceSchema.safeParse(paymentReference).success;
  },

  isTempoDueDateValid: () => {
    const { isTempo, paymentMethod, dueDate } = get();
    if (!isTempo && paymentMethod !== 'TEMPO') return true;
    return Boolean(dueDate && isValidIsoDateString(dueDate));
  },

  isDownPaymentValid: () => {
    const { isTempo, downPaymentAmount, getTotalAmount } = get();
    if (!isTempo) return true;
    const total = getTotalAmount();
    return downPaymentAmount >= 0 && (total === 0 ? downPaymentAmount === 0 : downPaymentAmount < total);
  },

  isPaymentValid: () => {
    return (
      get().isCashSufficient() &&
      get().isQrisReferenceValid() &&
      get().isTempoDueDateValid() &&
      get().isDownPaymentValid()
    );
  },

  canCheckout: () => {
    const {
      items,
      isSubmitting,
      isCashSufficient,
      isQrisReferenceValid,
      isTempoDueDateValid,
      isDownPaymentValid,
      customerName,
    } = get();
    return (
      items.length > 0 &&
      customerName.trim().length > 0 &&
      !isSubmitting &&
      isCashSufficient() &&
      isQrisReferenceValid() &&
      isTempoDueDateValid() &&
      isDownPaymentValid()
    );
  },

  /**
   * Add Catalog Item to Cart
   * Validates stock constraints:
   * - TRACKED_STOCK cannot exceed stock_qty across all variants
   * - Unavailable products (is_available === 0 or stock_qty <= 0) rejected
   */
  addItem: (
    product: LocalProduct,
    customization?: ItemCustomization,
    notes?: string,
    qtyToAdd: number = 1
  ): boolean => {
    // 1. Availability check
    if (product.is_available === 0) {
      set({ error: `Produk '${product.name}' sedang tidak tersedia` });
      return false;
    }

    if (product.inventory_type === 'TRACKED_STOCK' && product.stock_qty <= 0) {
      set({ error: `Stok produk '${product.name}' telah habis` });
      return false;
    }

    const { items, activeDiscounts } = get();
    const nowMs = Date.now();

    // Check tracked stock against total in-cart qty of this catalog product
    if (product.inventory_type === 'TRACKED_STOCK') {
      const currentTotalQty = items
        .filter((i) => !i.isCustom && i.product.id === product.id)
        .reduce((sum, i) => sum + i.qty, 0);

      if (currentTotalQty + qtyToAdd > product.stock_qty) {
        set({
          error: `Stok ${product.name} tidak mencukupi (Maksimal: ${product.stock_qty})`,
        });
        return false;
      }
    }

    // Find item with exact same customization (non-custom only)
    const existingIndex = items.findIndex(
      (item) =>
        !item.isCustom &&
        item.product.id === product.id &&
        isSameCustomization(item.customization, customization, item.notes, notes)
    );

    if (existingIndex >= 0) {
      const existing = items[existingIndex]!;
      const nextQty = existing.qty + qtyToAdd;
      const pricing = computeItemPricing(product, nextQty, activeDiscounts, nowMs);

      const updatedItems = [...items];
      updatedItems[existingIndex] = {
        ...existing,
        product,
        qty: nextQty,
        ...pricing,
      };

      set({ items: updatedItems, error: null });
      return true;
    } else {
      const effectiveNotes = notes?.trim() || customization?.notes?.trim() || undefined;
      const pricing = computeItemPricing(product, qtyToAdd, activeDiscounts, nowMs);
      const updatedItems: CartItem[] = [
        ...items,
        {
          id: generateUUIDv7(),
          product,
          qty: qtyToAdd,
          ...pricing,
          customization,
          notes: effectiveNotes,
        },
      ];

      set({ items: updatedItems, error: null });
      return true;
    }
  },

  /**
   * Add Ephemeral 1-Cart Custom Menu Item (not saved to Dexie/catalog)
   */
  addCustomItem: (name: string, price: number, qty: number = 1, notes?: string): boolean => {
    const trimmedName = name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      set({ error: 'Nama menu custom wajib diisi (1–100 karakter)' });
      return false;
    }

    const intPrice = Math.round(price);
    if (!Number.isInteger(intPrice) || intPrice <= 0) {
      set({ error: 'Harga menu custom wajib berupa bilangan bulat > Rp 0' });
      return false;
    }

    const intQty = Math.round(qty);
    if (!Number.isInteger(intQty) || intQty <= 0) {
      set({ error: 'Jumlah menu custom minimal 1' });
      return false;
    }

    const customId = `custom:${generateUUIDv7()}`;
    const virtualProduct: LocalProduct = {
      id: customId,
      sku: 'CUSTOM',
      name: trimmedName,
      category: 'COFFEE',
      sell_price: intPrice,
      inventory_type: 'AVAILABILITY_ONLY',
      stock_qty: 0,
      unit: 'pcs',
      is_available: 1,
      image_url: null,
      version: 0,
    };

    const trimmedNotes = notes?.trim() || undefined;
    const subtotal = Math.round(intQty * intPrice);

    const { items } = get();
    const updatedItems: CartItem[] = [
      ...items,
      {
        id: customId,
        product: virtualProduct,
        qty: intQty,
        baseUnitPrice: intPrice,
        unitDiscount: 0,
        effectiveUnitPrice: intPrice,
        subtotal,
        notes: trimmedNotes,
        isCustom: true,
        customName: trimmedName,
        customPrice: intPrice,
      },
    ];

    set({ items: updatedItems, error: null });
    return true;
  },

  removeItem: (itemIdOrProductId: string) => {
    const { items } = get();
    const hasItemWithId = items.some((item) => item.id === itemIdOrProductId);
    const nextItems = items.filter((item) =>
      hasItemWithId ? item.id !== itemIdOrProductId : item.product.id !== itemIdOrProductId
    );
    set({ items: nextItems, error: null });
  },

  updateQty: (itemIdOrProductId: string, delta: number): boolean => {
    const { items, activeDiscounts } = get();
    let existingIndex = items.findIndex((item) => item.id === itemIdOrProductId);
    if (existingIndex < 0) {
      existingIndex = items.findIndex((item) => item.product.id === itemIdOrProductId);
    }
    if (existingIndex < 0) return false;

    const existing = items[existingIndex]!;
    const nextQty = existing.qty + delta;

    if (nextQty <= 0) {
      get().removeItem(existing.id);
      return true;
    }

    if (!existing.isCustom && existing.product.inventory_type === 'TRACKED_STOCK') {
      const currentTotalQty = items
        .filter((i) => !i.isCustom && i.product.id === existing.product.id)
        .reduce((sum, i) => sum + i.qty, 0);

      if (currentTotalQty + delta > existing.product.stock_qty) {
        set({
          error: `Stok ${existing.product.name} tidak mencukupi (Maksimal: ${existing.product.stock_qty})`,
        });
        return false;
      }
    }

    const pricing = computeItemPricing(
      existing.product,
      nextQty,
      activeDiscounts,
      Date.now(),
      existing.isCustom,
      existing.customPrice
    );

    const updatedItems = [...items];
    updatedItems[existingIndex] = {
      ...existing,
      qty: nextQty,
      ...pricing,
    };

    set({ items: updatedItems, error: null });
    return true;
  },

  setQty: (itemIdOrProductId: string, qty: number): boolean => {
    if (qty <= 0) {
      get().removeItem(itemIdOrProductId);
      return true;
    }

    const { items, activeDiscounts } = get();
    let existingIndex = items.findIndex((item) => item.id === itemIdOrProductId);
    if (existingIndex < 0) {
      existingIndex = items.findIndex((item) => item.product.id === itemIdOrProductId);
    }
    if (existingIndex < 0) return false;

    const existing = items[existingIndex]!;

    if (!existing.isCustom && existing.product.inventory_type === 'TRACKED_STOCK') {
      const otherQty = items
        .filter((i) => !i.isCustom && i.product.id === existing.product.id && i.id !== existing.id)
        .reduce((sum, i) => sum + i.qty, 0);

      if (otherQty + qty > existing.product.stock_qty) {
        set({
          error: `Stok ${existing.product.name} tidak mencukupi (Maksimal: ${existing.product.stock_qty})`,
        });
        return false;
      }
    }

    const pricing = computeItemPricing(
      existing.product,
      qty,
      activeDiscounts,
      Date.now(),
      existing.isCustom,
      existing.customPrice
    );

    const updatedItems = [...items];
    updatedItems[existingIndex] = {
      ...existing,
      qty,
      ...pricing,
    };

    set({ items: updatedItems, error: null });
    return true;
  },

  updateItemCustomization: (
    itemId: string,
    customization?: ItemCustomization,
    notes?: string
  ) => {
    const { items } = get();
    const existingIndex = items.findIndex((item) => item.id === itemId || item.product.id === itemId);
    if (existingIndex < 0) return;

    const existing = items[existingIndex]!;
    const effectiveNotes = notes?.trim() || customization?.notes?.trim() || undefined;

    const updatedItems = [...items];
    updatedItems[existingIndex] = {
      ...existing,
      customization,
      notes: effectiveNotes,
    };

    set({ items: updatedItems, error: null });
  },

  setOrderType: (orderType: OrderType) => {
    set({ orderType });
  },

  setCustomerPhone: (phone: string) => {
    const normalized = normalizeIndonesianPhone(phone);
    set({ customerPhone: normalized });
  },

  setCustomerName: (name: string) => {
    set({ customerName: name, error: null });
  },

  setCustomerMembership: (membership: MembershipType) => {
    if (membership === 'KONCO') {
      set({
        customerMembership: membership,
        isTempo: false,
        downPaymentAmount: 0,
        dueDate: '',
        error: null,
      });
    } else {
      set({
        customerMembership: membership,
        orderType: 'DINE_IN',
        error: null,
      });
    }
  },

  setDiscounts: (discounts: LocalDiscount[]) => {
    const nowMs = Date.now();
    const { items, selectedCartDiscountId } = get();
    const repricedItems = items.map((item) => ({
      ...item,
      ...computeItemPricing(
        item.product,
        item.qty,
        discounts,
        nowMs,
        item.isCustom,
        item.customPrice
      ),
    }));

    // Reset preferred cart discount if it disappeared from active list
    const stillExists =
      selectedCartDiscountId !== null &&
      discounts.some((d) => d.id === selectedCartDiscountId && d.scope === 'CART');

    set({
      activeDiscounts: discounts,
      items: repricedItems,
      selectedCartDiscountId: stillExists ? selectedCartDiscountId : null,
    });
  },

  setSelectedCartDiscountId: (discountId: string | null) => {
    set({ selectedCartDiscountId: discountId });
  },

  setPaymentMethod: (method: PaymentMethod) => {
    set({ paymentMethod: method, paymentReference: '', error: null });
  },

  setCashReceived: (amount: number) => {
    set({ cashReceived: Math.max(0, Math.round(amount)) });
  },

  setPaymentReference: (ref: string) => {
    set({ paymentReference: ref, error: null });
  },

  setIsTempo: (enabled: boolean) => {
    const { customerMembership } = get();
    if (enabled && customerMembership !== 'KOMPENI') {
      return;
    }
    if (!enabled) {
      set({ isTempo: false, downPaymentAmount: 0, dueDate: '', error: null });
    } else {
      set({ isTempo: true, error: null });
    }
  },

  setDownPaymentAmount: (amount: number) => {
    set({ downPaymentAmount: Math.max(0, Math.round(amount)), error: null });
  },

  setDueDate: (dueDate: string) => {
    set({ dueDate, error: null });
  },

  setConfirmationOpen: (open: boolean) => {
    set({ isConfirmationOpen: open });
  },

  /**
   * Clear Cart (Alur Cancel Sebelum Struk - CART_DRAFT)
   * Resets local Zustand state and generates a brand NEW UUIDv7 idempotency_key
   * 0 network calls!
   */
  clearCart: () => {
    set({
      idempotencyKey: generateUUIDv7(),
      items: [],
      orderType: 'DINE_IN',
      customerPhone: '',
      customerName: '',
      customerMembership: 'KONCO',
      selectedCartDiscountId: null,
      paymentMethod: 'CASH',
      cashReceived: 0,
      paymentReference: '',
      isTempo: false,
      downPaymentAmount: 0,
      dueDate: '',
      isSubmitting: false,
      isConfirmationOpen: false,
      error: null,
    });
  },

  resetError: () => {
    set({ error: null });
  },

  resetCheckout: () => {
    set({
      lastReceipt: null,
      error: null,
    });
  },

  /**
   * Submit Checkout Transaction
   * - Validates customer name, mandatory 4-digit QRIS reference, and cash sufficiency
   * - Retains idempotencyKey during network retry
   * - Generates NEW UUIDv7 idempotencyKey only on success
   */
  submitCheckout: async (repo: IPosRepository = posRepository): Promise<PublicReceiptData> => {
    const state = get();

    if (state.items.length === 0) {
      const err = new Error('Keranjang masih kosong');
      set({ error: err.message });
      throw err;
    }

    const trimmedCustomerName = state.customerName.trim();
    if (!trimmedCustomerName) {
      const err = new Error('Nama pelanggan wajib diisi sebelum checkout');
      set({ error: err.message });
      throw err;
    }

    const isTempoTx = state.isTempo || state.paymentMethod === 'TEMPO';
    const dpAmount = isTempoTx ? Math.round(state.downPaymentAmount) : 0;

    let validatedQrisRef: string | undefined;
    if (state.paymentMethod === 'QRIS' && (!isTempoTx || dpAmount > 0)) {
      const qrisParsed = QrisReferenceSchema.safeParse(state.paymentReference);
      if (!qrisParsed.success) {
        const msg =
          qrisParsed.error.issues[0]?.message ||
          'Wajib mengisi tepat 4 digit angka terakhir kode referensi QRIS';
        set({ error: msg });
        throw new Error(msg);
      }
      validatedQrisRef = qrisParsed.data;
    }

    const totalAmount = state.getTotalAmount();

    if (isTempoTx) {
      if (state.customerMembership !== 'KOMPENI') {
        const err = new Error('Penjualan tempo hanya tersedia untuk pelanggan Kompeni');
        set({ error: err.message });
        throw err;
      }
      if (!isValidIsoDateString(state.dueDate)) {
        const err = new Error('Tanggal jatuh tempo wajib diisi untuk penjualan tempo');
        set({ error: err.message });
        throw err;
      }
      if ((totalAmount === 0 && dpAmount > 0) || (totalAmount > 0 && dpAmount >= totalAmount)) {
        const err = new Error(
          totalAmount === 0
            ? 'Total tagihan Rp 0 tidak dapat disertai uang muka / DP'
            : 'Uang muka harus lebih kecil dari total tagihan; nonaktifkan Tempo untuk pembayaran penuh'
        );
        set({ error: err.message });
        throw err;
      }
    }

    if (!isTempoTx && state.paymentMethod === 'CASH' && state.cashReceived < totalAmount) {
      const err = new Error(
        `Uang tunai kurang (Total: Rp ${totalAmount.toLocaleString('id-ID')}, Diterima: Rp ${state.cashReceived.toLocaleString('id-ID')})`
      );
      set({ error: err.message });
      throw err;
    }

    set({ isSubmitting: true, error: null });

    const cartResolution = state.getCartDiscountResolution();

    const payload: CreateTransactionInput = {
      idempotency_key: state.idempotencyKey,
      order_type: state.orderType,
      payment_method: state.paymentMethod,
      payment_reference:
        isTempoTx && dpAmount === 0
          ? undefined
          : state.paymentMethod === 'QRIS'
            ? validatedQrisRef
            : state.paymentReference
              ? state.paymentReference.trim()
              : undefined,
      is_tempo: isTempoTx ? true : undefined,
      down_payment_amount: isTempoTx ? dpAmount : undefined,
      due_date: isTempoTx ? state.dueDate : undefined,
      cash_received:
        !isTempoTx && state.paymentMethod === 'CASH' ? state.cashReceived : undefined,
      discount_id: cartResolution.discount?.id ?? null,
      customer: {
        name: trimmedCustomerName,
        membership_type: state.customerMembership,
        ...(state.customerPhone ? { phone: state.customerPhone } : {}),
      },
      items: state.items.map((item) => {
        const formattedNotes = formatCustomizationNotes(item.customization, item.notes);
        if (item.isCustom) {
          return {
            is_custom_item: true as const,
            custom_name: item.customName || item.product.name,
            custom_price: Math.round(item.customPrice ?? item.product.sell_price),
            qty: item.qty,
            notes: formattedNotes || undefined,
          };
        }
        return {
          product_id: item.product.id,
          qty: item.qty,
          notes: formattedNotes || undefined,
        };
      }),
    };

    try {
      const receipt = await repo.submitCheckout(payload);

      // On SUCCESS: Save receipt, clear cart, and ROTATE idempotency_key to new UUIDv7
      set({
        idempotencyKey: generateUUIDv7(),
        items: [],
        orderType: 'DINE_IN',
        customerPhone: '',
        customerName: '',
        customerMembership: 'KONCO',
        selectedCartDiscountId: null,
        paymentMethod: 'CASH',
        cashReceived: 0,
        paymentReference: '',
        isTempo: false,
        downPaymentAmount: 0,
        dueDate: '',
        isSubmitting: false,
        lastReceipt: receipt,
        error: null,
      });

      return receipt;
    } catch (err: unknown) {
      // On FAILURE: DO NOT rotate idempotencyKey! Keep it locked for retry
      const errMsg = (err as Error)?.message || 'Terjadi kesalahan saat memproses pembayaran';
      set({
        isSubmitting: false,
        error: errMsg,
      });
      throw err;
    }
  },
}));
