import React from 'react';
import {
  type AdminAnalyticsResponse,
  type AdminReportSummary,
  type AnalyticsFilterQuery,
  type AnalyticsPeriod,
  type PaymentMethod,
  type ProductEntity,
  formatRupiah,
} from '@koncoku/shared';
import { AnalyticsChartsPanel } from './AnalyticsChartsPanel';
import { RawExportPanel } from './RawExportPanel';

function formatPeriodDeltaBadge(
  current: number,
  previous: number | undefined,
  invertPolarity = false
): { text: string; className: string } | null {
  if (previous === undefined) return null;
  if (previous === 0 && current === 0) {
    return {
      text: '0% vs periode lalu',
      className: 'bg-stone-100 text-stone-600',
    };
  }
  if (previous === 0) {
    const positive = current > 0;
    const favorable = invertPolarity ? !positive : positive;
    return {
      text: positive ? '↑ Baru vs periode lalu' : '↓ Turun vs periode lalu',
      className: favorable
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-rose-100 text-rose-800',
    };
  }

  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  const arrow = rounded > 0 ? '↑ +' : rounded < 0 ? '↓ ' : '';
  const formattedPct = `${arrow}${rounded.toFixed(1).replace(/\.0$/, '').replace('.', ',')}%`;
  const favorable = invertPolarity ? rounded <= 0 : rounded >= 0;

  return {
    text: `${formattedPct} vs periode lalu`,
    className:
      rounded === 0
        ? 'bg-stone-100 text-stone-600'
        : favorable
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-rose-100 text-rose-800',
  };
}

export interface ReportsAnalyticsTabProps {
  summary: AdminReportSummary | null;
  analytics: AdminAnalyticsResponse | null;
  analyticsFilters: AnalyticsFilterQuery;
  products: ProductEntity[];
  activeDatePreset: AnalyticsPeriod | 'CUSTOM';
  fromDate: string;
  toDate: string;
  selectedPaymentMethod: PaymentMethod | 'ALL';
  isReportsLoading: boolean;
  isAnalyticsLoading: boolean;
  analyticsError: string | null;
  onSelectDatePreset: (preset: AnalyticsPeriod) => void;
  onChangeFromDate: (value: string) => void;
  onChangeToDate: (value: string) => void;
  onApplyFilter: () => void;
  onChangeAnalyticsFilters: (next: AnalyticsFilterQuery) => void;
  onTogglePaymentMethodFilter: (method: PaymentMethod) => void;
  onClearPaymentMethod: () => void;
}

export const ReportsAnalyticsTab: React.FC<ReportsAnalyticsTabProps> = ({
  summary,
  analytics,
  analyticsFilters,
  products,
  activeDatePreset,
  fromDate,
  toDate,
  selectedPaymentMethod,
  isReportsLoading,
  isAnalyticsLoading,
  analyticsError,
  onSelectDatePreset,
  onChangeFromDate,
  onChangeToDate,
  onApplyFilter,
  onChangeAnalyticsFilters,
  onTogglePaymentMethodFilter,
  onClearPaymentMethod,
}) => {
  const totalOmzet = summary?.total_omzet || 0;
  const totalCost = summary?.total_cost || 0;
  const grossProfit = summary?.gross_profit || 0;
  const totalExpenses = summary?.total_expenses || 0;
  const totalCombinedOutflow = totalCost + totalExpenses;
  const netMarginValue = summary?.net_margin ?? grossProfit - totalExpenses;
  const grossMarginPct = totalOmzet > 0 ? Math.round((grossProfit / totalOmzet) * 100) : 0;
  const netMarginPct = totalOmzet > 0 ? Math.round((netMarginValue / totalOmzet) * 100) : 0;

  const prev = summary?.previous_period;
  const omzetDelta = formatPeriodDeltaBadge(totalOmzet, prev?.total_omzet);
  const outflowDelta = formatPeriodDeltaBadge(
    totalCombinedOutflow,
    prev ? prev.total_cost + prev.total_expenses : undefined,
    true
  );
  const netMarginDelta = formatPeriodDeltaBadge(netMarginValue, prev?.net_margin);

  const voidCount = summary?.total_void_transactions || 0;
  const voidAmount = summary?.total_void_amount || 0;

  return (
    <div
      id="owner-panel-reports"
      role="tabpanel"
      aria-labelledby="owner-tab-reports"
      className="space-y-6"
      data-testid="owner-reports-section"
    >
      {/* Unified Global Filter Bar (Controls KPIs, Payment Breakdown, & Analytics Charts) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          {/* Period Quick Presets */}
          <div
            role="group"
            aria-label="Preset periode laporan"
            className="flex items-center rounded-xl border border-stone-200 bg-stone-100 p-0.5 text-xs font-bold"
          >
            {(
              [
                { id: 'WEEKLY', label: '7 Hari' },
                { id: 'MONTHLY', label: '28 Hari' },
                { id: 'YEARLY', label: '12 Bulan' },
              ] as const
            ).map((preset) => {
              const active = activeDatePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`global-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => onSelectDatePreset(preset.id)}
                  className={`rounded-lg px-2.5 py-1 transition-all ${
                    active
                      ? 'bg-[#0d4715] text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-stone-600 uppercase tracking-wider">
              Rentang:
            </span>
            <input
              type="date"
              aria-label="Tanggal mulai laporan"
              value={fromDate}
              onChange={(e) => onChangeFromDate(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
            <span className="text-xs text-stone-400">s/d</span>
            <input
              type="date"
              aria-label="Tanggal akhir laporan"
              value={toDate}
              onChange={(e) => onChangeToDate(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
            <button
              type="button"
              onClick={onApplyFilter}
              disabled={isReportsLoading}
              className="rounded-xl bg-stone-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-stone-800 transition-all disabled:opacity-50"
            >
              {isReportsLoading ? 'Memuat...' : 'Terapkan Filter'}
            </button>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center">
          <RawExportPanel fromDate={fromDate} toDate={toDate} />
        </div>
      </div>

      {/* Hero Financial Summary Row (Omzet -> Pengeluaran Total -> Hero Net Margin) */}
      <div className="space-y-4">
        {/* Primary 3-Card Bento Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          {/* 1. Total Omzet Kotor */}
          <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-stone-600 uppercase tracking-wider">
                <span>Total Omzet Kotor</span>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-stone-700 text-[10px] font-mono">
                  {summary?.total_transactions || 0} Trx
                </span>
              </div>
              <div className="mt-3 text-2xl font-black text-stone-900 tabular-nums">
                {formatRupiah(totalOmzet)}
              </div>
            </div>
            {omzetDelta && (
              <div className="mt-3 flex justify-end">
                <span
                  data-testid="omzet-period-delta"
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${omzetDelta.className}`}
                >
                  {omzetDelta.text}
                </span>
              </div>
            )}
          </div>

          {/* 2. Total Pengeluaran (HPP + Belanja Mendadak) */}
          <div className="rounded-3xl border border-rose-200/80 bg-white p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-stone-700 uppercase tracking-wider">
                <span>Total Pengeluaran</span>
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 text-[10px] font-mono">
                  HPP + Mendadak
                </span>
              </div>
              <div className="mt-3 text-2xl font-black text-rose-700 tabular-nums">
                {formatRupiah(totalCombinedOutflow)}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-lg bg-stone-100 px-2 py-1 font-medium text-stone-700 tabular-nums">
                  Total HPP (Modal):{' '}
                  <strong className="font-mono text-stone-900">{formatRupiah(totalCost)}</strong>
                </span>
                <span className="rounded-lg bg-amber-50 border border-amber-200/70 px-2 py-1 font-medium text-amber-900 tabular-nums">
                  Belanja Mendadak (Expenses):{' '}
                  <strong className="font-mono">{formatRupiah(totalExpenses)}</strong>
                </span>
              </div>
            </div>
            {outflowDelta && (
              <div className="mt-3 flex justify-end">
                <span
                  data-testid="outflow-period-delta"
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${outflowDelta.className}`}
                >
                  {outflowDelta.text}
                </span>
              </div>
            )}
          </div>

          {/* 3. HERO CARD: Net Margin (Laba Bersih) */}
          <div
            data-testid="hero-net-margin-card"
            className={`rounded-3xl border-2 p-5 shadow-md flex flex-col justify-between ${
              netMarginValue >= 0
                ? 'border-emerald-500 bg-gradient-to-br from-emerald-50 via-emerald-50/60 to-white'
                : 'border-rose-400 bg-gradient-to-br from-rose-50 via-rose-50/60 to-white'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs font-black uppercase tracking-wider">
                <span className={netMarginValue >= 0 ? 'text-emerald-900' : 'text-rose-900'}>
                  Net Margin (Laba Bersih)
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono font-bold ${
                    netMarginValue >= 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}
                >
                  {netMarginPct}% Margin
                </span>
              </div>
              <div
                className={`mt-3 text-3xl font-black tracking-tight tabular-nums ${
                  netMarginValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatRupiah(netMarginValue)}
              </div>
            </div>
            {netMarginDelta && (
              <div className="mt-3 flex justify-end">
                <span
                  data-testid="net-margin-period-delta"
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${netMarginDelta.className}`}
                >
                  {netMarginDelta.text}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Equation-Driven Profit Waterfall + Compact Void Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs text-xs">
          <div
            data-testid="profit-waterfall-equation"
            className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-stone-700 tabular-nums"
          >
            <span className="rounded-lg bg-stone-100 px-2.5 py-1">
              Omzet Kotor <strong className="text-stone-900">{formatRupiah(totalOmzet)}</strong>
            </span>
            <span className="font-black text-stone-400">−</span>
            <span className="rounded-lg bg-stone-100 px-2.5 py-1">
              HPP <strong className="text-stone-900">{formatRupiah(totalCost)}</strong>
            </span>
            <span className="font-black text-stone-400">=</span>
            <span className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-emerald-900">
              Laba Kotor (Margin) <strong>{formatRupiah(grossProfit)}</strong> ({grossMarginPct}%)
            </span>
            <span className="font-black text-stone-400">−</span>
            <span className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 text-amber-900">
              Belanja Mendadak <strong>{formatRupiah(totalExpenses)}</strong>
            </span>
            <span className="font-black text-stone-400">=</span>
            <span
              className={`rounded-lg px-2.5 py-1 font-bold ${
                netMarginValue >= 0 ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
              }`}
            >
              Net Margin {formatRupiah(netMarginValue)}
            </span>
          </div>

          {/* Compact Void Audit Pill / Alert */}
          <div
            data-testid="void-audit-badge"
            className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-semibold tabular-nums ${
              voidCount > 0
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-stone-200 bg-stone-50 text-stone-600'
            }`}
          >
            <span>{voidCount > 0 ? '⚠️' : '✓'}</span>
            <span>
              Struk Dibatalkan (Void): <strong className="font-mono">{voidCount} Struk</strong> •
              Nilai: <strong className="font-mono">{formatRupiah(voidAmount)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Payment Method Breakdown (Click to Cross-Filter Charts) */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
            Rincian Per Metode Pembayaran
          </h2>
          {selectedPaymentMethod !== 'ALL' && (
            <button
              type="button"
              onClick={onClearPaymentMethod}
              className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
            >
              Tampilkan Semua Metode ×
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4">
          {(
            [
              {
                method: 'CASH' as const,
                label: '💵 TUNAI (CASH)',
                data: summary?.payment_breakdown.CASH,
              },
              {
                method: 'QRIS' as const,
                label: '📱 QRIS',
                data: summary?.payment_breakdown.QRIS,
              },
              {
                method: 'TRANSFER' as const,
                label: '🏦 TRANSFER BANK',
                data: summary?.payment_breakdown.TRANSFER,
              },
              {
                method: 'TEMPO' as const,
                label: '🕒 TEMPO (PIUTANG)',
                data: summary?.payment_breakdown.TEMPO,
              },
            ] as const
          ).map((pm) => {
            const isActive = selectedPaymentMethod === pm.method;
            const totalMethod = pm.data?.total || 0;
            const sharePct =
              summary?.total_omzet && summary.total_omzet > 0
                ? Math.round((totalMethod / summary.total_omzet) * 100)
                : 0;

            return (
              <button
                key={pm.method}
                type="button"
                data-testid={`payment-filter-${pm.method}`}
                aria-pressed={isActive}
                onClick={() => onTogglePaymentMethodFilter(pm.method)}
                className={`rounded-2xl border p-4 text-left transition-all ${
                  isActive
                    ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/40 shadow-sm'
                    : 'border-stone-200 bg-stone-50 hover:border-stone-300 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-700">{pm.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold font-mono ${
                      isActive ? 'bg-amber-600 text-white' : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {pm.data?.count || 0} Trx • {sharePct}%
                  </span>
                </div>
                <div className="mt-2 text-xl font-black text-stone-900 tabular-nums">
                  {formatRupiah(totalMethod)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Visual Analytics (Synced to Global Date Range & Cross-Filters) */}
      <AnalyticsChartsPanel
        analytics={analytics}
        filters={analyticsFilters}
        products={products}
        isLoading={isAnalyticsLoading}
        error={analyticsError}
        onChangeFilters={onChangeAnalyticsFilters}
        paymentMethod={selectedPaymentMethod}
        onClearPaymentMethod={onClearPaymentMethod}
        dateRangeLabel={`${fromDate} s/d ${toDate}`}
      />
    </div>
  );
};
