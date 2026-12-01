import React, { useState, useEffect, useMemo } from 'react';
import type { LocalProduct } from '@koncoku/shared';
import { posRepository } from '../../services/posRepository';
import { CATEGORY_LABELS, formatStockUnit, isProductOutOfStock } from '../../utils/format';

export interface ShiftStockModalProps {
  isOpen: boolean;
  products: LocalProduct[];
  initialFilterEmpty?: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

export const ShiftStockModal: React.FC<ShiftStockModalProps> = ({
  isOpen,
  products,
  initialFilterEmpty = false,
  onClose,
  onUpdated,
}) => {
  const [search, setSearch] = useState('');
  const [showEmptyOnly, setShowEmptyOnly] = useState(initialFilterEmpty);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setShowEmptyOnly(initialFilterEmpty);
      setError(null);
      setToast(null);
      const drafts: Record<string, string> = {};
      for (const p of products) {
        drafts[p.id] = String(p.stock_qty);
      }
      setStockDrafts(drafts);
    }
  }, [isOpen, initialFilterEmpty, products]);

  const emptyCount = useMemo(
    () => products.filter(isProductOutOfStock).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (showEmptyOnly && !isProductOutOfStock(p)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, search, showEmptyOnly]);

  if (!isOpen) return null;

  const handleToggleAvailability = async (product: LocalProduct) => {
    setSavingId(product.id);
    setError(null);
    setToast(null);

    try {
      const currentlyOut = isProductOutOfStock(product);
      const nextAvailable: 0 | 1 = currentlyOut ? 1 : 0;

      if (product.inventory_type === 'TRACKED_STOCK') {
        const draftVal = Number(stockDrafts[product.id] ?? product.stock_qty);
        const stockPayload =
          nextAvailable === 1 && product.stock_qty <= 0 && !Number.isNaN(draftVal) && draftVal > 0
            ? { is_available: 1 as const, stock_qty: draftVal }
            : { is_available: nextAvailable };

        await posRepository.updateShiftProductAvailability(product.id, stockPayload);
      } else {
        await posRepository.updateShiftProductAvailability(product.id, {
          is_available: nextAvailable,
        });
      }

      setToast(
        `${product.name} kini ditandai ${nextAvailable === 1 ? 'Tersedia (Ready)' : 'Kosong (Habis)'}.`
      );
      await onUpdated();
    } catch (err) {
      setError((err as Error)?.message || 'Gagal memperbarui status menu');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveTrackedStock = async (product: LocalProduct) => {
    const raw = stockDrafts[product.id] ?? String(product.stock_qty);
    const parsedQty = Number(raw);

    if (Number.isNaN(parsedQty) || parsedQty < 0) {
      setError(`Jumlah stok untuk ${product.name} harus berupa angka >= 0`);
      return;
    }

    setSavingId(product.id);
    setError(null);
    setToast(null);

    try {
      const nextAvailable: 0 | 1 = parsedQty > 0 ? 1 : 0;
      await posRepository.updateShiftProductAvailability(product.id, {
        is_available: nextAvailable,
        stock_qty: parsedQty,
      });
      setToast(
        `Stok shift ${product.name} disimpan: ${parsedQty} ${formatStockUnit(product.unit)} (${nextAvailable === 1 ? 'Tersedia' : 'Kosong'}).`
      );
      await onUpdated();
    } catch (err) {
      setError((err as Error)?.message || 'Gagal menyimpan stok shift');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      data-testid="shift-stock-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-[#0a3810] bg-[#0d4715] px-6 py-4 text-white">
          <div>
            <h2 className="text-base font-semibold text-white">
              Atur Ketersediaan &amp; Stok Shift
            </h2>
            <p className="mt-0.5 text-xs text-white/85">
              Tandai menu kosong/tersedia saat opening shift atau ketika stok/bahan berubah.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-shift-stock-modal"
            onClick={onClose}
            className="rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
          >
            Tutup
          </button>
        </div>

        {/* Search & Filter Controls */}
        <div className="border-b border-stone-100 bg-stone-50/70 px-6 py-3 space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              data-testid="shift-stock-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama menu atau SKU..."
              className="flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 placeholder-stone-500 focus:border-stone-900 focus:outline-none"
            />
            <div className="flex gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowEmptyOnly(false)}
                className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                  !showEmptyOnly
                    ? 'bg-[#0d4715] text-white'
                    : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                Semua ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setShowEmptyOnly(true)}
                className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                  showEmptyOnly
                    ? 'bg-red-600 text-white'
                    : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                }`}
              >
                Kosong ({emptyCount})
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}
          {toast && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {toast}
            </div>
          )}
        </div>

        {/* Product List */}
        <div className="flex-1 overflow-y-auto px-6 py-3 divide-y divide-stone-100">
          {filteredProducts.length === 0 ? (
            <div className="py-12 text-center text-xs text-stone-500">
              {showEmptyOnly
                ? 'Semua menu saat ini tersedia.'
                : 'Tidak ada menu yang cocok dengan pencarian.'}
            </div>
          ) : (
            filteredProducts.map((product) => {
              const isOut = isProductOutOfStock(product);
              const isTracked = product.inventory_type === 'TRACKED_STOCK';
              const isSaving = savingId === product.id;

              return (
                <div
                  key={product.id}
                  data-testid={`shift-stock-row-${product.id}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-stone-900 truncate">
                        {product.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          isOut
                            ? 'bg-red-100 text-red-700 border-red-200'
                            : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {isOut
                          ? 'Kosong / Habis'
                          : isTracked
                            ? `Stok: ${product.stock_qty} ${formatStockUnit(product.unit)}`
                            : 'Ready'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-500 font-mono">
                      {CATEGORY_LABELS[product.category] || product.category} • {product.sku}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isTracked && (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          step={product.category === 'RAW_MATERIAL' ? 'any' : '1'}
                          data-testid={`shift-stock-qty-${product.id}`}
                          value={stockDrafts[product.id] ?? String(product.stock_qty)}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({
                              ...prev,
                              [product.id]: e.target.value,
                            }))
                          }
                          className="w-16 rounded-lg border border-stone-300 px-2 py-1.5 text-right font-mono text-xs font-bold text-stone-900 focus:border-stone-900 focus:outline-none"
                        />
                        <span className="text-[11px] text-stone-500 mr-1">{formatStockUnit(product.unit)}</span>
                        <button
                          type="button"
                          disabled={isSaving}
                          data-testid={`save-shift-stock-${product.id}`}
                          onClick={() => handleSaveTrackedStock(product)}
                          className="rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-stone-800 disabled:opacity-50"
                        >
                          Simpan
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={isSaving}
                      data-testid={`toggle-availability-${product.id}`}
                      onClick={() => handleToggleAvailability(product)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                        isOut
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {isSaving ? '...' : isOut ? 'Tandai Tersedia' : 'Tandai Kosong'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
