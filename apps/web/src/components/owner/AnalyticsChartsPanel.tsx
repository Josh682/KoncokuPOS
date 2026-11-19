import React, { useId, useMemo, useState } from 'react';
import {
  ANALYTICS_PERIODS,
  PRODUCT_CATEGORIES,
  type AdminAnalyticsResponse,
  type AnalyticsFilterQuery,
  type AnalyticsPeriod,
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
}

const PERIOD_LABELS: Record<AnalyticsPeriod, { label: string; xHint: string }> = {
  WEEKLY: { label: 'Mingguan', xHint: '1 titik = 1 hari (7 hari)' },
  MONTHLY: { label: 'Bulanan', xHint: '1 titik = 1 minggu (4 minggu)' },
  YEARLY: { label: 'Tahunan', xHint: '1 titik = 1 bulan (12 bulan)' },
};

const PIE_PALETTE = [
  '#d97706', // amber-600
  '#059669', // emerald-600
  '#2563eb', // blue-600
  '#e11d48', // rose-600
  '#7c3aed', // violet-600
  '#0891b2', // cyan-600
  '#ea580c', // orange-600
  '#0d9488', // teal-600
  '#4f46e5', // indigo-600
  '#65a30d', // lime-600
] as const;

const EXPENSE_PIE_PALETTE = [
  '#e11d48', // rose-600
  '#ea580c', // orange-600
  '#d97706', // amber-600
  '#9333ea', // purple-600
  '#0891b2', // cyan-600
  '#be123c', // rose-700
  '#c2410c', // orange-700
  '#4f46e5', // indigo-600
] as const;

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  OPERATIONAL: 'Operasional',
  SUPPLIES: 'Bahan & Supplies',
  OTHER: 'Lainnya',
};

interface DonutPieItem {
  key: string;
  label: string;
  meta: string;
  amount: number;
  countText: string;
  percentage: number;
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
}

function formatCompactIdr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(1).replace('.', ',')} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)} rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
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
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const pieData = useMemo(() => {
    const totalAmount = items.reduce((acc, s) => acc + s.amount, 0);
    let angleCursor = 0;

    const computed = items.map((item, idx) => {
      const share = totalAmount > 0 ? item.amount / totalAmount : 0;
      const sweep = share * 360;
      const startDeg = angleCursor;
      const endDeg = angleCursor + sweep;
      angleCursor = endDeg;
      return {
        item,
        color: palette[idx % palette.length]!,
        startDeg,
        endDeg,
      };
    });

    return { computed, totalAmount };
  }, [items, palette]);

  const activeSlice =
    hoveredIdx !== null && pieData.computed[hoveredIdx]
      ? pieData.computed[hoveredIdx]
      : pieData.computed[0] ?? null;

  return (
    <div
      data-testid={testId}
      className={`${className} rounded-2xl border border-stone-200 bg-stone-50/60 p-4 owner-panel-containment`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-black text-stone-900 uppercase tracking-wider">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-stone-500">{subtitle}</p>}
        </div>
        {isLoading && (
          <span className="shrink-0 text-[11px] font-semibold text-amber-700">Memuat...</span>
        )}
      </div>

      {pieData.computed.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-center text-xs text-stone-500">
          {emptyMessage}
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <svg role="img" aria-label={ariaLabel} viewBox="0 0 220 220" className="h-48 w-48 shrink-0">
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
                pieData.computed.map(({ item, color, startDeg, endDeg }, idx) => {
                  const isActive = activeSlice?.item.key === item.key;
                  return (
                    <path
                      key={item.key}
                      d={buildArcSectorPath(110, 110, isActive ? 94 : 90, 52, startDeg, endDeg)}
                      fill={color}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                      className="cursor-pointer transition-all"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onClick={() => setHoveredIdx(idx)}
                    >
                      <title>
                        {item.label}: {formatRupiah(item.amount)} ({item.percentage}%)
                      </title>
                    </path>
                  );
                })
              )}
              <text x={110} y={104} textAnchor="middle" className="fill-stone-500 text-[9px] font-bold">
                {centerLabel}
              </text>
              <text
                x={110}
                y={122}
                textAnchor="middle"
                className="fill-stone-900 text-[12px] font-black font-mono"
              >
                {formatCompactIdr(pieData.totalAmount)}
              </text>
            </svg>

            {activeSlice && (
              <div className="flex-1 w-full rounded-2xl border border-stone-200 bg-white p-3 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: activeSlice.color }}
                  />
                  <span className="font-black text-stone-900 truncate">
                    {activeSlice.item.label}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-stone-500">
                  {activeSlice.item.meta}
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-sm font-black text-stone-900">
                    {formatRupiah(activeSlice.item.amount)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${badgeClassName}`}
                  >
                    {activeSlice.item.percentage}%
                  </span>
                </div>
              </div>
            )}
          </div>

          <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {pieData.computed.map(({ item, color }, idx) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => setHoveredIdx(idx)}
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                    activeSlice?.item.key === item.key
                      ? `bg-white ring-1 ${activeRingClassName} shadow-2xs`
                      : 'hover:bg-white/70'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate font-semibold text-stone-800">{item.label}</span>
                  </span>
                  <span className="shrink-0 pl-2 font-mono text-[11px] font-bold text-stone-700">
                    {item.countText} • {item.percentage}%
                  </span>
                </button>
              </li>
            ))}
          </ul>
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
}) => {
  const categorySelectId = useId();
  const itemSelectId = useId();
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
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
      label: slice.item_name,
      meta: `SKU: ${slice.sku} • Terjual: ${slice.total_qty}`,
      amount: slice.sales_amount,
      countText: `${slice.total_qty}x`,
      percentage: slice.percentage,
    }));
  }, [analytics?.pie_chart]);

  const expensePieItems = useMemo<DonutPieItem[]>(() => {
    return (analytics?.expenses_pie_chart ?? []).map((slice) => ({
      key: slice.key,
      label: slice.description,
      meta: `Kategori: ${EXPENSE_CATEGORY_LABELS[slice.category] ?? slice.category} • Frekuensi: ${slice.count}x`,
      amount: slice.total_amount,
      countText: `${slice.count}x`,
      percentage: slice.percentage,
    }));
  }, [analytics?.expenses_pie_chart]);

  // Line Chart Geometry (720x280 viewBox)
  const lineGeometry = useMemo(() => {
    const points = analytics?.line_chart ?? [];
    const padLeft = 74;
    const padRight = 24;
    const padTop = 20;
    const padBottom = 38;
    const width = 720;
    const height = 280;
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
    const span = Math.max(1000, rawMax - rawMin);
    const minY = rawMin < 0 ? rawMin - Math.round(span * 0.1) : 0;
    const maxY = rawMax + Math.round(span * 0.12);
    const totalRange = Math.max(1, maxY - minY);

    const toY = (val: number) => padTop + ((maxY - val) / totalRange) * plotH;
    const toX = (idx: number) =>
      points.length <= 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const ratio = i / 4;
      const value = Math.round(minY + (1 - ratio) * totalRange);
      return {
        value,
        y: padTop + ratio * plotH,
        label: formatCompactIdr(value),
      };
    });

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

  const isUnfiltered = filters.category === 'ALL' && filters.product_id === 'ALL';

  return (
    <section
      data-testid="analytics-charts-section"
      className="space-y-4 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm"
    >
      {/* Unified Filter Bar (Applies synchronously to Pie + Line Charts) */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-100 pb-4">
        <div>
          <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
            Dashboard Analitik Penjualan &amp; Keuangan
          </h2>
          <p className="mt-0.5 text-xs text-stone-600">
            Filter periode, kategori, dan item langsung memperbarui Pie Chart &amp; Line Chart
            serentak. ({PERIOD_LABELS[filters.period ?? 'WEEKLY'].xHint})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* Period Segmented Switcher */}
          <div
            role="group"
            aria-label="Filter periode grafik"
            className="flex items-center rounded-xl border border-stone-200 bg-stone-100 p-1"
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
                  className={`rounded-lg px-3 py-1.5 font-bold transition-all ${
                    active
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {PERIOD_LABELS[p].label}
                </button>
              );
            })}
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1.5">
            <label htmlFor={categorySelectId} className="font-bold text-stone-600 uppercase">
              Kategori:
            </label>
            <select
              id={categorySelectId}
              data-testid="analytics-category-select"
              value={filters.category}
              onChange={(e) => handleCategoryChange(e.target.value as ProductCategory | 'ALL')}
              className="rounded-xl border border-stone-300 px-3 py-1.5 font-medium text-stone-800"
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
          <div className="flex items-center gap-1.5">
            <label htmlFor={itemSelectId} className="font-bold text-stone-600 uppercase">
              Item:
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
              className="max-w-[200px] rounded-xl border border-stone-300 px-3 py-1.5 font-medium text-stone-800"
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

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
        >
          {error}
        </div>
      )}

      {/* Totals Strip for Active Graph Filter */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5">
            <div className="font-bold text-emerald-800 uppercase text-[10px]">
              Omzet Periode
            </div>
            <div className="mt-0.5 font-mono text-sm font-black text-emerald-700">
              {formatRupiah(analytics.totals.omzet)}
            </div>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-2.5">
            <div className="font-bold text-rose-800 uppercase text-[10px]">
              Total Pengeluaran ({isUnfiltered ? 'HPP + Mendadak' : 'HPP Item'})
            </div>
            <div className="mt-0.5 font-mono text-sm font-black text-rose-700">
              {formatRupiah(analytics.totals.expenses)}
            </div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-2.5">
            <div className="font-bold text-amber-900 uppercase text-[10px]">
              Net Margin Periode
            </div>
            <div
              className={`mt-0.5 font-mono text-sm font-black ${
                analytics.totals.net_margin < 0 ? 'text-rose-700' : 'text-amber-800'
              }`}
            >
              {formatRupiah(analytics.totals.net_margin)}
            </div>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5">
            <div className="font-bold text-stone-600 uppercase text-[10px]">
              Variasi Item Terjual
            </div>
            <div className="mt-0.5 font-mono text-sm font-black text-stone-900">
              {analytics.pie_chart.length} Item
            </div>
          </div>
        </div>
      )}

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* PIE CHART 1: PENJUALAN PER ITEM */}
        <DonutPieCard
          testId="analytics-pie-card"
          title="Pie Chart — Penjualan Per Item"
          subtitle="Proporsi omzet bersih item pada filter aktif."
          ariaLabel="Diagram Pie penjualan per item"
          centerLabel="TOTAL ITEM"
          emptyMessage="Belum ada data penjualan item pada filter periode ini."
          isLoading={isLoading}
          items={salesPieItems}
          palette={PIE_PALETTE}
          badgeClassName="bg-amber-100 text-amber-900"
          activeRingClassName="ring-amber-400"
          className="lg:col-span-6"
        />

        {/* PIE CHART 2: PENGELUARAN BELANJA DADAKAN */}
        <DonutPieCard
          testId="analytics-expense-pie-card"
          title="Pie Chart — Pengeluaran Belanja Dadakan"
          subtitle="Khusus belanja mendadak (expenses) pada periode terpilih — tidak termasuk HPP."
          ariaLabel="Diagram Pie pengeluaran belanja dadakan"
          centerLabel="BELANJA DADAKAN"
          emptyMessage="Belum ada pengeluaran belanja dadakan pada periode ini."
          isLoading={isLoading}
          items={expensePieItems}
          palette={EXPENSE_PIE_PALETTE}
          badgeClassName="bg-rose-100 text-rose-900"
          activeRingClassName="ring-rose-400"
          className="lg:col-span-6"
        />

        {/* MULTI-LINE CHART CARD (Omzet, Pengeluaran, Net Margin) */}
        <div
          data-testid="analytics-line-card"
          className="lg:col-span-12 rounded-2xl border border-stone-200 bg-stone-50/60 p-4 owner-panel-containment"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black text-stone-900 uppercase tracking-wider">
                Grafik Garis — Omzet, Pengeluaran &amp; Net Margin (Rp)
              </h3>
              <p className="text-[11px] text-stone-500">
                Sumbu Y: Nominal (Rp) • Sumbu X: {PERIOD_LABELS[filters.period ?? 'WEEKLY'].xHint}
              </p>
            </div>

            {/* Interactive Series Toggles */}
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <button
                type="button"
                aria-pressed={visibleSeries.omzet}
                onClick={() => setVisibleSeries((s) => ({ ...s, omzet: !s.omzet }))}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-all ${
                  visibleSeries.omzet
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-stone-200 bg-white text-stone-400'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                <span>Omzet</span>
              </button>
              <button
                type="button"
                aria-pressed={visibleSeries.expenses}
                onClick={() => setVisibleSeries((s) => ({ ...s, expenses: !s.expenses }))}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-all ${
                  visibleSeries.expenses
                    ? 'border-rose-300 bg-rose-50 text-rose-800'
                    : 'border-stone-200 bg-white text-stone-400'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-rose-600" />
                <span>Pengeluaran</span>
              </button>
              <button
                type="button"
                aria-pressed={visibleSeries.net_margin}
                onClick={() => setVisibleSeries((s) => ({ ...s, net_margin: !s.net_margin }))}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-all ${
                  visibleSeries.net_margin
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-stone-200 bg-white text-stone-400'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-amber-600" />
                <span>Net Margin</span>
              </button>
            </div>
          </div>

          {lineGeometry.mappedPoints.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-stone-500">
              Belum ada titik waktu analitik.
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {/* Active Point Readout Bar */}
              {activePoint && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs">
                  <span className="font-mono font-black text-stone-800">
                    📅 {activePoint.point.label}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-bold">
                    <span className="text-emerald-700">
                      Omzet: {formatRupiah(activePoint.point.omzet)}
                    </span>
                    <span className="text-rose-700">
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
                  aria-label="Grafik garis Omzet, Pengeluaran, dan Net Margin dalam Rupiah"
                  viewBox={`0 0 ${lineGeometry.width} ${lineGeometry.height}`}
                  className="w-full min-w-[540px] h-auto"
                >
                  {/* Y-axis Horizontal Gridlines & Labels */}
                  {lineGeometry.ticks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={lineGeometry.padLeft}
                        y1={tick.y}
                        x2={lineGeometry.width - 24}
                        y2={tick.y}
                        stroke="#e7e5e4"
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
                      stroke="#78716c"
                      strokeWidth={1}
                    />
                  )}

                  {/* Curves */}
                  {visibleSeries.omzet && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#059669"
                      strokeWidth={2.75}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={lineGeometry.omzetPolyline}
                    />
                  )}
                  {visibleSeries.expenses && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#e11d48"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={lineGeometry.expensesPolyline}
                    />
                  )}
                  {visibleSeries.net_margin && lineGeometry.mappedPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#d97706"
                      strokeWidth={2.5}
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
                            stroke="#d6d3d1"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.omzet && (
                          <circle
                            cx={m.x}
                            cy={m.yOmzet}
                            r={isFocused ? 5 : 3.5}
                            fill="#059669"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.expenses && (
                          <circle
                            cx={m.x}
                            cy={m.yExpenses}
                            r={isFocused ? 5 : 3.5}
                            fill="#e11d48"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        )}
                        {visibleSeries.net_margin && (
                          <circle
                            cx={m.x}
                            cy={m.yMargin}
                            r={isFocused ? 5 : 3.5}
                            fill="#d97706"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        )}

                        <text
                          x={m.x}
                          y={lineGeometry.height - 14}
                          textAnchor="middle"
                          className={`font-mono ${
                            isFocused
                              ? 'fill-stone-900 text-[10px] font-bold'
                              : 'fill-stone-500 text-[9px]'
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
      </div>
    </section>
  );
};
