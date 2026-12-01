import React, { useId, useMemo, useState } from 'react';
import { CalendarIcon, XIcon } from '../common/Icons';
import {
  ANALYTICS_PERIODS,
  EXPENSE_CATEGORIES,
  PRODUCT_CATEGORIES,
  type AdminAnalyticsResponse,
  type AnalyticsFilterQuery,
  type AnalyticsPeriod,
  type ExpenseCategory,
  type PaymentMethod,
  type ProductCategory,
  type ProductEntity,
} from '@koncoku/shared';
import { CATEGORY_LABELS, formatRupiah } from '../../utils/format';

export interface AnalyticsChartsPanelProps {
  analytics: AdminAnalyticsResponse | null;
  filters: AnalyticsFilterQuery;
  products: ProductEntity[];
  isLoading: boolean;
  error: string | null;
  onChangeFilters: (next: AnalyticsFilterQuery) => void;
  paymentMethod?: PaymentMethod | 'ALL';
  onClearPaymentMethod?: () => void;
  dateRangeLabel?: string;
}

const PERIOD_LABELS: Record<AnalyticsPeriod, { label: string; xHint: string }> = {
  WEEKLY: { label: 'Mingguan', xHint: '1 titik = 1 hari' },
  MONTHLY: { label: 'Bulanan', xHint: '1 titik = 1 minggu' },
  YEARLY: { label: 'Tahunan', xHint: '1 titik = 1 bulan' },
};

const TOP_SLICE_LIMIT = 5;
const OTHERS_SLICE_COLOR = '#a8a29e'; // stone-400

// 5 high-contrast colors aligned to Toko Kopi Koncoku palette (#0d4715, #ed7a32, coffee brown, black)
const PIE_PALETTE = [
  '#0d4715', // forest green
  '#ed7a32', // accent orange
  '#5c3d28', // coffee brown
  '#141414', // black
  '#a9886d', // warm latte brown
] as const;

const EXPENSE_PIE_PALETTE = [
  '#ed7a32', // accent orange
  '#5c3d28', // coffee brown
  '#141414', // black
  '#0d4715', // forest green
  '#a9886d', // warm latte brown
] as const;

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  OPERATIONAL: 'Operasional Toko',
  SUPPLIES: 'Bahan Baku & Stok',
  OTHER: 'Keperluan Lainnya',
};

const NICE_IDR_STEPS = [
  1_000,
  2_000,
  2_500,
  5_000,
  10_000,
  20_000,
  25_000,
  50_000,
  100_000,
  200_000,
  250_000,
  500_000,
  1_000_000,
  2_000_000,
  2_500_000,
  5_000_000,
  10_000_000,
  20_000_000,
  25_000_000,
  50_000_000,
  100_000_000,
  250_000_000,
  500_000_000,
  1_000_000_000,
] as const;

export function formatCompactIdr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs === 0) return 'Rp 0';
  if (abs >= 1_000_000_000) {
    const num = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${sign}Rp ${num} M`;
  }
  if (abs >= 1_000_000) {
    const num = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
    return `${sign}Rp ${num} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)} rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

export function computeNiceAxisScale(rawMin: number, rawMax: number): {
  minY: number;
  maxY: number;
  tickValues: number[];
} {
  const effectiveMin = Math.min(0, rawMin);
  const effectiveMax = Math.max(10_000, rawMax);

  let chosenStep: number = NICE_IDR_STEPS[NICE_IDR_STEPS.length - 1]!;
  for (const step of NICE_IDR_STEPS) {
    const minTick = Math.floor(effectiveMin / step);
    const maxTick = Math.ceil(effectiveMax / step);
    if (maxTick - minTick <= 5) {
      chosenStep = step;
      break;
    }
  }

  const minIdx = Math.floor(effectiveMin / chosenStep);
  const maxIdx = Math.ceil(effectiveMax / chosenStep);
  const tickValues: number[] = [];
  for (let idx = maxIdx; idx >= minIdx; idx -= 1) {
    tickValues.push(idx * chosenStep);
  }

  return {
    minY: minIdx * chosenStep,
    maxY: maxIdx * chosenStep,
    tickValues,
  };
}

interface DonutPieItem {
  key: string;
  productId?: string | null;
  label: string;
  meta: string;
  amount: number;
  countText: string;
  percentage: number;
  isOthers?: boolean;
}

interface DonutPieCardProps {
  testId: string;
  title: string;
  subtitle?: string;
  ariaLabel: string;
  centerLabel: string;
  emptyMessage: string;
  isLoading: boolean;
  items: DonutPieItem[];
  palette?: readonly string[];
  badgeClassName?: string;
  activeRingClassName?: string;
  className?: string;
  filterBar?: React.ReactNode;
}

function buildArcSectorPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startDeg: number,
  endDeg: number
): string {
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + outerR * Math.cos(toRad(startDeg));
  const y1 = cy + outerR * Math.sin(toRad(startDeg));
  const x2 = cx + outerR * Math.cos(toRad(endDeg));
  const y2 = cy + outerR * Math.sin(toRad(endDeg));
  const x3 = cx + innerR * Math.cos(toRad(endDeg));
  const y3 = cy + innerR * Math.sin(toRad(endDeg));
  const x4 = cx + innerR * Math.cos(toRad(startDeg));
  const y4 = cy + innerR * Math.sin(toRad(startDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

const DonutPieCard: React.FC<DonutPieCardProps> = ({
  testId,
  title,
  subtitle,
  ariaLabel,
  centerLabel,
  emptyMessage,
  isLoading,
  items,
  palette = PIE_PALETTE,
  badgeClassName = 'bg-amber-100 text-amber-900',
  activeRingClassName = 'ring-amber-400',
  className = 'lg:col-span-6',
  filterBar,
}) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [showAllItems, setShowAllItems] = useState(false);

  const pieData = useMemo(() => {
    const totalAmount = items.reduce((acc, s) => acc + s.amount, 0);

    const chartSourceItems: DonutPieItem[] =
      items.length <= TOP_SLICE_LIMIT
        ? items
        : (() => {
            const top = items.slice(0, TOP_SLICE_LIMIT);
            const rest = items.slice(TOP_SLICE_LIMIT);
            const restAmount = rest.reduce((acc, s) => acc + s.amount, 0);
            const restPct =
              totalAmount > 0 ? Math.round((restAmount / totalAmount) * 1000) / 10 : 0;

            return [
              ...top,
              {
                key: '__OTHERS__',
                label: 'Lainnya',
                meta: `${rest.length} item volume kecil digabungkan`,
                amount: restAmount,
                countText: `${rest.length} item`,
                percentage: restPct,
                isOthers: true,
              },
            ];
          })();

    let angleCursor = 0;
    const computed = chartSourceItems.map((item, idx) => {
      const share = totalAmount > 0 ? item.amount / totalAmount : 0;
      const sweep = share * 360;
      const startDeg = angleCursor;
      const endDeg = angleCursor + sweep;
      angleCursor = endDeg;
      return {
        item,
        color: item.isOthers ? OTHERS_SLICE_COLOR : palette[idx % palette.length]!,
        startDeg,
        endDeg,
      };
    });

    const colorByKey = new Map<string, string>(
      computed.map((entry) => [entry.item.key, entry.color])
    );

    return { computed, totalAmount, colorByKey, hasOverflow: items.length > TOP_SLICE_LIMIT };
  }, [items, palette]);

  const activeSlice = useMemo(() => {
    if (selectedKey) {
      const fromSlices = pieData.computed.find((s) => s.item.key === selectedKey);
      if (fromSlices) return fromSlices;
      const fromAll = items.find((i) => i.key === selectedKey);
      if (fromAll) {
        return {
          item: fromAll,
          color: pieData.colorByKey.get(fromAll.key) ?? OTHERS_SLICE_COLOR,
          startDeg: 0,
          endDeg: 0,
        };
      }
    }
    return pieData.computed[0] ?? null;
  }, [selectedKey, pieData, items]);

  const listRows = useMemo(() => {
    if (showAllItems) {
      return items.map((item) => ({
        item,
        color: pieData.colorByKey.get(item.key) ?? OTHERS_SLICE_COLOR,
      }));
    }
    return pieData.computed.map((entry) => ({
      item: entry.item,
      color: entry.color,
    }));
  }, [showAllItems, items, pieData]);

  return (
    <div
      data-testid={testId}
      className={`${className} rounded-xl border border-stone-200 bg-[#FDFBF7] p-4 owner-panel-containment`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-stone-500">{subtitle}</p>}
        </div>
        {isLoading && (
          <span className="shrink-0 text-xs font-medium text-stone-500">Memuat...</span>
        )}
      </div>

      {filterBar && <div className="mt-3">{filterBar}</div>}

      {pieData.computed.length === 0 ? (
        <div className="flex h-56 items-center justify-center text-center text-xs text-stone-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <svg
              role="img"
              aria-label={ariaLabel}
              viewBox="0 0 220 220"
              className="h-44 w-44 shrink-0"
            >
              {pieData.computed.length === 1 ? (
                <circle
                  cx={110}
                  cy={110}
                  r={72}
                  fill="none"
                  stroke={pieData.computed[0]!.color}
                  strokeWidth={36}
                />
              ) : (
                pieData.computed.map(({ item, color, startDeg, endDeg }) => {
                  const isActive = activeSlice?.item.key === item.key;
                  return (
                    <path
                      key={item.key}
                      d={buildArcSectorPath(110, 110, isActive ? 94 : 90, 52, startDeg, endDeg)}
                      fill={color}
                      stroke="#FDFBF7"
                      strokeWidth={1.5}
                      className="cursor-pointer transition-opacity duration-150 ease-unslop"
                      onMouseEnter={() => setSelectedKey(item.key)}
                      onClick={() => setSelectedKey(item.key)}
                    >
                      <title>{`${item.label}: ${formatRupiah(item.amount)} (${item.percentage}%)`}</title>
                    </path>
                  );
                })
              )}
              <text x={110} y={104} textAnchor="middle" className="fill-stone-500 text-[9px] font-medium">
                {centerLabel}
              </text>
              <text
                x={110}
                y={122}
                textAnchor="middle"
                className="fill-stone-900 text-[12px] font-semibold font-mono"
              >
                {formatCompactIdr(pieData.totalAmount)}
              </text>
            </svg>

            {activeSlice && (
              <div className="flex-1 w-full rounded-xl border border-stone-200 bg-white p-3.5 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeSlice.color }}
                  />
                  <span className="font-semibold text-stone-900 truncate">
                    {activeSlice.item.label}
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs text-stone-500">
                  {activeSlice.item.meta}
                </div>
                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-stone-900 tabular-nums">
                    {formatRupiah(activeSlice.item.amount)}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${badgeClassName}`}
                  >
                    {activeSlice.item.percentage}%
                  </span>
                </div>
              </div>
            )}
          </div>

          <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {listRows.map(({ item, color }) => {
              const isSelected = activeSlice?.item.key === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setSelectedKey(item.key)}
                    className={`w-full rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ease-unslop ${
                      isSelected
                        ? `bg-white ring-1 ${activeRingClassName} shadow-xs`
                        : 'hover:bg-white/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate font-medium text-stone-800">{item.label}</span>
                      </span>
                      <span className="shrink-0 pl-2 font-mono text-xs font-medium text-stone-600 tabular-nums">
                        {item.countText} • {item.percentage}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-stone-200/80">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(2, Math.min(100, item.percentage))}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {pieData.hasOverflow && (
            <button
              type="button"
              data-testid={`${testId}-expand-toggle`}
              onClick={() => setShowAllItems((v) => !v)}
              className="h-8 w-full rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 transition-colors duration-150"
            >
              {showAllItems ? 'Ringkas ke Top 5' : `Lihat semua ${items.length} item`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const AnalyticsChartsPanel: React.FC<AnalyticsChartsPanelProps> = ({
  analytics,
  filters,
  products,
  isLoading,
  error,
  onChangeFilters,
  paymentMethod = 'ALL',
  onClearPaymentMethod,
}) => {
  const categorySelectId = useId();
  const itemSelectId = useId();
  const expenseCategorySelectId = useId();
  const expenseSearchInputId = useId();
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<ExpenseCategory | 'ALL'>('ALL');
  const [expenseSearchQuery, setExpenseSearchQuery] = useState('');
  const [visibleSeries, setVisibleSeries] = useState({
    omzet: true,
    expenses: true,
    net_margin: true,
  });

  const filteredItemsForDropdown = useMemo(() => {
    if (filters.category === 'ALL') return products;
    return products.filter((p) => p.category === filters.category);
  }, [products, filters.category]);

  const handleCategoryChange = (nextCategory: ProductCategory | 'ALL') => {
    const nextHasCurrentItem =
      filters.product_id === 'ALL' ||
      products.some(
        (p) =>
          p.id === filters.product_id &&
          (nextCategory === 'ALL' || p.category === nextCategory)
      );

    onChangeFilters({
      period: filters.period,
      category: nextCategory,
      product_id: nextHasCurrentItem ? filters.product_id : 'ALL',
    });
  };

  const salesPieItems = useMemo<DonutPieItem[]>(() => {
    return (analytics?.pie_chart ?? []).map((slice) => ({
      key: slice.key,
      productId: slice.product_id,
      label: slice.item_name,
      meta: `SKU: ${slice.sku} • Terjual: ${slice.total_qty}`,
      amount: slice.sales_amount,
      countText: `${slice.total_qty}x`,
      percentage: slice.percentage,
    }));
  }, [analytics?.pie_chart]);

  const expensePieItems = useMemo<DonutPieItem[]>(() => {
    const rawSlices = analytics?.expenses_pie_chart ?? [];
    const normalizedQuery = expenseSearchQuery.trim().toLowerCase();

    const filteredSlices = rawSlices.filter((slice) => {
      const matchesCategory =
        expenseCategoryFilter === 'ALL' || slice.category === expenseCategoryFilter;
      const matchesDescription =
        normalizedQuery === '' || slice.description.toLowerCase().includes(normalizedQuery);
      return matchesCategory && matchesDescription;
    });

    const filteredTotal = filteredSlices.reduce((acc, slice) => acc + slice.total_amount, 0);

    return filteredSlices.map((slice) => ({
      key: slice.key,
      label: slice.description,
      meta: `Kategori: ${EXPENSE_CATEGORY_LABELS[slice.category] ?? slice.category} • Frekuensi: ${slice.count}x`,
      amount: slice.total_amount,
      countText: `${slice.count}x`,
      percentage:
        filteredTotal > 0 ? Math.round((slice.total_amount / filteredTotal) * 1000) / 10 : 0,
    }));
  }, [analytics?.expenses_pie_chart, expenseCategoryFilter, expenseSearchQuery]);

  const hasExpenseFilter =
    expenseCategoryFilter !== 'ALL' || expenseSearchQuery.trim() !== '';

  // Compact Line Chart Geometry (800x220 viewBox -> rendered at 250-270px tall)
  const lineGeometry = useMemo(() => {
    const points = analytics?.line_chart ?? [];
    const padLeft = 72;
    const padRight = 24;
    const padTop = 16;
    const padBottom = 34;
    const width = 800;
    const height = 220;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const activeValues: number[] = [0];
    for (const pt of points) {
      if (visibleSeries.omzet) activeValues.push(pt.omzet);
      if (visibleSeries.expenses) activeValues.push(pt.expenses);
      if (visibleSeries.net_margin) activeValues.push(pt.net_margin);
    }

    const rawMin = Math.min(...activeValues);
    const rawMax = Math.max(...activeValues);
    const { minY, maxY, tickValues } = computeNiceAxisScale(rawMin, rawMax);
    const totalRange = Math.max(1, maxY - minY);

    const toY = (val: number) => padTop + ((maxY - val) / totalRange) * plotH;
    const toX = (idx: number) =>
      points.length <= 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;

    const ticks = tickValues.map((value) => ({
      value,
      y: toY(value),
      label: formatCompactIdr(value),
    }));

    const mappedPoints = points.map((pt, idx) => ({
      point: pt,
      x: toX(idx),
      yOmzet: toY(pt.omzet),
      yExpenses: toY(pt.expenses),
      yMargin: toY(pt.net_margin),
    }));

    return {
      width,
      height,
      padLeft,
      padTop,
      padBottom,
      plotW,
      plotH,
      zeroY: toY(0),
      showZeroLine: minY < 0 && maxY > 0,
      ticks,
      mappedPoints,
      omzetPolyline: mappedPoints.map((m) => `${m.x.toFixed(1)},${m.yOmzet.toFixed(1)}`).join(' '),
      expensesPolyline: mappedPoints
        .map((m) => `${m.x.toFixed(1)},${m.yExpenses.toFixed(1)}`)
        .join(' '),
      marginPolyline: mappedPoints
        .map((m) => `${m.x.toFixed(1)},${m.yMargin.toFixed(1)}`)
        .join(' '),
    };
  }, [analytics?.line_chart, visibleSeries]);

  const activePoint =
    hoveredPointIdx !== null && lineGeometry.mappedPoints[hoveredPointIdx]
      ? lineGeometry.mappedPoints[hoveredPointIdx]
      : lineGeometry.mappedPoints[lineGeometry.mappedPoints.length - 1] ?? null;

  const activeCategory = filters.category ?? 'ALL';
  const activeProductId = filters.product_id ?? 'ALL';
  const hasSubFilter =
    activeCategory !== 'ALL' || activeProductId !== 'ALL' || paymentMethod !== 'ALL';

  const selectedProductName = useMemo(() => {
    if (activeProductId === 'ALL') return null;
    return products.find((p) => p.id === activeProductId)?.name ?? activeProductId;
  }, [activeProductId, products]);

  return (
    <section
      data-testid="analytics-charts-section"
      className="space-y-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-card"
    >
      {/* Analytics Sub-Filter Header (Syncs with Global Date Range) */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200/80 pb-4">
        <h2 className="text-sm font-semibold text-stone-900">
          Analitik Komposisi &amp; Tren Keuangan
        </h2>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* Category Filter */}
          <div className="flex items-center gap-2">
            <label htmlFor={categorySelectId} className="font-medium text-stone-600">
              Kategori
            </label>
            <select
              id={categorySelectId}
              data-testid="analytics-category-select"
              value={filters.category}
              onChange={(e) => handleCategoryChange(e.target.value as ProductCategory | 'ALL')}
              className="h-9 rounded-lg border border-stone-300 bg-white px-3 font-medium text-stone-800"
            >
              <option value="ALL">Semua Kategori</option>
              {PRODUCT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat] || cat}
                </option>
              ))}
            </select>
          </div>

          {/* Item Filter */}
          <div className="flex items-center gap-2">
            <label htmlFor={itemSelectId} className="font-medium text-stone-600">
              Item
            </label>
            <select
              id={itemSelectId}
              data-testid="analytics-item-select"
              value={filters.product_id}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  product_id: e.target.value,
                })
              }
              className="h-9 max-w-[200px] rounded-lg border border-stone-300 bg-white px-3 font-medium text-stone-800"
            >
              <option value="ALL">Semua Item</option>
              {filteredItemsForDropdown.map((prod) => (
                <option key={prod.id} value={prod.id}>
                  {prod.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Active Cross-Filter Chips */}
      {hasSubFilter && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-[#FAF8F4] px-3.5 py-2 text-xs">
          <span className="font-medium text-stone-700">Filter Aktif:</span>
          {paymentMethod !== 'ALL' && (
            <button
              type="button"
              onClick={onClearPaymentMethod}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-medium text-stone-800 border border-stone-300 hover:bg-stone-100"
            >
              <span>Metode: {paymentMethod}</span>
              <XIcon className="h-3 w-3 text-stone-500" />
            </button>
          )}
          {activeCategory !== 'ALL' && (
            <button
              type="button"
              onClick={() => handleCategoryChange('ALL')}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-medium text-stone-800 border border-stone-300 hover:bg-stone-100"
            >
              <span>Kategori: {CATEGORY_LABELS[activeCategory] ?? activeCategory}</span>
              <XIcon className="h-3 w-3 text-stone-500" />
            </button>
          )}
          {selectedProductName && (
            <button
              type="button"
              onClick={() => onChangeFilters({ ...filters, product_id: 'ALL' })}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-medium text-stone-800 border border-stone-300 hover:bg-stone-100"
            >
              <span>Item: {selectedProductName}</span>
              <XIcon className="h-3 w-3 text-stone-500" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onChangeFilters({
                ...filters,
                category: 'ALL',
                product_id: 'ALL',
              });
              onClearPaymentMethod?.();
            }}
            className="ml-auto font-medium text-stone-700 underline hover:text-stone-900"
          >
            Reset Semua Filter
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Charts Grid: Primary Trend Chart first for visual dominance, composition donuts below */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* PRIMARY FOCAL CHART: TREND LINE CHART (Omzet, Pengeluaran, Laba Bersih) */}
        <div
          data-testid="analytics-line-card"
          className="lg:col-span-12 rounded-xl border border-stone-200 bg-[#FDFBF7] p-5 owner-panel-containment"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-stone-900">
              Tren Omzet, Pengeluaran &amp; Laba Bersih
            </h3>

            <div className="flex flex-wrap items-center gap-3">
              {/* Granularity Switcher */}
              <div
                role="group"
                aria-label="Granularitas grafik tren"
                className="flex items-center rounded-lg border border-stone-200 bg-white p-0.5 text-xs"
              >
                {ANALYTICS_PERIODS.map((p) => {
                  const active = (filters.period ?? 'WEEKLY') === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      data-testid={`analytics-period-${p}`}
                      aria-pressed={active}
                      onClick={() =>
                        onChangeFilters({
                          ...filters,
                          period: p,
                        })
                      }
                      className={`h-7 rounded-md px-2.5 font-medium transition-[background-color,color] duration-150 ease-unslop ${
                        active
                          ? 'bg-[#0d4715] text-white shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {PERIOD_LABELS[p].label}
                    </button>
                  );
                })}
              </div>

              {/* Interactive Series Toggles */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                <button
                  type="button"
                  aria-pressed={visibleSeries.omzet}
                  onClick={() => setVisibleSeries((s) => ({ ...s, omzet: !s.omzet }))}
                  className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 transition-[background-color,border-color,color] duration-150 ease-unslop ${
                    visibleSeries.omzet
                      ? 'border-emerald-300 bg-emerald-50 text-[#0d4715]'
                      : 'border-stone-200 bg-white text-stone-400'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-[#0d4715]" />
                  <span>Omzet</span>
                </button>
                <button
                  type="button"
                  aria-pressed={visibleSeries.expenses}
                  onClick={() => setVisibleSeries((s) => ({ ...s, expenses: !s.expenses }))}
                  className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 transition-[background-color,border-color,color] duration-150 ease-unslop ${
                    visibleSeries.expenses
                      ? 'border-coffee-300 bg-coffee-50 text-coffee-800'
                      : 'border-stone-200 bg-white text-stone-400'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-[#5c3d28]" />
                  <span>Pengeluaran</span>
                </button>
                <button
                  type="button"
                  aria-pressed={visibleSeries.net_margin}
                  onClick={() => setVisibleSeries((s) => ({ ...s, net_margin: !s.net_margin }))}
                  className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 transition-[background-color,border-color,color] duration-150 ease-unslop ${
                    visibleSeries.net_margin
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-stone-200 bg-white text-stone-400'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-[#ed7a32]" />
                  <span>Net Margin</span>
                </button>
              </div>
            </div>
          </div>

          {lineGeometry.mappedPoints.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-stone-500">
              Belum ada titik waktu analitik.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {/* Active Point Readout Bar */}
              {activePoint && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-mono font-medium text-stone-800">
                    <CalendarIcon className="h-4 w-4 text-stone-500" />
                    <span>{activePoint.point.label}</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-4 font-mono text-xs font-medium tabular-nums">
                    <span className="text-[#0d4715]">
                      Omzet: {formatRupiah(activePoint.point.omzet)}
                    </span>
                    <span className="text-coffee-700">
                      Pengeluaran: {formatRupiah(activePoint.point.expenses)}
                    </span>
                    <span
                      className={
                        activePoint.point.net_margin < 0 ? 'text-rose-700' : 'text-amber-700'
                      }
                    >
                      Net Margin: {formatRupiah(activePoint.point.net_margin)}
                    </span>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <svg
                  role="img"
                  aria-label="Tren Omzet, Pengeluaran, dan Laba Bersih dalam Rupiah"
                  viewBox={`0 0 ${lineGeometry.width} ${lineGeometry.height}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="w-full min-w-[540px] h-[270px] sm:h-[300px]"
                >
                  {/* Y-axis Horizontal Gridlines & Clean Human-Readable Labels */}
                  {lineGeometry.ticks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={lineGeometry.padLeft}
                        y1={tick.y}
                        x2={lineGeometry.width - 24}
                        y2={tick.y}
                        stroke="#E7E0D5"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={lineGeometry.padLeft - 8}
                        y={tick.y + 3}
                        textAnchor="end"
                        className="fill-stone-500 text-[10px] font-mono"
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}

                  {/* Zero Baseline if negative values exist */}
                  {lineGeometry.showZeroLine && (
                    <line
                      x1={lineGeometry.padLeft}
                      y1={lineGeometry.zeroY}
                      x2={lineGeometry.width - 24}
                      y2={lineGeometry.zeroY}
                      stroke="#7B7266"
                      strokeWidth={1}
                    />
                  )}

                  {/* Curves */}
                  {visibleSeries.omzet && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#0d4715"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={lineGeometry.omzetPolyline}
                    />
                  )}
                  {visibleSeries.expenses && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#5c3d28"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={lineGeometry.expensesPolyline}
                    />
                  )}
                  {visibleSeries.net_margin && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#ed7a32"
                      strokeWidth={2.25}
                      strokeDasharray="6 3"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={lineGeometry.marginPolyline}
                    />
                  )}

                  {/* Vertical highlight & data markers + X-Axis Labels */}
                  {lineGeometry.mappedPoints.map((m, idx) => {
                    const isFocused = activePoint?.point.bucket_key === m.point.bucket_key;
                    const hitWidth = Math.max(
                      28,
                      lineGeometry.plotW / Math.max(1, lineGeometry.mappedPoints.length)
                    );
                    return (
                      <g
                        key={m.point.bucket_key}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredPointIdx(idx)}
                        onClick={() => setHoveredPointIdx(idx)}
                      >
                        {isFocused && (
                          <line
                            x1={m.x}
                            y1={lineGeometry.padTop}
                            x2={m.x}
                            y2={lineGeometry.height - lineGeometry.padBottom}
                            stroke="#D4C9B8"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.omzet && (
                          <circle
                            cx={m.x}
                            cy={m.yOmzet}
                            r={isFocused ? 5 : 3.5}
                            fill="#0d4715"
                            stroke="#FDFBF7"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.expenses && (
                          <circle
                            cx={m.x}
                            cy={m.yExpenses}
                            r={isFocused ? 5 : 3.5}
                            fill="#5c3d28"
                            stroke="#FDFBF7"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.net_margin && (
                          <circle
                            cx={m.x}
                            cy={m.yMargin}
                            r={isFocused ? 5 : 3.5}
                            fill="#ed7a32"
                            stroke="#FDFBF7"
                            strokeWidth={1.5}
                          />
                        )}

                        <text
                          x={m.x}
                          y={lineGeometry.height - 12}
                          textAnchor="middle"
                          className={`font-mono ${
                            isFocused
                              ? 'fill-stone-900 text-[10px] font-semibold'
                              : 'fill-stone-500 text-[10px]'
                          }`}
                        >
                          {m.point.label}
                        </text>

                        {/* Transparent Hit Column */}
                        <rect
                          x={m.x - hitWidth / 2}
                          y={lineGeometry.padTop}
                          width={hitWidth}
                          height={lineGeometry.plotH}
                          fill="transparent"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )}
        </div>

        {/* DONUT 1: KOMPOSISI PENJUALAN PER ITEM */}
        <DonutPieCard
          testId="analytics-pie-card"
          title="Komposisi Penjualan per Item"
          ariaLabel="Komposisi penjualan per item"
          centerLabel="TOTAL ITEM"
          emptyMessage="Belum ada data penjualan item pada filter periode ini."
          isLoading={isLoading}
          items={salesPieItems}
          palette={PIE_PALETTE}
          badgeClassName="bg-amber-100 text-amber-900"
          activeRingClassName="ring-stone-300"
          className="lg:col-span-6"
        />

        {/* DONUT 2: KOMPOSISI PENGELUARAN BELANJA DADAKAN */}
        <DonutPieCard
          testId="analytics-expense-pie-card"
          title="Komposisi Pengeluaran Belanja Dadakan"
          ariaLabel="Komposisi pengeluaran belanja dadakan"
          centerLabel="BELANJA DADAKAN"
          emptyMessage={
            hasExpenseFilter
              ? 'Tidak ada pengeluaran belanja dadakan yang cocok dengan filter.'
              : 'Belum ada pengeluaran belanja dadakan pada periode ini.'
          }
          isLoading={isLoading}
          items={expensePieItems}
          palette={EXPENSE_PIE_PALETTE}
          badgeClassName="bg-coffee-100 text-coffee-900"
          activeRingClassName="ring-stone-300"
          className="lg:col-span-6"
          filterBar={
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex-1 min-w-[150px]">
                <label htmlFor={expenseSearchInputId} className="sr-only">
                  Cari deskripsi pengeluaran
                </label>
                <input
                  id={expenseSearchInputId}
                  data-testid="analytics-expense-search-input"
                  type="search"
                  placeholder="Cari pengeluaran"
                  value={expenseSearchQuery}
                  onChange={(e) => setExpenseSearchQuery(e.target.value)}
                  className="h-9 w-full rounded-lg border border-stone-300 bg-white px-3 text-stone-800 placeholder:text-stone-400"
                />
              </div>
              <div>
                <label htmlFor={expenseCategorySelectId} className="sr-only">
                  Filter kategori belanja dadakan
                </label>
                <select
                  id={expenseCategorySelectId}
                  data-testid="analytics-expense-category-select"
                  value={expenseCategoryFilter}
                  onChange={(e) =>
                    setExpenseCategoryFilter(e.target.value as ExpenseCategory | 'ALL')
                  }
                  className="h-9 rounded-lg border border-stone-300 bg-white px-3 font-medium text-stone-800"
                >
                  <option value="ALL">Semua Kategori</option>
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {EXPENSE_CATEGORY_LABELS[cat] ?? cat}
                    </option>
                  ))}
                </select>
              </div>
              {hasExpenseFilter && (
                <button
                  type="button"
                  data-testid="analytics-expense-filter-reset"
                  onClick={() => {
                    setExpenseCategoryFilter('ALL');
                    setExpenseSearchQuery('');
                  }}
                  className="h-9 rounded-lg border border-stone-300 bg-white px-3 font-medium text-stone-700 hover:bg-stone-100"
                >
                  Reset
                </button>
              )}
            </div>
          }
        />
      </div>
    </section>
  );
};
