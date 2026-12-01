import React, { useState, useEffect, useCallback, useRef } from 'react';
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
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-xs"
        >
          ✓ {toast}
        </div>
      )}

      {/* 3 Automatic Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          data-testid="summary-total-unpaid"
          className="rounded-2xl border border-[#DFCFC0] bg-white p-4 shadow-sm"
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C3D28]">
            Total piutang belum lunas
          </div>
          <div className="mt-1.5 text-2xl font-black tabular-nums text-[#2B1B12]">
            {formatRupiah(summary.total_unpaid)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-stone-500">
            {summary.total_unpaid_count} nota aktif
          </div>
        </div>

        <div
          data-testid="summary-due-this-week"
          className="rounded-2xl border border-[#F9CCAC] bg-[#FEF5EE] p-4 shadow-sm"
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#b34f14]">
            Jatuh tempo minggu ini
          </div>
          <div className="mt-1.5 text-2xl font-black tabular-nums text-[#141414]">
            {formatRupiah(summary.due_this_week)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#8f3f12]">
            {summary.due_this_week_count} nota jatuh tempo ≤ 7 hari
          </div>
        </div>

        <div
          data-testid="summary-total-overdue"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm"
        >
          <div className="text-[11px] font-bold uppercase tracking-wider text-red-700">
            Total terlambat
          </div>
          <div className="mt-1.5 text-2xl font-black tabular-nums text-red-800">
            {formatRupiah(summary.total_overdue)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-red-600">
            {summary.total_overdue_count} nota melewati jatuh tempo
          </div>
        </div>
      </div>

      {/* Filter Pills + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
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
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                  active
                    ? 'bg-[#0d4715] text-white shadow-xs'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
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
            placeholder="Cari pelanggan atau no. nota..."
            className="w-56 rounded-xl border border-stone-300 px-3 py-1.5 text-xs text-stone-900 placeholder-stone-400 focus:border-[#0d4715] focus:outline-none"
          />
          <button
            type="button"
            data-testid="receivable-refresh-button"
            onClick={() => void loadReceivables(filter, search)}
            disabled={loading}
            className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            {loading ? 'Memuat...' : 'Perbarui'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* Receivables Table (8 required columns + quick Pay action) */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0d4715] text-white text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">No. Nota</th>
                <th className="px-4 py-3">Tanggal Nota</th>
                <th className="px-4 py-3">Jatuh Tempo</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Sudah Dibayar</th>
                <th className="px-4 py-3 text-right">Sisa</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-xs text-stone-500">
                    {loading
                      ? 'Memuat data piutang...'
                      : filter === 'PAID'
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
                    className="cursor-pointer hover:bg-[#F6F1E7]/60 transition-colors"
                  >
                    <td className="px-4 py-3 font-bold text-stone-900">
                      <div>{item.customer_name}</div>
                      {item.customer_phone && (
                        <div className="font-mono text-[10px] font-normal text-stone-500">
                          {item.customer_phone}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-stone-800">
                      {item.invoice_number}
                    </td>
                    <td className="px-4 py-3 text-stone-600 whitespace-nowrap">
                      {formatWibTimestamp(item.created_at)}
                    </td>
                    <td className="px-4 py-3 font-medium text-stone-800 whitespace-nowrap">
                      {item.due_date ? formatIndonesianDate(item.due_date) : 'Belum ditentukan'}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-stone-900 whitespace-nowrap">
                      {formatRupiah(item.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatRupiah(item.paid_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-black tabular-nums text-[#2B1B12] whitespace-nowrap">
                      {formatRupiah(item.remaining_amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <ReceivableStatusBadge status={item.status_info} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {item.remaining_amount > 0 ? (
                        <button
                          type="button"
                          data-testid={`pay-receivable-${item.invoice_number}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPayingItem(item);
                          }}
                          className="rounded-xl bg-[#0d4715] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-[#0a3810] active:scale-95 transition-all"
                        >
                          Bayar
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-stone-400">Arsip</span>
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
