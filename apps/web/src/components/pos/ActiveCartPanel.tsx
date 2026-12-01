import React, { useEffect, useId, useState } from 'react';
import {
  addDaysToIsoDate,
  getTodayWibDateString,
  isDiscountActiveAt,
  type LocalCustomer,
  type MembershipType,
  type OrderType,
  type PaymentMethod,
} from '@koncoku/shared';
import { useCartStore, type CartItem, type CartState } from '../../stores/cartStore';
import { posRepository } from '../../services/posRepository';
import { formatRupiah } from '../../utils/format';
import { navigateTo } from '../../utils/navigation';

export interface ActiveCartPanelProps {
  onEditItem?: (item: CartItem) => void;
  onOpenCustomMenu?: () => void;
  ssrSnapshot?: Partial<
    Pick<
      CartState,
      | 'items'
      | 'orderType'
      | 'customerMembership'
      | 'paymentMethod'
      | 'paymentReference'
      | 'isTempo'
      | 'downPaymentAmount'
      | 'dueDate'
      | 'activeDiscounts'
    >
  >;
}

const ORDER_TYPE_OPTIONS: ReadonlyArray<{ value: OrderType; label: string }> = [
  { value: 'DINE_IN', label: 'Dine In' },
  { value: 'TAKEAWAY', label: 'Takeaway' },
];

const MEMBERSHIP_OPTIONS: ReadonlyArray<{
  value: MembershipType;
  label: string;
  hint: string;
}> = [
  { value: 'KONCO', label: 'Konco', hint: 'Perseorangan' },
  { value: 'KOMPENI', label: 'Kompeni', hint: 'Owner Toko Kopi' },
];

export const ActiveCartPanel: React.FC<ActiveCartPanelProps> = ({
  onEditItem,
  onOpenCustomMenu,
  ssrSnapshot,
}) => {
  const qrisInputId = useId();
  const qrisHintId = useId();
  const qrisErrorId = useId();
  const dueDateInputId = useId();
  const downPaymentInputId = useId();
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
  const storeIsTempo = useCartStore((s) => s.isTempo);
  const isTempo = ssrSnapshot?.isTempo ?? storeIsTempo;
  const storeDownPaymentAmount = useCartStore((s) => s.downPaymentAmount);
  const downPaymentAmount = ssrSnapshot?.downPaymentAmount ?? storeDownPaymentAmount;
  const storeDueDate = useCartStore((s) => s.dueDate);
  const dueDate = ssrSnapshot?.dueDate ?? storeDueDate;
  const setPaymentMethod = useCartStore((s) => s.setPaymentMethod);
  const setCashReceived = useCartStore((s) => s.setCashReceived);
  const setPaymentReference = useCartStore((s) => s.setPaymentReference);
  const setIsTempo = useCartStore((s) => s.setIsTempo);
  const setDownPaymentAmount = useCartStore((s) => s.setDownPaymentAmount);
  const setDueDate = useCartStore((s) => s.setDueDate);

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

  const isKompeni = customerMembership === 'KOMPENI';
  const isKonco = customerMembership === 'KONCO';
  const showCashDetails = !isTempo && paymentMethod === 'CASH';
  const showQrisDetails = paymentMethod === 'QRIS' && (!isTempo || downPaymentAmount > 0);
  const showTransferDetails = !isTempo && paymentMethod === 'TRANSFER';
  const isDownPaymentInvalid =
    isTempo && downPaymentAmount > 0 && (totalAmount === 0 || downPaymentAmount >= totalAmount);

  // Local state for raw phone input to allow natural typing before normalization
  const [rawPhone, setRawPhone] = useState(customerPhone);
  const [customerSuggestions, setCustomerSuggestions] = useState<LocalCustomer[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [qrisTouched, setQrisTouched] = useState(false);

  // Synchronize only when cart customerPhone is cleared externally (e.g. clearCart)
  useEffect(() => {
    if (!customerPhone) {
      setRawPhone('');
    }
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
      navigateTo('/history');
    } catch {
      // Error handled in store and displayed in UI
    }
  };

  const activeCartPromos = activeDiscounts.filter(
    (d) => d.scope === 'CART' && isDiscountActiveAt(d, Date.now())
  );
  const hasAnyDiscount = itemDiscountsTotal > 0 || cartDiscountResolution.cartDiscount > 0;
  const qrisShowError = showQrisDetails && qrisTouched && !isQrisReferenceValid;

  return (
    <div
      data-testid="active-cart-panel"
      className="flex h-full w-full flex-col rounded-2xl border border-stone-200 bg-white p-4 shadow-sm overflow-hidden"
    >
      {/* 1. Panel Header: Cart Title, Item Count, Custom Menu & Clear Buttons */}
      <div className="shrink-0 border-b border-stone-100 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-stone-900 uppercase">
              Keranjang
            </h2>
            <span className="rounded-full bg-stone-900 px-2 py-0.5 text-[11px] font-bold text-white">
              {totalItemsCount}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="open-custom-menu-button"
              onClick={() => onOpenCustomMenu?.()}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
              title="Tambah menu custom sementara untuk 1 keranjang aktif"
            >
              <span>+ Menu Custom</span>
            </button>

            {items.length > 0 && (
              <button
                type="button"
                data-testid="clear-cart-button"
                onClick={() => setConfirmationOpen(true)}
                className="text-xs font-semibold text-red-600 hover:text-red-700 hover:underline"
              >
                Kosongkan
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Scrollable Cart Items List (flex-1 absorbs leftover height cleanly so controls stay compact) */}
      <div className="flex-1 min-h-0 overflow-y-auto py-2.5 scrollbar-none space-y-2">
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
                        className="shrink-0 rounded bg-amber-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white"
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
                              ? 'bg-coffee-100 text-coffee-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.customization.temperature === 'ICE' ? 'Ice' : 'Hot'}
                        </span>
                      )}
                      {item.customization?.sugar_level && (
                        <span className="rounded bg-stone-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-stone-700">
                          {item.customization.sugar_level === 'NO'
                            ? 'No Sugar'
                            : item.customization.sugar_level === 'LOW'
                            ? 'Less Sugar'
                            : 'Normal Sugar'}
                        </span>
                      )}
                      {item.customization?.temperature === 'ICE' && item.customization?.ice_level && (
                        <span className="rounded bg-coffee-50 border border-coffee-200 px-1.5 py-0.5 text-[9px] font-semibold text-coffee-800">
                          {item.customization.ice_level === 'NO'
                            ? 'No Ice'
                            : item.customization.ice_level === 'LOW'
                            ? 'Less Ice'
                            : 'Normal Ice'}
                        </span>
                      )}
                      {item.notes && (
                        <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9px] font-semibold text-amber-900">
                          {item.notes}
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
                        <span className="font-bold text-amber-700">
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
                        {item.customization || item.notes ? 'Edit Detail' : '+ Catatan'}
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

      {/* Compact Checkout Controls Wrapper (Zero awkward gaps) */}
      <div className="shrink-0 border-t border-stone-100 pt-2.5 space-y-2.5">
        {/* 3. Order Type, Membership Toggle & CRM Customer Quick Form */}
        <div className="space-y-1.5">
          {/* Order Type Segmented Toggle: DINE_IN (default) vs TAKEAWAY (no icons) */}
          {/* Order Type Segmented Toggle: DINE_IN (default) vs TAKEAWAY (disabled for KOMPENI) */}
          <div
            data-testid="order-type-group"
            className={`grid grid-cols-2 gap-1.5 rounded-xl bg-stone-100 p-1 ${
              isKompeni ? 'opacity-50' : ''
            }`}
          >
            {ORDER_TYPE_OPTIONS.map((opt) => {
              const active = orderType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`order-type-${opt.value}`}
                  aria-pressed={active}
                  disabled={isKompeni}
                  onClick={() => setOrderType(opt.value)}
                  className={`flex items-center justify-center rounded-lg py-1.5 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop ${
                    isKompeni
                      ? 'cursor-not-allowed text-stone-400'
                      : active
                        ? 'bg-[#0d4715] text-white shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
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
                  className={`rounded-lg px-2 py-1 text-left transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop ${
                    active
                      ? opt.value === 'KOMPENI'
                        ? 'bg-[#5C3D28] text-white shadow-xs'
                        : 'bg-[#ed7a32] text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{opt.label}</div>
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
                    ? 'border-amber-500 bg-amber-50/50 focus:border-stone-900'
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
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                          cust.membership_type === 'KOMPENI'
                            ? 'bg-coffee-100 text-coffee-800'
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
          <div className="border-t border-stone-100 pt-2">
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

        {/* 5. Separated Tempo Option (KOMPENI only) & Active Payment Methods */}
        <div className="border-t border-stone-100 pt-2 space-y-2">
          {/* Separated Tempo Toggle */}
          <div>
            <button
              type="button"
              data-testid="tempo-toggle-button"
              aria-pressed={isTempo}
              disabled={isKonco}
              onClick={() => {
                setIsTempo(!isTempo);
                resetError();
              }}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop ${
                isKonco
                  ? 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400 opacity-60'
                  : isTempo
                    ? 'border-[#5C3D28] bg-[#5C3D28] text-white shadow-xs'
                    : 'border-[#DFCFC0] bg-[#F6F1E7] text-[#2B1B12] hover:bg-[#EDE4D3]'
              }`}
            >
              <span>Penjualan Tempo (Piutang)</span>
              <span className="text-[10px] font-semibold">
                {isKonco
                  ? 'Khusus Kompeni'
                  : isTempo
                    ? 'Aktif'
                    : 'Nonaktif'}
              </span>
            </button>

            {/* TEMPO Details: Mandatory Due Date + Optional Down Payment (DP) */}
            {isTempo && !isKonco && (
              <div
                data-testid="tempo-details-box"
                className="mt-2 rounded-xl bg-[#F6F1E7] p-2.5 border border-[#DFCFC0] space-y-2 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={dueDateInputId}
                    className="text-[11px] font-bold text-[#2B1B12]"
                  >
                    Tanggal Jatuh Tempo *
                  </label>
                  <div className="flex items-center gap-1">
                    {[
                      { label: '+7 Hr', days: 7 },
                      { label: '+14 Hr', days: 14 },
                      { label: '+30 Hr', days: 30 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        data-testid={`due-date-preset-${preset.days}`}
                        onClick={() =>
                          setDueDate(addDaysToIsoDate(getTodayWibDateString(), preset.days))
                        }
                        className="rounded-md border border-[#DFCFC0] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#5C3D28] hover:bg-stone-50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id={dueDateInputId}
                  type="date"
                  required
                  data-testid="tempo-due-date-input"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    resetError();
                  }}
                  className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-sans text-xs font-semibold text-stone-900 focus:border-[#0d4715] focus:outline-none"
                />
                {!dueDate && (
                  <p data-testid="tempo-due-date-hint" className="text-[10px] font-semibold text-[#b34f14]">
                    Wajib menentukan tanggal jatuh tempo untuk nota penjualan tempo.
                  </p>
                )}

                {/* Optional Down Payment (DP / Pembayaran Sebagian Awal) */}
                <div className="border-t border-[#DFCFC0] pt-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={downPaymentInputId}
                      className="text-[11px] font-bold text-[#2B1B12]"
                    >
                      Uang Muka / DP (Opsional)
                    </label>
                    <span className="text-[10px] font-bold text-[#5C3D28] tabular-nums">
                      Sisa: {formatRupiah(Math.max(0, totalAmount - downPaymentAmount))}
                    </span>
                  </div>
                  <input
                    id={downPaymentInputId}
                    type="number"
                    min={0}
                    step={1}
                    data-testid="tempo-down-payment-input"
                    value={downPaymentAmount || ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setDownPaymentAmount(Number.isFinite(val) && val >= 0 ? Math.round(val) : 0);
                      resetError();
                    }}
                    placeholder="0 (tanpa uang muka)"
                    className="no-spinner w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-right text-xs font-bold tabular-nums text-stone-900 focus:border-[#0d4715] focus:outline-none"
                  />
                  {isDownPaymentInvalid && (
                    <p data-testid="tempo-dp-error" className="text-[10px] font-semibold text-red-600">
                      {totalAmount === 0
                        ? 'Total tagihan Rp 0 tidak dapat disertai uang muka / DP.'
                        : 'Uang muka harus lebih kecil dari total tagihan; nonaktifkan Tempo jika bayar lunas.'}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="text-[11px] font-bold uppercase tracking-wider text-stone-600">
            {isTempo ? 'Metode Pembayaran Uang Muka' : 'Metode Pembayaran'}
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
                  className={`rounded-lg py-1.5 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop ${
                    isSelected
                      ? 'bg-[#0d4715] text-white shadow-sm ring-1 ring-[#0d4715]'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  {method}
                </button>
              );
            })}
          </div>

          {isTempo && downPaymentAmount === 0 && (
            <div
              data-testid="tempo-zero-dp-info"
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-stone-600"
            >
              Uang muka Rp 0 — seluruh tagihan ({formatRupiah(totalAmount)}) akan dicatat sebagai piutang.
            </div>
          )}

          {/* CASH Details: number input without spinners + compact inline Uang Pas button */}
          {showCashDetails && (
            <div className="mt-2 space-y-1.5 rounded-xl bg-stone-50 p-2.5 border border-stone-200">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-700 shrink-0">
                  Uang Diterima:
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    data-testid="cash-received-input"
                    value={cashReceived || ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setCashReceived(Number.isFinite(val) && val >= 0 ? Math.round(val) : 0);
                      resetError();
                    }}
                    placeholder="0"
                    className="no-spinner w-28 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-right text-xs font-bold tabular-nums text-stone-900 focus:border-stone-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="cash-preset-exact"
                    onClick={() => setCashReceived(totalAmount)}
                    className="shrink-0 rounded-lg border border-coffee-300 bg-white px-2.5 py-1 text-[11px] font-bold text-coffee-800 hover:bg-coffee-50 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
                  >
                    Uang Pas
                  </button>
                </div>
              </div>

              {/* Change calculation */}
              <div className="flex items-center justify-between border-t border-stone-200 pt-1.5 text-xs font-bold">
                <span>Kembalian:</span>
                <span
                  data-testid="change-amount-display"
                  className={isCashSufficient ? 'text-emerald-600' : 'text-red-600'}
                >
                  {isCashSufficient
                    ? formatRupiah(changeAmount)
                    : `Kurang ${formatRupiah(totalAmount - cashReceived)}`}
                </span>
              </div>
            </div>
          )}

          {/* QRIS Details (4-Digit Mandatory Input Only, no QRIS CODE box) */}
          {showQrisDetails && (
            <div className="mt-2 rounded-xl bg-stone-50 p-2.5 border border-stone-200 text-left">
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
                className={`w-full rounded-lg border bg-white px-2.5 py-1.5 text-center font-mono text-sm font-semibold tracking-[0.35em] text-stone-900 placeholder-stone-400 focus:outline-none ${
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
          )}

          {/* TRANSFER Details */}
          {showTransferDetails && (
            <div className="mt-2 rounded-xl bg-stone-50 p-2.5 border border-stone-200 space-y-1.5">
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
            className="rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-600 border border-red-200"
          >
            {error}
          </div>
        )}

        {/* 7. Stacked Discount Summary, Total Amount & Primary Action Button */}
        <div className="border-t border-stone-200 pt-2.5">
          {hasAnyDiscount && (
            <div data-testid="cart-discount-summary" className="mb-2 space-y-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] border border-amber-200">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal Awal</span>
                <span className="tabular-nums">{formatRupiah(grossSubtotal)}</span>
              </div>
              {itemDiscountsTotal > 0 && (
                <div className="flex justify-between font-semibold text-amber-800">
                  <span>Diskon Menu</span>
                  <span className="tabular-nums">-{formatRupiah(itemDiscountsTotal)}</span>
                </div>
              )}
              {cartDiscountResolution.cartDiscount > 0 && (
                <div className="flex justify-between font-semibold text-amber-800">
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

          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-stone-600 uppercase">Total Tagihan</span>
            <span
              data-testid="total-amount-display"
              className="text-lg font-semibold tabular-nums text-stone-900"
            >
              {formatRupiah(totalAmount)}
            </span>
          </div>

          <button
            type="button"
            data-testid="submit-checkout-button"
            disabled={!canCheckout || isSubmitting}
            onClick={handleCheckout}
            className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-700 active:scale-[0.99] transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
          {isSubmitting ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              <span>Memproses...</span>
            </>
          ) : isTempo ? (
            <span>BUAT NOTA TEMPO &amp; STRUK WA (Enter)</span>
          ) : (
            <span>BAYAR &amp; KIRIM STRUK WA (Enter)</span>
          )}
        </button>
        </div>
      </div>
    </div>
  );
};
