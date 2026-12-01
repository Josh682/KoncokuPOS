import React from 'react';
import {
  resolveBestProductDiscount,
  type LocalDiscount,
  type LocalProduct,
} from '@koncoku/shared';
import {
  formatRupiah,
  formatStockUnit,
  getProductInitials,
  isProductOutOfStock,
} from '../../utils/format';
import { useCartStore } from '../../stores/cartStore';

interface ProductCardProps {
  product: LocalProduct;
  onSelect?: (product: LocalProduct) => void;
  discountsOverride?: readonly LocalDiscount[];
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onSelect,
  discountsOverride,
}) => {
  const addItem = useCartStore((s) => s.addItem);
  const storeDiscounts = useCartStore((s) => s.activeDiscounts);
  const activeDiscounts = discountsOverride ?? storeDiscounts;
  const currentCartQty = useCartStore((s) =>
    s.items
      .filter((i) => !i.isCustom && i.product.id === product.id)
      .reduce((sum, i) => sum + i.qty, 0)
  );

  const discountResolution = resolveBestProductDiscount(
    product.id,
    product.sell_price,
    activeDiscounts,
    Date.now()
  );
  const hasDiscount =
    discountResolution.discount !== null && discountResolution.unitDiscount > 0;
  const promoBadgeText = discountResolution.discount
    ? discountResolution.discount.discount_type === 'PERCENTAGE'
      ? `-${discountResolution.discount.discount_value}%`
      : `-${formatRupiah(discountResolution.unitDiscount)}`
    : null;

  // 1. Stock & Availability Calculation
  const isAvailable = product.is_available === 1;
  const isTracked = product.inventory_type === 'TRACKED_STOCK';
  const isCardDisabled = isProductOutOfStock(product);

  // Check if current cart quantity has reached maximum available tracked stock
  const isMaxInCart = isTracked && currentCartQty >= product.stock_qty;

  // 2. Badge Status Determination
  let badgeText = '';
  let badgeColorClass = '';

  if (!isAvailable || (isTracked && product.stock_qty <= 0)) {
    badgeText = 'Habis';
    badgeColorClass = 'bg-red-100 text-red-700 border-red-200';
  } else if (!isTracked) {
    badgeText = 'Ready';
    badgeColorClass = 'bg-emerald-100 text-emerald-800 border-emerald-200';
  } else if (product.stock_qty <= 3) {
    badgeText = `Sisa ${product.stock_qty}`;
    badgeColorClass = 'bg-amber-100 text-amber-800 border-amber-300 font-semibold';
  } else {
    badgeText = `Stok: ${product.stock_qty} ${formatStockUnit(product.unit)}`;
    badgeColorClass = 'bg-coffee-100 text-coffee-800 border-coffee-300';
  }

  const handleClick = () => {
    if (isCardDisabled || isMaxInCart) return;
    if (onSelect) {
      onSelect(product);
    } else {
      addItem(product);
    }
  };

  const initials = getProductInitials(product.name);

  return (
    <div
      data-testid={`product-card-${product.id}`}
      onClick={handleClick}
      role="button"
      tabIndex={isCardDisabled ? -1 : 0}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !isCardDisabled) {
          e.preventDefault();
          handleClick();
        }
      }}
      className={`relative flex flex-col justify-between rounded-xl border bg-white p-3 shadow-card transition-[border-color,background-color,transform] duration-150 ease-unslop select-none
        ${
          isCardDisabled
            ? 'opacity-50 cursor-not-allowed border-stone-200 bg-stone-50'
            : isMaxInCart
              ? 'border-amber-300 ring-1 ring-amber-300 cursor-not-allowed'
              : 'hover:border-stone-400 active:scale-[0.98] cursor-pointer border-stone-200'
        }
      `}
    >
      {/* Thumbnail or Initial Box */}
      <div className="relative mb-2.5 h-28 w-full overflow-hidden rounded-lg bg-stone-100 flex items-center justify-center">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-stone-100 text-stone-700 font-bold text-2xl tracking-wider">
            {initials}
          </div>
        )}

        {/* Discount promo badge */}
        {hasDiscount && promoBadgeText && (
          <span
            data-testid={`discount-badge-${product.id}`}
            className="absolute top-1.5 left-1.5 rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow"
          >
            PROMO {promoBadgeText}
          </span>
        )}

        {/* In-cart count badge */}
        {currentCartQty > 0 && (
          <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white shadow">
            {currentCartQty}
          </span>
        )}
      </div>

      {/* Product Details */}
      <div className="flex flex-col flex-grow justify-between">
        <div>
          <div className="text-xs text-stone-600 font-mono tracking-tight">{product.sku}</div>
          <h3 className="line-clamp-2 text-sm font-semibold text-stone-900 leading-snug">
            {product.name}
          </h3>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 pt-1">
          {hasDiscount ? (
            <div className="flex flex-col leading-tight">
              <span
                data-testid={`original-price-${product.id}`}
                className="text-[11px] font-medium text-stone-400 line-through tabular-nums"
              >
                {formatRupiah(product.sell_price)}
              </span>
              <span
                data-testid={`discounted-price-${product.id}`}
                className="text-sm font-semibold text-amber-700 tabular-nums"
              >
                {formatRupiah(discountResolution.effectiveSellPrice)}
              </span>
            </div>
          ) : (
            <span className="text-sm font-bold text-stone-900 tabular-nums">
              {formatRupiah(product.sell_price)}
            </span>
          )}

          <span
            data-testid={`stock-badge-${product.id}`}
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${badgeColorClass}`}
          >
            {badgeText}
          </span>
        </div>
      </div>
    </div>
  );
};