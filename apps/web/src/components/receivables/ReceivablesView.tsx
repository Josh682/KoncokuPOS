import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CheckIcon, RefreshIcon } from '../common/Icons';
import { TableSkeletonRows } from '../common/Skeleton';
import {
  formatIndonesianDate,
  formatRupiah,
  type ReceivableFilter,
  type ReceivableListItem,
  type ReceivablesListResponse,
} from '@koncoku/shared';
import { posRepository } from '../../services/posRepository';
import { useAuthStore } from '../../stores/authStore';
import { isAbortError } from '../../utils/async';
import { formatWibTimestamp } from '../../utils/format';
import { ReceivableStatusBadge } from './ReceivableStatusBadge';
import { RecordPaymentModal } from './RecordPaymentModal';
import { ReceivableDetailModal } from './ReceivableDetailModal';

interface ReceivablesViewProps {
  initialData?: ReceivablesListResponse | null;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: ReceivableFilter; label: string }> = [
  { id: 'ALL', label: 'Semua' },
  { id: 'NOT_DUE_YET', label: 'Belum jatuh tempo' },
  { id: 'DUE_SOON', label: 'Jatuh tempo ≤ 7 hari' },
  { id: 'OVERDUE', label: 'Terlambat' },
  { id: 'PAID', label: 'Lunas (riwayat)' },
];

export const ReceivablesView: React.FC<ReceivablesViewProps> = ({ initialData = null }) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoggedIn = Boolean(isAuthenticated || posRepository.getCurrentUser());

  const [data, setData] = useState<ReceivablesListResponse | null>(initialData);
  const [filter, setFilter] = useState<ReceivableFilter>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(initialData === null && isLoggedIn);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [payingItem, setPayingItem] = useState<ReceivableListItem | null>(null);
  const [detailTxId, setDetailTxId] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const skippedInitialFetchRef = useRef(Boolean(initialData && filter === 'ALL' && search === ''));

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadReceivables = useCallback(
    async (
      targetFilter: ReceivableFilter = filter,
      targetSearch: string = debouncedSearch,
      externalSignal?: AbortSignal
    ) => {
      if (!isLoggedIn) return;
      const seq = ++requestSeqRef.current;
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
        } else {
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }

      setLoading(true);
      setError(null);
      try {
        const res = await posRepository.getReceivables(targetFilter, targetSearch, controller.signal);
        if (!isMountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) return;
        setData(res);
      } catch (err: unknown) {
        if (!isMountedRef.current || controller.signal.aborted || isAbortError(err)) return;
        setError((err as Error)?.message || 'Gagal memuat daftar piutang');
      } finally {
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
        }
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [filter, debouncedSearch, isLoggedIn]
  );

  useEffect(() => {
    if (!isLoggedIn) return;
    if (skippedInitialFetchRef.current && filter === 'ALL' && debouncedSearch === '') {
      skippedInitialFetchRef.current = false;
      return;
    }
    const controller = new AbortController();
    void loadReceivables(filter, debouncedSearch, controller.signal);
    return () => controller.abort();
  }, [loadReceivables, filter, debouncedSearch, isLoggedIn]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const summary = data?.summary ?? {
    total_unpaid: 0,
    total_unpaid_count: 0,
    due_this_week: 0,
    due_this_week_count: 0,
    total_overdue: 0,
    total_overdue_count: 0,
  };
  const items = data?.items ?? [];

  return (
    <div data-testid="receivables-view" className="space-y-5">
      {toast && (
        <div
          data-testid="receivables-toast"
          className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-xs"
        >
          <CheckIcon className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 3 Automatic Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          data-testid="summary-total-unpaid"
          className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card"
        >
          <div className="text-xs font-medium text-stone-600">
            Total piutang belum lunas
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatRupiah(summary.total_unpaid)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            {summary.total_unpaid_count} nota aktif
          </div>
        </div>

        <div
          data-testid="summary-due-this-week"
          className="rounded-2xl border border-stone-200 border-l-[3px] border-l-[#d66620] bg-white p-5 shadow-card"
        >
          <div className="text-xs font-medium text-stone-600">
            Jatuh tempo minggu ini
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-stone-900">
            {formatRupiah(summary.due_this_week)}
          </div>
          <div className="mt-1.5 text-xs text-amber-800 font-mono tabular-nums">
            {summary.due_this_week_count} nota jatuh tempo ≤ 7 hari
          </div>
        </div>

        <div
          data-testid="summary-total-overdue"
          className="rounded-2xl border border-stone-200 border-l-[3px] border-l-rose-600 bg-white p-5 shadow-card"
        >
          <div className="text-xs font-medium text-stone-600">
            Total terlambat
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-rose-700">
            {formatRupiah(summary.total_overdue)}
          </div>
          <div className="mt-1.5 text-xs text-rose-600 font-mono tabular-nums">
            {summary.total_overdue_count} nota melewati jatuh tempo
          </div>
        </div>
      </div>

      {/* Filter Pills + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter piutang">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`receivable-filter-${opt.id}`}
                onClick={() => setFilter(opt.id)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-[background-color,color] duration-150 ease-unslop ${
                  active
                    ? 'bg-[#0d4715] text-white shadow-xs'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200/80'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            data-testid="receivable-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pelanggan atau nota"
            className="h-9 w-56 rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400"
          />
          <button
            type="button"
            data-testid="receivable-refresh-button"
            onClick={() => void loadReceivables(filter, search)}
            disabled={loading}
            title="Perbarui piutang"
            aria-label="Perbarui piutang"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-[#FDFBF7] text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop disabled:opacity-50"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Receivables Table (8 required columns + quick Pay action) */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 bg-[#FAF8F4] text-xs font-medium text-stone-600">
              <tr>
                <th className="px-4 py-3 font-medium">Pelanggan</th>
                <th className="px-4 py-3 font-medium">No. Nota</th>
                <th className="px-4 py-3 font-medium">Tanggal Nota</th>
                <th className="px-4 py-3 font-medium">Jatuh Tempo</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Sudah Dibayar</th>
                <th className="px-4 py-3 text-right font-medium">Sisa</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200/60">
              {loading && items.length === 0 ? (
                <TableSkeletonRows rows={5} columns={9} />
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs text-stone-500">
                    {filter === 'PAID'
                      ? 'Belum ada riwayat nota tempo yang lunas.'
                      : 'Tidak ada nota piutang untuk filter ini.'}
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr
                    key={item.transaction_id}
                    data-testid={`receivable-row-${item.invoice_number}`}
                    onClick={() => setDetailTxId(item.transaction_id)}
                    className="cursor-pointer hover:bg-[#FAF8F4] transition-colors duration-150"
                  >
                    <td className="px-4 py-3.5 font-medium text-stone-900">
                      <div>{item.customer_name}</div>
                      {item.customer_phone && (
                        <div className="font-mono text-xs font-normal text-stone-500">
                          {item.customer_phone}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono font-medium text-stone-800">
                      {item.invoice_number}
                    </td>
                    <td className="px-4 py-3.5 text-stone-600 whitespace-nowrap font-mono">
                      {formatWibTimestamp(item.created_at)}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-stone-800 whitespace-nowrap">
                      {item.due_date ? formatIndonesianDate(item.due_date) : 'Belum ditentukan'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-medium tabular-nums text-stone-900 whitespace-nowrap">
                      {formatRupiah(item.total_amount)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-medium tabular-nums text-[#0d4715] whitespace-nowrap">
                      {formatRupiah(item.paid_amount)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-stone-900 whitespace-nowrap">
                      {formatRupiah(item.remaining_amount)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <ReceivableStatusBadge status={item.status_info} />
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      {item.remaining_amount > 0 ? (
                        <button
                          type="button"
                          data-testid={`pay-receivable-${item.invoice_number}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPayingItem(item);
                          }}
                          className="h-8 rounded-lg bg-[#0d4715] px-3 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
                        >
                          Bayar
                        </button>
                      ) : (
                        <span className="text-xs font-medium text-stone-400">Arsip</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Payment Modal */}
      <RecordPaymentModal
        receivable={payingItem}
        onClose={() => setPayingItem(null)}
        onSuccess={async (res) => {
          const paidInvoice = payingItem?.invoice_number;
          setPayingItem(null);
          setToast(
            `Pembayaran ${paidInvoice || ''} berhasil dicatat (${res.status_info.label}).`
          );
          await loadReceivables();
        }}
      />

      {/* Invoice Detail & Payment History Modal */}
      <ReceivableDetailModal
        transactionId={detailTxId}
        onClose={() => setDetailTxId(null)}
        onOpenPayModal={(rec) => {
          setDetailTxId(null);
          setPayingItem(rec);
        }}
        onUpdated={loadReceivables}
      />
    </div>
  );
};
