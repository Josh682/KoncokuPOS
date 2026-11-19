import React, { useEffect, useId, useState } from 'react';
import {
  isDiscountActiveAt,
  type LocalCustomer,
  type MembershipType,
  type OrderType,
  type PaymentMethod,
} from '@koncoku/shared';
import { useCartStore, type CartItem, type CartState } from '../../stores/cartStore';
import { posRepository } from '../../services/posRepository';
import { formatRupiah } from '../../utils/format';

export interface ActiveCartPanelProps {
  onEditItem?: (item: CartItem) => void;
  ssrSnapshot?: Partial<
    Pick<
      CartState,
      | 'items'
      | 'orderType'
      | 'customerMembership'
      | 'paymentMethod'
      | 'paymentReference'
      | 'activeDiscounts'
    >
  >;
}

const ORDER_TYPE_OPTIONS: ReadonlyArray<{ value: OrderType; label: string; icon: string }> = [
  { value: 'DINE_IN', label: 'Dine In', icon: '🍽️' },
  { value: 'TAKEAWAY', label: 'Takeaway', icon: '🛍️' },
];

const MEMBERSHIP_OPTIONS: ReadonlyArray<{
  value: MembershipType;
  label: string;
  hint: string;
}> = [
  { value: 'KONCO', label: 'Konco', hint: 'Perseorangan' },
  { value: 'KOMPENI', label: 'Kompeni', hint: 'Owner Toko Kopi' },
];

export const ActiveCartPanel: React.FC<ActiveCartPanelProps> = ({ onEditItem, ssrSnapshot }) => {
  const qrisInputId = useId();
  const qrisHintId = useId();
  const qrisErrorId = useId();
  const promoSelectId = useId();

  const storeItems = useCartStore((s) => s.items);
  const items = ssrSnapshot?.items ?? storeItems;
  const removeItem = useCartStore((s) => s.removeItem);
  const updateQty = useCartStore((s) => s.updateQty);
  const setConfirmationOpen = useCartStore((s) => s.setConfirmationOpen);

  const storeOrderType = useCartStore((s) => s.orderType);
  const orderType = ssrSnapshot?.orderType ?? storeOrderType;
  const setOrderType = useCartStore((s) => s.setOrderType);

  const customerPhone = useCartStore((s) => s.customerPhone);
  const customerName = useCartStore((s) => s.customerName);
  const storeCustomerMembership = useCartStore((s) => s.customerMembership);
  const customerMembership = ssrSnapshot?.customerMembership ?? storeCustomerMembership;
  const setCustomerPhone = useCartStore((s) => s.setCustomerPhone);
  const setCustomerName = useCartStore((s) => s.setCustomerName);
  const setCustomerMembership = useCartStore((s) => s.setCustomerMembership);

  const storeActiveDiscounts = useCartStore((s) => s.activeDiscounts);
  const activeDiscounts = ssrSnapshot?.activeDiscounts ?? storeActiveDiscounts;
  const selectedCartDiscountId = useCartStore((s) => s.selectedCartDiscountId);
  const setSelectedCartDiscountId = useCartStore((s) => s.setSelectedCartDiscountId);

  const storePaymentMethod = useCartStore((s) => s.paymentMethod);
  const paymentMethod = ssrSnapshot?.paymentMethod ?? storePaymentMethod;
  const cashReceived = useCartStore((s) => s.cashReceived);
  const storePaymentReference = useCartStore((s) => s.paymentReference);
  const paymentReference = ssrSnapshot?.paymentReference ?? storePaymentReference;
  const setPaymentMethod = useCartStore((s) => s.setPaymentMethod);
  const setCashReceived = useCartStore((s) => s.setCashReceived);
  const setPaymentReference = useCartStore((s) => s.setPaymentReference);

  const isSubmitting = useCartStore((s) => s.isSubmitting);
  const error = useCartStore((s) => s.error);
  const resetError = useCartStore((s) => s.resetError);
  const submitCheckout = useCartStore((s) => s.submitCheckout);

  const grossSubtotal = useCartStore((s) => s.getGrossSubtotal)();
  const itemDiscountsTotal = useCartStore((s) => s.getItemDiscountsTotal)();
  const cartDiscountResolution = useCartStore((s) => s.getCartDiscountResolution)();
  const totalAmount = useCartStore((s) => s.getTotalAmount)();
  const totalItemsCount = useCartStore((s) => s.getTotalItemsCount)();
  const changeAmount = useCartStore((s) => s.getChangeAmount)();
  const isCashSufficient = useCartStore((s) => s.isCashSufficient)();
  const isQrisReferenceValid = useCartStore((s) => s.isQrisReferenceValid)();
  const canCheckout = useCartStore((s) => s.canCheckout)();

  // Local state for raw phone input to allow natural typing before normalization
  const [rawPhone, setRawPhone] = useState(customerPhone);
  const [customerSuggestions, setCustomerSuggestions] = useState<LocalCustomer[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [qrisTouched, setQrisTouched] = useState(false);

  // Synchronize when store customerPhone changes externally (e.g. on clearCart)
  useEffect(() => {
    setRawPhone(customerPhone);
  }, [customerPhone]);

  useEffect(() => {
    if (paymentMethod !== 'QRIS' || items.length === 0) {
      setQrisTouched(false);
    }
  }, [paymentMethod, items.length]);

  // CRM Search: When cashier types >= 4 digits, search Dexie.js customers cache (<10ms)
  useEffect(() => {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length >= 4) {
      posRepository.searchCustomersByPhonePrefix(cleanDigits).then((results) => {
        setCustomerSuggestions(results);
        setShowSuggestions(results.length > 0);
      });
    } else {
      setCustomerSuggestions([]);
      setShowSuggestions(false);
    }
  }, [rawPhone]);

  const handlePhoneChange = (val: string) => {
    setRawPhone(val);
    setCustomerPhone(val);
    resetError();
  };

  const handleSelectCustomer = (customer: LocalCustomer) => {
    setRawPhone(customer.phone);
    setCustomerPhone(customer.phone);
    setCustomerName(customer.name);
    setCustomerMembership(customer.membership_type ?? 'KONCO');
    setShowSuggestions(false);
  };

  const handleCheckout = async () => {
    if (!canCheckout || isSubmitting) return;
    try {
      await submitCheckout(posRepository);
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', '/history');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    } catch {
      // Error handled in store and displayed in UI
    }
  };

  const activeCartPromos = activeDiscounts.filter(
    (d) => d.scope === 'CART' && isDiscountActiveAt(d, Date.now())
  );
  const hasAnyDiscount = itemDiscountsTotal > 0 || cartDiscountResolution.cartDiscount > 0;
  const qrisShowError = paymentMethod === 'QRIS' && qrisTouched && !isQrisReferenceValid;

  return (
    <div
      data-testid="active-cart-panel"
      className="flex h-full w-full flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-sm overflow-y-auto"
    >
      {/* 1. Panel Header: Cart Title, Draft Badge, Item Count, Clear Button + Order Type Toggle */}
      <div className="space-y-2.5 border-b border-stone-100 pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-black tracking-tight text-stone-900 uppercase">
              Keranjang
            </h2>
            <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-600">
              #KCK-Draft
            </span>
            <span className="rounded-full bg-stone-900 px-2 py-0.5 text-[11px] font-bold text-white">
              {totalItemsCount}
            </span>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              data-testid="clear-cart-button"
              onClick={() => setConfirmationOpen(true)}
              className="text-xs font-semibold text-red-600 hover:text-red-700 hover:underline"
            >
              Batal / Kosongkan
            </button>
          )}
        </div>

        {/* Order Type Segmented Toggle: DINE_IN (default) vs TAKEAWAY */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1">
          {ORDER_TYPE_OPTIONS.map((opt) => {
            const active = orderType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`order-type-${opt.value}`}
                aria-pressed={active}
                onClick={() => setOrderType(opt.value)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all ${
                  active
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <span>{opt.icon}</span>
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Scrollable Cart Items List */}
      <div className="flex-grow overflow-y-auto py-3 scrollbar-none space-y-2.5 min-h-[140px] max-h-[28vh]">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center py-6 text-stone-600">
            <svg
              className="h-9 w-9 text-stone-300 mb-2"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
              />
            </svg>
            <p className="text-xs font-medium">Keranjang masih kosong</p>
            <p className="text-[11px] text-stone-500 mt-0.5">
              Pilih produk di kiri atau tambah Menu Custom
            </p>
          </div>
        ) : (
          items.map((item) => {
            const isTracked = !item.isCustom && item.product.inventory_type === 'TRACKED_STOCK';
            const isAtMax = isTracked && item.qty >= item.product.stock_qty;
            const baseUnit = item.baseUnitPrice ?? item.product.sell_price;
            const effectiveUnit = item.effectiveUnitPrice ?? item.product.sell_price;
            const hasUnitDiscount = !item.isCustom && (item.unitDiscount ?? 0) > 0;

            return (
              <div
                key={item.id || item.product.id}
                data-testid={`cart-item-${item.product.id}`}
                className={`flex items-center justify-between rounded-xl p-2.5 border ${
                  item.isCustom
                    ? 'bg-amber-50/70 border-amber-200'
                    : 'bg-stone-50 border-stone-100'
                }`}
              >
                <div className="min-w-0 flex-grow pr-2">
                  <div className="flex items-center gap-1.5">
                    {item.isCustom && (
                      <span
                        data-testid={`custom-badge-${item.id}`}
                        className="shrink-0 rounded bg-amber-600 px-1.5 py-0.5 text-[9px] font-black uppercase text-white"
                      >
                        CUSTOM
                      </span>
                    )}
                    <div className="truncate text-xs font-bold text-stone-900">
                      {item.customName || item.product.name}
                    </div>
                  </div>

                  {/* Customization Badges & Notes */}
                  {(item.customization || item.notes) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {item.customization?.temperature && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            item.customization.temperature === 'ICE'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.customization.temperature === 'ICE' ? '🧊 Ice' : '🔥 Hot'}
                        </span>
                      )}
                      {item.customization?.sugar_level && (
                        <span className="rounded bg-stone-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-stone-700">
                          {item.customization.sugar_level === 'NO'
                            ? '0% Gula'
                            : item.customization.sugar_level === 'LOW'
                            ? '50% Gula'
                            : 'Normal Gula'}
                        </span>
                      )}
                      {item.customization?.temperature === 'ICE' && item.customization?.ice_level && (
                        <span className="rounded bg-blue-50 border border-blue-200/60 px-1.5 py-0.5 text-[9px] font-semibold text-blue-700">
                          {item.customization.ice_level === 'NO'
                            ? 'No Ice'
                            : item.customization.ice_level === 'LOW'
                            ? 'Low Ice'
                            : 'Normal Ice'}
                        </span>
                      )}
                      {item.notes && (
                        <span className="rounded bg-amber-50 border border-amber-200/60 px-1.5 py-0.5 text-[9px] font-semibold text-amber-900">
                          📝 {item.notes}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-0.5 flex items-center gap-2 text-[11px] font-medium">
                    {hasUnitDiscount ? (
                      <span className="flex items-center gap-1 tabular-nums">
                        <span className="text-stone-400 line-through">
                          {formatRupiah(baseUnit)}
                        </span>
                        <span className="font-bold text-rose-700">
                          {formatRupiah(effectiveUnit)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-stone-600 tabular-nums">{formatRupiah(effectiveUnit)}</span>
                    )}

                    {!item.isCustom && onEditItem && (
                      <button
                        type="button"
                        data-testid={`cart-edit-note-${item.product.id}`}
                        onClick={() => onEditItem(item)}
                        className="text-[10px] font-bold text-amber-700 hover:text-amber-800 hover:underline"
                      >
                        {item.customization || item.notes ? '✏️ Edit Detail' : '+ Catatan'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Qty Controls: - [qty] + */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`cart-decrease-${item.product.id}`}
                    onClick={() => updateQty(item.id, -1)}
                    className="flex h-6 w-6 items-center justify-center rounded-lg border border-stone-300 bg-white text-xs font-bold text-stone-700 hover:bg-stone-100 active:scale-95"
                  >
                    -
                  </button>

                  <span
                    data-testid={`cart-qty-${item.product.id}`}
                    className="w-6 text-center text-xs font-bold text-stone-900"
                  >
                    {item.qty}
                  </span>

                  <button
                    type="button"
                    data-testid={`cart-increase-${item.product.id}`}
                    disabled={isAtMax}
                    onClick={() => updateQty(item.id, 1)}
                    className="flex h-6 w-6 items-center justify-center rounded-lg border border-stone-300 bg-white text-xs font-bold text-stone-700 hover:bg-stone-100 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    +
                  </button>

                  <div className="w-16 text-right text-xs font-bold tabular-nums text-stone-900">
                    {formatRupiah(item.subtotal)}
                  </div>

                  <button
                    type="button"
                    data-testid={`cart-remove-${item.product.id}`}
                    onClick={() => removeItem(item.id)}
                    className="ml-1 text-stone-600 hover:text-red-600"
                    title="Hapus item"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 3. CRM Customer Quick Form & Membership Toggle */}
      <div className="border-t border-stone-100 pt-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600">
            Data Pelanggan <span className="text-red-600">*Wajib Nama</span>
          </div>
          {items.length > 0 && customerName.trim().length === 0 && (
            <span className="text-[10px] font-semibold text-amber-700">
              Isi nama untuk checkout
            </span>
          )}
        </div>

        {/* Membership Segmented Toggle: Konco vs Kompeni */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1">
          {MEMBERSHIP_OPTIONS.map((opt) => {
            const active = customerMembership === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`membership-${opt.value}`}
                aria-pressed={active}
                onClick={() => setCustomerMembership(opt.value)}
                className={`rounded-lg px-2 py-1 text-left transition-all ${
                  active
                    ? opt.value === 'KOMPENI'
                      ? 'bg-indigo-700 text-white shadow-xs'
                      : 'bg-amber-600 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <div className="text-[11px] font-extrabold leading-tight">{opt.label}</div>
                <div className={`text-[9px] leading-tight ${active ? 'text-white/85' : 'text-stone-500'}`}>
                  {opt.hint}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {/* Customer Name (Mandatory) */}
          <div className="relative">
            <input
              type="text"
              required
              data-testid="customer-name-input"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama Pelanggan *"
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-stone-900 placeholder-stone-500 focus:outline-none ${
                items.length > 0 && customerName.trim().length === 0
                  ? 'border-amber-400 bg-amber-50/40 focus:border-stone-900'
                  : 'border-stone-200 focus:border-stone-900'
              }`}
            />
          </div>

          {/* WhatsApp input with auto-complete (Optional) */}
          <div className="relative">
            <input
              type="text"
              data-testid="customer-phone-input"
              aria-expanded={showSuggestions && customerSuggestions.length > 0}
              value={rawPhone}
              onChange={(e) => handlePhoneChange(e.target.value)}
              placeholder="No. WA (Opsional)"
              className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-900 placeholder-stone-500 focus:border-stone-900 focus:outline-none"
            />

            {/* Suggestions dropdown */}
            {showSuggestions && customerSuggestions.length > 0 && (
              <div
                data-testid="customer-autocomplete-dropdown"
                className="absolute right-0 z-20 mt-1 max-h-36 w-60 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-lg text-xs"
              >
                {customerSuggestions.map((cust) => (
                  <button
                    key={cust.id}
                    data-testid={`customer-option-${cust.phone}`}
                    type="button"
                    onClick={() => handleSelectCustomer(cust)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-stone-100"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-stone-900">{cust.name}</div>
                      <div className="font-mono text-[10px] text-stone-600">{cust.phone}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                        cust.membership_type === 'KOMPENI'
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {cust.membership_type || 'KONCO'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Optional Cart Promo Selector (when >1 active CART promo exists) */}
      {items.length > 0 && activeCartPromos.length > 1 && (
        <div className="border-t border-stone-100 pt-2.5 mt-2">
          <label
            htmlFor={promoSelectId}
            className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-stone-600"
          >
            Pilih Promo Keranjang
          </label>
          <select
            id={promoSelectId}
            data-testid="cart-discount-selector"
            value={selectedCartDiscountId ?? ''}
            onChange={(e) => setSelectedCartDiscountId(e.target.value || null)}
            className="w-full rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 focus:border-stone-900 focus:outline-none"
          >
            <option value="">Otomatis (Diskon Terbesar)</option>
            {activeCartPromos.map((promo) => (
              <option key={promo.id} value={promo.id}>
                {promo.name} (
                {promo.discount_type === 'PERCENTAGE'
                  ? `${promo.discount_value}%`
                  : formatRupiah(promo.discount_value)}
                )
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 5. Payment Method Selector */}
      <div className="border-t border-stone-100 pt-3 mt-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600 mb-1.5">
          Metode Pembayaran
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(['CASH', 'QRIS', 'TRANSFER'] as PaymentMethod[]).map((method) => {
            const isSelected = paymentMethod === method;
            return (
              <button
                key={method}
                type="button"
                aria-pressed={isSelected}
                data-testid={`payment-method-${method}`}
                onClick={() => {
                  setPaymentMethod(method);
                  resetError();
                }}
                className={`rounded-lg py-1.5 text-xs font-bold transition-all ${
                  isSelected
                    ? 'bg-stone-900 text-white shadow-sm ring-1 ring-stone-900'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {method}
              </button>
            );
          })}
        </div>

        {/* CASH Details */}
        {paymentMethod === 'CASH' && (
          <div className="mt-2.5 space-y-2 rounded-xl bg-stone-50 p-2.5 border border-stone-200">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-700">Uang Diterima:</span>
              <input
                type="number"
                data-testid="cash-received-input"
                value={cashReceived || ''}
                onChange={(e) => setCashReceived(Number(e.target.value))}
                placeholder="0"
                className="w-32 rounded-lg border border-stone-300 bg-white px-2 py-1 text-right text-xs font-bold text-stone-900 focus:border-stone-900 focus:outline-none"
              />
            </div>

            {/* Quick cash shortcut presets */}
            <div className="flex gap-1.5 pt-1">
              <button
                type="button"
                data-testid="cash-preset-exact"
                onClick={() => setCashReceived(totalAmount)}
                className="flex-1 rounded-md border border-stone-300 bg-white py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-100"
              >
                Uang Pas
              </button>
              <button
                type="button"
                data-testid="cash-preset-50k"
                onClick={() => setCashReceived(50000)}
                className="flex-1 rounded-md border border-stone-300 bg-white py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-100"
              >
                50.000
              </button>
              <button
                type="button"
                data-testid="cash-preset-100k"
                onClick={() => setCashReceived(100000)}
                className="flex-1 rounded-md border border-stone-300 bg-white py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-100"
              >
                100.000
              </button>
            </div>

            {/* Change calculation */}
            <div className="flex items-center justify-between border-t border-stone-200 pt-1.5 text-xs font-bold">
              <span>Kembalian:</span>
              <span
                data-testid="change-amount-display"
                className={isCashSufficient ? 'text-emerald-700' : 'text-red-600'}
              >
                {isCashSufficient
                  ? formatRupiah(changeAmount)
                  : `Kurang ${formatRupiah(totalAmount - cashReceived)}`}
              </span>
            </div>
          </div>
        )}

        {/* QRIS Details (4-Digit Mandatory) */}
        {paymentMethod === 'QRIS' && (
          <div className="mt-2.5 rounded-xl bg-stone-50 p-2.5 border border-stone-200 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-lg bg-white border border-stone-300 shadow-xs">
              <span className="font-mono text-[11px] font-bold text-stone-500">QRIS CODE</span>
            </div>
            <div className="mt-1.5 text-xs font-bold text-stone-900">
              Tagihan: {formatRupiah(totalAmount)}
            </div>
            <div className="mt-2 text-left">
              <label
                htmlFor={qrisInputId}
                className="mb-1 block text-[11px] font-bold text-stone-700"
              >
                4 Digit Terakhir Kode QRIS *
              </label>
              <input
                id={qrisInputId}
                type="text"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                data-testid="qris-ref-input"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value.replace(/\D/g, '').slice(0, 4))}
                onBlur={() => setQrisTouched(true)}
                placeholder="4829"
                aria-invalid={qrisShowError ? 'true' : 'false'}
                aria-describedby={qrisShowError ? `${qrisHintId} ${qrisErrorId}` : qrisHintId}
                className={`w-full rounded-lg border bg-white px-2.5 py-1.5 text-center font-mono text-sm font-extrabold tracking-[0.35em] text-stone-900 placeholder-stone-400 focus:outline-none ${
                  qrisShowError
                    ? 'border-red-500 focus:border-red-600'
                    : 'border-stone-300 focus:border-stone-900'
                }`}
              />
              <p id={qrisHintId} className="mt-1 text-[10px] text-stone-500">
                Wajib 4 digit angka terakhir referensi EDC/aplikasi QRIS sebelum bayar.
              </p>
              {qrisShowError && (
                <p id={qrisErrorId} data-testid="qris-ref-error" className="mt-1 text-[11px] font-semibold text-red-600">
                  Wajib mengisi tepat 4 digit angka kode QRIS (mis. 4829).
                </p>
              )}
            </div>
          </div>
        )}

        {/* TRANSFER Details */}
        {paymentMethod === 'TRANSFER' && (
          <div className="mt-2.5 rounded-xl bg-stone-50 p-2.5 border border-stone-200 space-y-1.5">
            <div className="rounded-lg bg-white p-2 border border-stone-200 text-xs text-stone-800">
              <div className="text-[10px] font-bold text-stone-600 uppercase">Rekening Owner</div>
              <div className="font-mono font-bold text-stone-900">BCA: 829-012-3456</div>
              <div className="text-[11px] text-stone-600">a.n. Koncoku Coffee Roastery</div>
            </div>
            <input
              type="text"
              data-testid="transfer-ref-input"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="Nama Pengirim / Catatan Mutasi (Opsional)"
              className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 placeholder-stone-600 focus:border-stone-900 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* 6. Error Alert (if any) */}
      {error && (
        <div
          data-testid="cart-error-message"
          className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-600 border border-red-200"
        >
          {error}
        </div>
      )}

      {/* 7. Stacked Discount Summary, Total Amount & Primary Action Button */}
      <div className="border-t border-stone-200 pt-3 mt-3">
        {hasAnyDiscount && (
          <div data-testid="cart-discount-summary" className="mb-2 space-y-1 rounded-lg bg-rose-50/70 px-2.5 py-2 text-[11px] border border-rose-100">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal Awal</span>
              <span className="tabular-nums">{formatRupiah(grossSubtotal)}</span>
            </div>
            {itemDiscountsTotal > 0 && (
              <div className="flex justify-between font-semibold text-rose-700">
                <span>Diskon Menu</span>
                <span className="tabular-nums">-{formatRupiah(itemDiscountsTotal)}</span>
              </div>
            )}
            {cartDiscountResolution.cartDiscount > 0 && (
              <div className="flex justify-between font-semibold text-rose-700">
                <span>
                  Diskon Keranjang
                  {cartDiscountResolution.discount?.name
                    ? ` (${cartDiscountResolution.discount.name})`
                    : ''}
                </span>
                <span className="tabular-nums">-{formatRupiah(cartDiscountResolution.cartDiscount)}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-stone-600 uppercase">Total Tagihan</span>
          <span
            data-testid="total-amount-display"
            className="text-lg font-black tabular-nums text-stone-900"
          >
            {formatRupiah(totalAmount)}
          </span>
        </div>

        <button
          type="button"
          data-testid="submit-checkout-button"
          disabled={!canCheckout || isSubmitting}
          onClick={handleCheckout}
          className="w-full rounded-xl bg-stone-900 py-3 text-xs font-bold text-white shadow-md hover:bg-stone-800 active:scale-[0.99] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <span>Memproses...</span>
            </>
          ) : (
            <span>BAYAR &amp; KIRIM STRUK WA (Enter)</span>
          )}
        </button>
      </div>
    </div>
  );
};
