import React, { useState, useEffect, useCallback } from 'react';
import { XIcon } from '../common/Icons';
import {
  resolveBestProductDiscount,
  type LocalDiscount,
  type LocalProduct,
  type BeverageTemperature,
  type SugarLevel,
  type IceLevel,
  type ItemCustomization,
} from '@koncoku/shared';
import { formatRupiah, formatStockUnit, getProductInitials } from '../../utils/format';
import { useCartStore, type CartItem } from '../../stores/cartStore';

export interface ProductCustomizeModalProps {
  product: LocalProduct;
  editingItem?: CartItem | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (
    product: LocalProduct,
    customization: ItemCustomization,
    notes: string,
    qty: number
  ) => void;
  discountsOverride?: readonly LocalDiscount[];
}

export const ProductCustomizeModal: React.FC<ProductCustomizeModalProps> = ({
  product,
  editingItem,
  isOpen,
  onClose,
  onConfirm,
  discountsOverride,
}) => {
  const isBeverage =
    product.category === 'COFFEE' ||
    product.category === 'NON_COFFEE' ||
    product.category === 'MANUAL_BREW';

  // Customization state with smart defaults
  const [temperature, setTemperature] = useState<BeverageTemperature>(() => {
    if (editingItem?.customization?.temperature) {
      return editingItem.customization.temperature;
    }
    // Default: ICE for iced drinks or general drinks, HOT for espresso
    if (product.name.toLowerCase().includes('espresso')) return 'HOT';
    return 'ICE';
  });

  const [sugarLevel, setSugarLevel] = useState<SugarLevel>(() => {
    return editingItem?.customization?.sugar_level || 'NORMAL';
  });

  const [iceLevel, setIceLevel] = useState<IceLevel>(() => {
    return editingItem?.customization?.ice_level || 'NORMAL';
  });

  const [notes, setNotes] = useState<string>(() => {
    return editingItem?.notes || editingItem?.customization?.notes || '';
  });

  const [qty, setQty] = useState<number>(() => {
    return editingItem?.qty || 1;
  });

  // Reset or synchronize state when modal opens or editingItem changes
  useEffect(() => {
    if (isOpen) {
      if (editingItem) {
        setTemperature(editingItem.customization?.temperature || 'ICE');
        setSugarLevel(editingItem.customization?.sugar_level || 'NORMAL');
        setIceLevel(editingItem.customization?.ice_level || 'NORMAL');
        setNotes(editingItem.notes || editingItem.customization?.notes || '');
        setQty(editingItem.qty || 1);
      } else {
        const defaultTemp = product.name.toLowerCase().includes('espresso') ? 'HOT' : 'ICE';
        setTemperature(defaultTemp);
        setSugarLevel('NORMAL');
        setIceLevel('NORMAL');
        setNotes('');
        setQty(1);
      }
    }
  }, [isOpen, editingItem, product]);

  const handleSubmit = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();

      const customization: ItemCustomization = isBeverage
        ? {
            temperature,
            sugar_level: sugarLevel,
            ice_level: temperature === 'ICE' ? iceLevel : undefined,
            notes: notes.trim() || undefined,
          }
        : {
            notes: notes.trim() || undefined,
          };

      onConfirm(product, customization, notes.trim(), qty);
      onClose();
    },
    [isBeverage, temperature, sugarLevel, iceLevel, notes, product, qty, onConfirm, onClose]
  );

  // Handle Keyboard shortcuts (Esc to close, Enter to submit without triggering page checkout or focused buttons)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || document.activeElement?.tagName !== 'TEXTAREA')) {
        // Prevent accidental submit if typing newline in textarea or pressing Enter on a focused button
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || document.activeElement === document.body) {
          e.preventDefault();
          e.stopPropagation();
          handleSubmit();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handleSubmit]);

  const storeDiscounts = useCartStore((s) => s.activeDiscounts);

  if (!isOpen) return null;

  const activeDiscounts = discountsOverride ?? storeDiscounts;
  const discountResolution = resolveBestProductDiscount(
    product.id,
    product.sell_price,
    activeDiscounts,
    Date.now()
  );
  const hasDiscount =
    discountResolution.discount !== null && discountResolution.unitDiscount > 0;
  const effectiveUnitPrice = discountResolution.effectiveSellPrice;
  const grossSubtotal = Math.round(qty * product.sell_price);
  const subtotal = Math.round(qty * effectiveUnitPrice);
  const initials = getProductInitials(product.name);

  return (
    <div
      data-testid="product-customize-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs select-none"
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 p-4 bg-stone-50/70 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="relative h-12 w-12 overflow-hidden rounded-xl border border-stone-200 bg-white flex items-center justify-center shadow-xs">
              {product.image_url ? (
                <img
                  src={product.image_url}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-base font-semibold text-amber-800">{initials}</span>
              )}
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                {product.category.replace(/_/g, ' ')}
              </div>
              <h2 className="text-base font-semibold text-stone-900 leading-snug">
                {product.name}
              </h2>
              {hasDiscount ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-stone-400 line-through tabular-nums">
                    {formatRupiah(product.sell_price)}
                  </span>
                  <span className="font-semibold text-rose-700 tabular-nums">
                    {formatRupiah(effectiveUnitPrice)}
                  </span>
                </div>
              ) : (
                <div className="text-xs font-bold text-stone-700 tabular-nums">
                  {formatRupiah(product.sell_price)}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid="customize-modal-close"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200 hover:text-stone-700 transition-colors"
            title="Tutup"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* BEVERAGE CUSTOMIZATIONS */}
          {isBeverage && (
            <div className="space-y-4">
              {/* 1. Suhu: HOT / ICE */}
              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1.5">
                  1. Suhu Penyajian
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="btn-temp-hot"
                    onClick={() => setTemperature('HOT')}
                    className={`flex items-center justify-center rounded-2xl py-3 px-4 font-bold text-sm transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      temperature === 'HOT'
                        ? 'bg-amber-50 border-amber-500 text-amber-900 shadow-xs ring-2 ring-amber-500/20'
                        : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <span>HOT</span>
                  </button>

                  <button
                    type="button"
                    data-testid="btn-temp-ice"
                    onClick={() => setTemperature('ICE')}
                    className={`flex items-center justify-center rounded-2xl py-3 px-4 font-bold text-sm transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      temperature === 'ICE'
                        ? 'bg-[#F8F4EE] border-[#5C3D28] text-[#352216] shadow-xs ring-2 ring-[#5C3D28]/20'
                        : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <span>ICE</span>
                  </button>
                </div>
              </div>

              {/* 2. Sugar Level */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider">
                    2. Tingkat Gula
                  </label>
                  <span className="text-[10px] font-bold text-stone-500 uppercase">
                    {sugarLevel === 'NO' ? 'No' : sugarLevel === 'LOW' ? 'Less' : 'Normal'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="btn-sugar-no"
                    onClick={() => setSugarLevel('NO')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      sugarLevel === 'NO'
                        ? 'bg-stone-900 border-stone-900 text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    data-testid="btn-sugar-low"
                    onClick={() => setSugarLevel('LOW')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      sugarLevel === 'LOW'
                        ? 'bg-stone-900 border-stone-900 text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    Less
                  </button>
                  <button
                    type="button"
                    data-testid="btn-sugar-normal"
                    onClick={() => setSugarLevel('NORMAL')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      sugarLevel === 'NORMAL'
                        ? 'bg-stone-900 border-stone-900 text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    Normal
                  </button>
                </div>
              </div>

              {/* 3. Ice Level (Only if ICE) */}
              <div className={temperature === 'HOT' ? 'opacity-40 pointer-events-none' : ''}>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider">
                    3. Tingkat Es
                  </label>
                  {temperature === 'HOT' ? (
                    <span className="text-[10px] text-stone-400 font-medium">
                      Khusus minuman dingin
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-[#5C3D28] uppercase">
                      {iceLevel === 'NO' ? 'No' : iceLevel === 'LOW' ? 'Less' : 'Normal'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={temperature === 'HOT'}
                    data-testid="btn-ice-no"
                    onClick={() => setIceLevel('NO')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      iceLevel === 'NO' && temperature === 'ICE'
                        ? 'bg-[#5C3D28] border-[#5C3D28] text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={temperature === 'HOT'}
                    data-testid="btn-ice-low"
                    onClick={() => setIceLevel('LOW')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      iceLevel === 'LOW' && temperature === 'ICE'
                        ? 'bg-[#5C3D28] border-[#5C3D28] text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    Less
                  </button>
                  <button
                    type="button"
                    disabled={temperature === 'HOT'}
                    data-testid="btn-ice-normal"
                    onClick={() => setIceLevel('NORMAL')}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop border ${
                      iceLevel === 'NORMAL' && temperature === 'ICE'
                        ? 'bg-[#5C3D28] border-[#5C3D28] text-white shadow-xs'
                        : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    Normal
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4. Catatan Tambahan */}
          <div>
            <div className="mb-1.5">
              <label htmlFor="modal-notes-input" className="block text-xs font-bold text-stone-700 uppercase tracking-wider">
                Catatan Tambahan
              </label>
            </div>

            <input
              id="modal-notes-input"
              type="text"
              data-testid="modal-notes-input"
              placeholder="Tulis catatan tambahan..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-2xl border border-stone-300 p-3 text-xs font-medium text-stone-900 placeholder-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
          </div>

          {/* 5. Quantity Selector */}
          <div className="flex items-center justify-between rounded-2xl bg-stone-50 p-3 border border-stone-100">
            <div>
              <span className="text-xs font-bold text-stone-800">Jumlah Pesanan</span>
              <div className="text-[10px] text-stone-500">
                {product.inventory_type === 'TRACKED_STOCK'
                  ? `Stok tersedia: ${product.stock_qty} ${formatStockUnit(product.unit)}`
                  : 'Pesanan dibuat langsung'}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="modal-qty-decrease"
                onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 active:scale-95"
              >
                -
              </button>
              <span
                data-testid="modal-qty-value"
                className="w-8 text-center text-sm font-semibold text-stone-900 font-mono"
              >
                {qty}
              </span>
              <button
                type="button"
                data-testid="modal-qty-increase"
                disabled={product.inventory_type === 'TRACKED_STOCK' && qty >= product.stock_qty}
                onClick={() => setQty((prev) => prev + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="border-t border-stone-100 p-4 bg-stone-50/70 flex items-center justify-between gap-3 flex-shrink-0">
          <div>
            <span className="text-[10px] font-bold uppercase text-stone-500 block">Total Item</span>
            {hasDiscount && (
              <span className="mr-1.5 text-xs font-medium text-stone-400 line-through tabular-nums">
                {formatRupiah(grossSubtotal)}
              </span>
            )}
            <span className={`text-lg font-semibold tabular-nums ${hasDiscount ? 'text-rose-700' : 'text-stone-900'}`}>
              {formatRupiah(subtotal)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-100 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
            >
              Batal
            </button>
            <button
              type="button"
              data-testid="modal-submit-button"
              onClick={() => handleSubmit()}
              className="rounded-xl bg-stone-900 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-stone-800 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop active:scale-95 flex items-center gap-2"
            >
              <span>{editingItem ? 'Simpan Perubahan' : 'Tambah ke Keranjang'}</span>
              <span className="font-mono text-[10px] opacity-70 border border-white/20 rounded px-1">↵</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
