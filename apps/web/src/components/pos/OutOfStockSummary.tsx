import React, { useState } from 'react';
import type { LocalProduct } from '@koncoku/shared';

interface OutOfStockSummaryProps {
  products: LocalProduct[];
  onSelectCategory?: (category: LocalProduct['category']) => void;
  onManageStock?: () => void;
}

const DEFAULT_VISIBLE_COUNT = 6;

/**
 * Compact cashier alert strip showing all out-of-stock / unavailable menu items
 * sourced from local Dexie.js catalog (<10ms).
 */
export const OutOfStockSummary: React.FC<OutOfStockSummaryProps> = ({
  products,
  onSelectCategory,
  onManageStock,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (products.length === 0) {
    return null;
  }

  const hasOverflow = products.length > DEFAULT_VISIBLE_COUNT;
  const visibleProducts = expanded ? products : products.slice(0, DEFAULT_VISIBLE_COUNT);
  const hiddenCount = products.length - visibleProducts.length;

  return (
    <div
      data-testid="out-of-stock-summary"
      className="mb-3 shrink-0 rounded-xl border border-red-200 bg-red-50/80 px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-800">
          <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
          <span>Menu Kosong / Habis ({products.length})</span>
        </div>

        <div className="flex items-center gap-3">
          {hasOverflow && (
            <button
              type="button"
              data-testid="out-of-stock-toggle"
              onClick={() => setExpanded((prev) => !prev)}
              className="text-[11px] font-bold text-red-700 hover:text-red-900 underline underline-offset-2"
            >
              {expanded ? 'Ringkas' : `Lihat semua (+${hiddenCount})`}
            </button>
          )}
          {onManageStock && (
            <button
              type="button"
              data-testid="out-of-stock-manage-button"
              onClick={onManageStock}
              className="rounded-md border border-red-300 bg-white px-2 py-0.5 text-[11px] font-bold text-red-800 hover:bg-red-100 transition-colors"
            >
              Atur / Ubah
            </button>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
        {visibleProducts.map((product) => (
          <button
            key={product.id}
            type="button"
            data-testid={`out-of-stock-item-${product.id}`}
            onClick={() => onSelectCategory?.(product.category)}
            title={`${product.name} tidak tersedia — klik untuk buka kategori`}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-800 hover:bg-red-100 transition-colors"
          >
            <span className="truncate max-w-[160px]">{product.name}</span>
            {product.inventory_type === 'TRACKED_STOCK' && product.stock_qty <= 0 && (
              <span className="font-mono text-[10px] text-red-600">(0)</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};
