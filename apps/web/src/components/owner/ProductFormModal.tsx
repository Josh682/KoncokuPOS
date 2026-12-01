import React from 'react';
import { XIcon } from '../common/Icons';
import {
  type InventoryType,
  type ProductCategory,
  type ProductEntity,
  PRODUCT_CATEGORIES,
} from '@koncoku/shared';

export interface ProductFormData {
  sku: string;
  name: string;
  category: ProductCategory;
  inventory_type: InventoryType;
  sell_price: number;
  cost_price: number;
  unit: string;
  stock_qty: number;
  is_available: 0 | 1;
  image_url: string | null;
}

export interface ProductFormModalProps {
  isOpen: boolean;
  editingProduct: ProductEntity | null;
  formData: ProductFormData;
  uploadStatus: string | null;
  formError: string | null;
  isUploadingImage: boolean;
  isSavingProduct: boolean;
  onChangeFormData: (updater: React.SetStateAction<ProductFormData>) => void;
  onImageFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  editingProduct,
  formData,
  uploadStatus,
  formError,
  isUploadingImage,
  isSavingProduct,
  onChangeFormData,
  onImageFileChange,
  onSubmit,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-6 shadow-float overflow-y-auto max-h-[90dvh]">
        <div className="flex items-center justify-between pb-3 border-b border-stone-200">
          <h2 className="text-base font-semibold text-stone-900">
            {editingProduct ? 'Edit Detail Produk' : 'Tambah Produk Baru'}
          </h2>
          <button
            type="button"
            disabled={isSavingProduct || isUploadingImage}
            onClick={onClose}
            aria-label="Tutup form produk"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-40"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="mt-4 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            {/* SKU */}
            <div>
              <label htmlFor="product-sku-input" className="block font-bold text-stone-700 uppercase">
                SKU Produk
              </label>
              <input
                id="product-sku-input"
                type="text"
                required
                placeholder="COF-LATTE-01"
                value={formData.sku}
                onChange={(e) => onChangeFormData({ ...formData, sku: e.target.value })}
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-medium text-stone-900"
              />
            </div>

            {/* Nama Produk */}
            <div>
              <label htmlFor="product-name-input" className="block font-bold text-stone-700 uppercase">
                Nama Produk
              </label>
              <input
                id="product-name-input"
                type="text"
                required
                placeholder="Cafe Latte Hot"
                value={formData.name}
                onChange={(e) => onChangeFormData({ ...formData, name: e.target.value })}
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Kategori */}
            <div>
              <label htmlFor="product-category-select" className="block font-bold text-stone-700 uppercase">
                Kategori
              </label>
              <select
                id="product-category-select"
                value={formData.category}
                onChange={(e) =>
                  onChangeFormData({ ...formData, category: e.target.value as ProductCategory })
                }
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>

            {/* Tipe Inventori */}
            <div>
              <label
                htmlFor="product-inventory-type-select"
                className="block font-bold text-stone-700 uppercase"
              >
                Tipe Inventori
              </label>
              <select
                id="product-inventory-type-select"
                value={formData.inventory_type}
                onChange={(e) =>
                  onChangeFormData({ ...formData, inventory_type: e.target.value as InventoryType })
                }
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
              >
                <option value="AVAILABILITY_ONLY">AVAILABILITY_ONLY (Minuman/Siap Saji)</option>
                <option value="TRACKED_STOCK">TRACKED_STOCK (Stok Dihitung)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Harga Jual (Rupiah Integer) */}
            <div>
              <label htmlFor="product-sell-price-input" className="block font-bold text-stone-700 uppercase">
                Harga Jual (Rp - Integer)
              </label>
              <input
                id="product-sell-price-input"
                type="number"
                step="1"
                min="0"
                required
                value={formData.sell_price}
                onChange={(e) =>
                  onChangeFormData({ ...formData, sell_price: Math.round(Number(e.target.value)) })
                }
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-bold text-stone-900"
              />
            </div>

            {/* HPP (Modal) */}
            <div>
              <label htmlFor="product-cost-price-input" className="block font-bold text-stone-700 uppercase">
                HPP / Modal (Rp - Integer)
              </label>
              <input
                id="product-cost-price-input"
                type="number"
                step="1"
                min="0"
                required
                value={formData.cost_price}
                onChange={(e) =>
                  onChangeFormData({ ...formData, cost_price: Math.round(Number(e.target.value)) })
                }
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-bold text-stone-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Unit */}
            <div>
              <label htmlFor="product-unit-input" className="block font-bold text-stone-700 uppercase">
                Satuan Unit
              </label>
              <input
                id="product-unit-input"
                type="text"
                required
                placeholder="cup / pack / pcs / gram"
                value={formData.unit}
                onChange={(e) => onChangeFormData({ ...formData, unit: e.target.value })}
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
              />
            </div>

            {/* Initial Stock (Only for new tracked product) */}
            {!editingProduct && formData.inventory_type === 'TRACKED_STOCK' && (
              <div>
                <label
                  htmlFor="product-initial-stock-input"
                  className="block font-bold text-stone-700 uppercase"
                >
                  Stok Awal
                </label>
                <input
                  id="product-initial-stock-input"
                  type="number"
                  step="any"
                  min="0"
                  value={formData.stock_qty}
                  onChange={(e) =>
                    onChangeFormData({ ...formData, stock_qty: Number(e.target.value) })
                  }
                  className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-medium text-stone-900"
                />
              </div>
            )}
          </div>

          {/* Photo Upload with Client Compressor */}
          <div className="rounded-2xl border border-dashed border-stone-300 p-4 bg-stone-50">
            <span className="block font-bold text-stone-700 uppercase">
              Foto Produk (Kompresi Otomatis .webp &lt; 40KB)
            </span>
            <input
              type="file"
              accept="image/*"
              disabled={isUploadingImage || isSavingProduct}
              onChange={onImageFileChange}
              className="mt-2 block w-full text-xs text-stone-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-stone-900 file:text-white file:text-xs file:font-bold hover:file:bg-stone-800 disabled:opacity-50"
            />

            {uploadStatus && (
              <div className="mt-2 text-[11px] font-semibold text-amber-700">{uploadStatus}</div>
            )}

            {formData.image_url && (
              <div className="mt-2 flex items-center gap-3">
                <img
                  src={formData.image_url}
                  alt="Preview"
                  className="h-12 w-12 rounded-xl object-cover border border-stone-200"
                />
                <div className="text-[11px] text-stone-600 truncate max-w-xs font-mono">
                  {formData.image_url}
                </div>
              </div>
            )}
          </div>

          {formError && (
            <div className="rounded-xl bg-red-50 p-2.5 font-semibold text-red-600 border border-red-200">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button
              type="button"
              disabled={isSavingProduct || isUploadingImage}
              onClick={onClose}
              className="rounded-xl border border-stone-200 px-4 py-2 font-bold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSavingProduct || isUploadingImage}
              className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white shadow-sm hover:bg-amber-700 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop disabled:opacity-50"
            >
              {isSavingProduct
                ? 'Menyimpan...'
                : isUploadingImage
                  ? 'Mengunggah Foto...'
                  : 'Simpan Produk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
