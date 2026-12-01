import React from 'react';
import { CheckIcon, DownloadIcon, PlusIcon, XIcon } from '../common/Icons';
import { TableSkeletonRows } from '../common/Skeleton';
import {
  type ProductCategory,
  type ProductEntity,
  PRODUCT_CATEGORIES,
  formatRupiah,
} from '@koncoku/shared';
import { formatStockUnit } from '../../utils/format';

export interface CatalogProductsTabProps {
  products: ProductEntity[];
  searchQuery: string;
  categoryFilter: ProductCategory | 'ALL';
  isLoading: boolean;
  togglingProductIds: Record<string, boolean>;
  onSearchChange: (value: string) => void;
  onCategoryChange: (value: ProductCategory | 'ALL') => void;
  onOpenBulkImport: () => void;
  onOpenCreateModal: () => void;
  onToggleAvailability: (product: ProductEntity) => void;
  onOpenEditModal: (product: ProductEntity) => void;
}

export const CatalogProductsTab: React.FC<CatalogProductsTabProps> = ({
  products,
  searchQuery,
  categoryFilter,
  isLoading,
  togglingProductIds,
  onSearchChange,
  onCategoryChange,
  onOpenBulkImport,
  onOpenCreateModal,
  onToggleAvailability,
  onOpenEditModal,
}) => {
  return (
    <div
      id="owner-panel-catalog"
      role="tabpanel"
      aria-labelledby="owner-tab-catalog"
      className="space-y-6 unslop-enter"
      data-testid="owner-catalog-section"
    >
      {/* Top Bar: Search, Category Filter, Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            placeholder="Cari nama produk atau SKU"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-9 w-64 rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400"
          />

          <select
            value={categoryFilter}
            onChange={(e) => onCategoryChange(e.target.value as ProductCategory | 'ALL')}
            className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800"
          >
            <option value="ALL">Semua Kategori</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="open-bulk-import-button"
            onClick={onOpenBulkImport}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 text-xs font-medium text-stone-700 shadow-xs hover:bg-stone-100 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
          >
            <DownloadIcon className="h-4 w-4 shrink-0" />
            <span>Import Menu Excel</span>
          </button>
          <button
            type="button"
            data-testid="add-product-button"
            onClick={onOpenCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0d4715] px-3.5 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
          >
            <PlusIcon className="h-4 w-4 shrink-0" />
            <span>Tambah Produk Baru</span>
          </button>
        </div>
      </div>

      {/* Products Table */}
      <div className="rounded-2xl border border-stone-200 bg-white shadow-card overflow-hidden flex flex-col">
        <div className="overflow-x-auto overflow-y-auto max-h-[calc(100dvh-250px)] min-h-[340px]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-[#FAF8F4] border-b border-stone-200">
              <tr className="text-xs font-medium text-stone-600">
                <th className="py-3 px-4 font-medium bg-[#FAF8F4]">Produk</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4]">SKU / Kategori</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4]">Tipe Inventori</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4] text-right">Harga Jual</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4] text-right">HPP (Modal)</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4] text-center">Stok Fisik</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4] text-center">Ketersediaan Cepat</th>
                <th className="py-3 px-4 font-medium bg-[#FAF8F4] text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200/60">
              {isLoading && products.length === 0 ? (
                <TableSkeletonRows rows={6} columns={8} />
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-stone-500">
                    Tidak ada produk ditemukan.
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const isReady = p.is_available === 1;
                  return (
                    <tr key={p.id} className="hover:bg-[#FAF8F4] transition-colors duration-150">
                      {/* Product Image & Name */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="h-10 w-10 rounded-lg object-cover border border-stone-200"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EFE9DF] text-xs font-semibold text-stone-700">
                              {p.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-stone-900">{p.name}</div>
                            <div className="text-xs text-stone-500 font-mono">v{p.version}</div>
                          </div>
                        </div>
                      </td>

                      {/* SKU & Category */}
                      <td className="py-3 px-4">
                        <div className="font-mono text-stone-800 font-medium">{p.sku}</div>
                        <span className="inline-block mt-0.5 rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                          {p.category.replace(/_/g, ' ')}
                        </span>
                      </td>

                      {/* Inventory Type */}
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${
                            p.inventory_type === 'TRACKED_STOCK'
                              ? 'bg-coffee-50 text-coffee-800 border border-coffee-200'
                              : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {p.inventory_type === 'TRACKED_STOCK' ? 'Stok Dihitung' : 'Siap Saji'}
                        </span>
                      </td>

                      {/* Sell Price */}
                      <td className="py-3 px-4 text-right font-mono font-medium tabular-nums text-stone-900">
                        {formatRupiah(p.sell_price)}
                      </td>

                      {/* Cost Price (HPP) */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600">
                        {formatRupiah(p.cost_price)}
                      </td>

                      {/* Stock Qty */}
                      <td className="py-3 px-4 text-center">
                        {p.inventory_type === 'TRACKED_STOCK' ? (
                          <span
                            className={`font-mono font-medium tabular-nums ${
                              p.stock_qty <= 0
                                ? 'text-rose-700'
                                : p.stock_qty <= 3
                                ? 'text-amber-700'
                                : 'text-stone-800'
                            }`}
                          >
                            {p.stock_qty} {formatStockUnit(p.unit)}
                          </span>
                        ) : (
                          <span className="text-stone-400 font-mono">-</span>
                        )}
                      </td>

                      {/* Instant Toggle Ready / Habis */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          data-testid={`toggle-availability-${p.id}`}
                          disabled={Boolean(togglingProductIds[p.id])}
                          onClick={() => onToggleAvailability(p)}
                          className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-[background-color,transform] duration-150 ease-unslop active:scale-[0.98] disabled:opacity-50 ${
                            isReady
                              ? 'bg-emerald-50 text-[#0d4715] border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          {togglingProductIds[p.id] ? (
                            '...'
                          ) : isReady ? (
                            <>
                              <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                              <span>Ready</span>
                            </>
                          ) : (
                            <>
                              <XIcon className="h-3.5 w-3.5 shrink-0" />
                              <span>Habis</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* Action Edit */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          data-testid={`edit-product-${p.id}`}
                          onClick={() => onOpenEditModal(p)}
                          className="h-8 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
