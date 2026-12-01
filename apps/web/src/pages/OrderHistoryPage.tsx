import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  type TransactionListItem,
  formatRupiah,
  calculateOrderDurationMinutes,
} from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { isAbortError } from '../utils/async';
import {
  dateStrToWibStartMs,
  formatWibTime,
  formatWibTimestamp,
  getWibMonthStartMs,
  todayWibDateStr,
} from '../utils/format';
import { navigateTo } from '../utils/navigation';
import { BrandLogo } from '../components/common/BrandLogo';
import {
  BanknoteIcon,
  CheckIcon,
  ClockIcon,
  HourglassIcon,
  RefreshIcon,
  XIcon,
} from '../components/common/Icons';
import { TableSkeletonRows } from '../components/common/Skeleton';
import { LoginModal } from '../components/pos/LoginModal';
import { RequestVoidModal } from '../components/pos/RequestVoidModal';
import { WaitingVoidApprovalModal } from '../components/pos/WaitingVoidApprovalModal';

type DateFilterType = 'ALL' | 'TODAY' | '7DAYS' | 'THIS_MONTH';
type StatusFilterType = 'ALL' | 'PROCESSING' | 'COMPLETED' | 'VOIDED';

export interface OrderHistoryPageProps {
  initialTransactions?: TransactionListItem[];
}

export const OrderHistoryPage: React.FC<OrderHistoryPageProps> = ({
  initialTransactions = [],
}) => {
  const storeUser = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = storeUser || posRepository.getCurrentUser();
  const isLoggedIn = Boolean(isAuthenticated || posRepository.getCurrentUser());

  const [transactions, setTransactions] = useState<TransactionListItem[]>(initialTransactions);
  const [loading, setLoading] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  // Filters for Main Audit Log
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterType>('TODAY');
  const [statusFilter, setStatusFilter] = useState<StatusFilterType>('ALL');

  // Void modals state
  const [selectedTxForVoid, setSelectedTxForVoid] = useState<TransactionListItem | null>(null);
  const [activeWaitingVoid, setActiveWaitingVoid] = useState<{
    voidRequestId: string;
    invoiceNumber: string;
    expiresAt: number;
  } | null>(null);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isMountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const activeLoadControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeLoadControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!successToast) return;
    const timer = setTimeout(() => setSuccessToast(null), 4000);
    return () => clearTimeout(timer);
  }, [successToast]);

  const loadTransactions = useCallback(async (externalSignal?: AbortSignal) => {
    const seq = ++loadSeqRef.current;
    activeLoadControllerRef.current?.abort();
    const controller = new AbortController();
    activeLoadControllerRef.current = controller;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    setLoading(true);
    try {
      const items = await posRepository.getTransactions(100, controller.signal);
      if (!isMountedRef.current || controller.signal.aborted || seq !== loadSeqRef.current) return;
      setTransactions(items);
    } catch (err) {
      if (!isMountedRef.current || controller.signal.aborted || isAbortError(err)) return;
      setErrorToast((err as Error)?.message || 'Gagal memuat riwayat transaksi');
    } finally {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
      if (activeLoadControllerRef.current === controller) {
        activeLoadControllerRef.current = null;
      }
      if (isMountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadTransactions(controller.signal);

    // Pause background polling while cashier is submitting or waiting on Void modals
    if (selectedTxForVoid || activeWaitingVoid) {
      return () => {
        controller.abort();
      };
    }

    const interval = setInterval(() => {
      void loadTransactions(controller.signal);
    }, 10000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [loadTransactions, selectedTxForVoid, activeWaitingVoid]);

  // Handle Mark Order as Completed / Selesai
  useEffect(() => {
    const pendingExpiries = transactions
      .filter((tx) => tx.status === 'VOID_PENDING' && typeof tx.void_expires_at === 'number')
      .map((tx) => tx.void_expires_at as number)
      .filter((exp) => exp > Date.now());
    if (pendingExpiries.length === 0) return;

    const nextExpiry = Math.min(...pendingExpiries);
    const delayMs = Math.max(50, nextExpiry - Date.now() + 100);
    const timer = setTimeout(() => {
      setNowMs(Date.now());
      void loadTransactions();
    }, delayMs);

    return () => clearTimeout(timer);
  }, [transactions, loadTransactions]);

  const handleCompleteOrder = async (tx: TransactionListItem) => {
    if (completingId) return;
    setCompletingId(tx.id);
    setErrorToast(null);
    try {
      const res = await posRepository.completeOrder(tx.id);
      if (!isMountedRef.current) return;
      setSuccessToast(
        `Pesanan ${tx.invoice_number} selesai diserahkan ke customer (${res.duration_minutes} menit)!`
      );
      await loadTransactions();
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorToast((err as Error)?.message || 'Gagal menyelesaikan pesanan');
    } finally {
      if (isMountedRef.current) {
        setCompletingId(null);
      }
    }
  };

  // 1. Antrean Pesanan Sedang Diproses (order_status === 'PROCESSING' and not VOIDED)
  const processingOrders = useMemo(() => {
    return transactions.filter(
      (tx) => tx.order_status === 'PROCESSING' && tx.status !== 'VOIDED'
    );
  }, [transactions]);

  // 2. Log Riwayat Utama (Semua transaksi sesuai filter)
  const completedAuditLog = useMemo(() => {
    const startOfToday = dateStrToWibStartMs(todayWibDateStr())!;
    const sevenDaysAgo = startOfToday - 6 * 86_400_000;
    const startOfMonth = getWibMonthStartMs();

    return transactions.filter((tx) => {
      // Status Filter
      if (statusFilter === 'COMPLETED' && (tx.order_status !== 'COMPLETED' || tx.status === 'VOIDED')) return false;
      if (statusFilter === 'PROCESSING' && (tx.order_status !== 'PROCESSING' || tx.status === 'VOIDED')) return false;
      if (statusFilter === 'VOIDED' && tx.status !== 'VOIDED') return false;

      // Date Filter
      if (dateFilter === 'TODAY' && tx.created_at < startOfToday) return false;
      if (dateFilter === '7DAYS' && tx.created_at < sevenDaysAgo) return false;
      if (dateFilter === 'THIS_MONTH' && tx.created_at < startOfMonth) return false;

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchInvoice = tx.invoice_number.toLowerCase().includes(q);
        const matchCustomer =
          tx.customer_name_snapshot?.toLowerCase().includes(q) ||
          tx.customer_phone_snapshot?.includes(q);
        const matchItems = tx.items_summary?.toLowerCase().includes(q);
        if (!matchInvoice && !matchCustomer && !matchItems) return false;
      }

      return true;
    });
  }, [transactions, dateFilter, statusFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const fulfilled = transactions.filter((t) => t.order_status === 'COMPLETED' && t.status !== 'VOIDED');
    const totalOmzet = fulfilled.reduce((sum, t) => sum + t.total_amount, 0);

    const durations = fulfilled
      .filter((t) => t.order_completed_at && t.order_completed_at >= t.created_at)
      .map((t) => calculateOrderDurationMinutes(t.created_at, t.order_completed_at));

    const avgMinutes =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 0;

    return {
      activeCount: processingOrders.length,
      completedCount: fulfilled.length,
      totalOmzet,
      avgMinutes,
    };
  }, [transactions, processingOrders]);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#F7F4EE] font-sans text-stone-900 select-none">
      <a href="#history-main" className="skip-link">
        Lewati ke konten utama
      </a>
      {!isLoggedIn && <LoginModal />}
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-xl animate-in fade-in slide-in-from-top-4">
          <CheckIcon className="h-4 w-4 shrink-0" />
          <span>{successToast}</span>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="ml-2 rounded-full p-1 hover:bg-emerald-700"
            aria-label="Tutup"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorToast && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-red-600 px-4 py-3 text-xs font-bold text-white shadow-xl animate-in fade-in slide-in-from-top-4">
          <XIcon className="h-4 w-4 shrink-0" />
          <span>{errorToast}</span>
          <button
            type="button"
            onClick={() => setErrorToast(null)}
            className="ml-2 rounded-full p-1 hover:bg-red-700"
            aria-label="Tutup"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Void Modals */}
      {selectedTxForVoid && (
        <RequestVoidModal
          transaction={selectedTxForVoid}
          onClose={() => setSelectedTxForVoid(null)}
          onRequestSuccess={(voidRequestId, expiresAt) => {
            const invoice = selectedTxForVoid.invoice_number;
            setSelectedTxForVoid(null);
            setActiveWaitingVoid({
              voidRequestId,
              invoiceNumber: invoice,
              expiresAt,
            });
            void loadTransactions();
          }}
        />
      )}

      {activeWaitingVoid && (
        <WaitingVoidApprovalModal
          voidRequestId={activeWaitingVoid.voidRequestId}
          invoiceNumber={activeWaitingVoid.invoiceNumber}
          expiresAt={activeWaitingVoid.expiresAt}
          onClose={() => {
            setActiveWaitingVoid(null);
            void loadTransactions();
          }}
          onVoidCompleted={async () => {
            setActiveWaitingVoid(null);
            await loadTransactions();
          }}
          onExpired={() => {
            setNowMs(Date.now());
            void loadTransactions();
          }}
          onRetryVoid={() => {
            const target = transactions.find(
              (t) => t.invoice_number === activeWaitingVoid.invoiceNumber
            );
            setActiveWaitingVoid(null);
            void loadTransactions();
            if (target) {
              setSelectedTxForVoid({
                ...target,
                status: 'COMPLETED',
                active_void_request_id: null,
                void_expires_at: null,
              });
            }
          }}
        />
      )}

      {/* Top Navbar */}
      <header className="z-30 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#FDFBF7] px-6 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-8 w-auto object-contain" />
          <div className="border-l border-stone-200 pl-3">
            <h1 className="text-sm font-semibold text-stone-900 leading-tight">
              Riwayat &amp; Antrean Pesanan
            </h1>
            <p className="text-xs text-stone-500">
              Antrean Bar / Kitchen &amp; Log Audit Struk Selesai
            </p>
          </div>
        </div>

        <nav aria-label="Navigasi Kasir" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="refresh-history-button"
            onClick={() => void loadTransactions()}
            disabled={loading}
            title={loading ? 'Memuat...' : 'Perbarui'}
            aria-label="Perbarui"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop disabled:opacity-50"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            data-testid="history-to-receivables-button"
            onClick={() => navigateTo('/piutang')}
            className="inline-flex h-9 items-center rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop"
          >
            <span>Piutang</span>
          </button>

          <button
            type="button"
            data-testid="history-current-button"
            aria-current="page"
            onClick={() => navigateTo('/history')}
            className="inline-flex h-9 items-center rounded-lg border border-stone-300 bg-[#EFE9DF] px-3 text-xs font-medium text-stone-900"
          >
            <span>Riwayat &amp; Antrean</span>
          </button>

          <button
            type="button"
            data-testid="back-to-pos-button"
            onClick={() => navigateTo('/')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0d4715] px-4 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
          >
            <span>Kembali ke Layar Kasir</span>
          </button>

          <div className="border-l border-stone-200 pl-3 text-right">
            <div className="text-xs font-medium text-stone-900">
              {user?.username || user?.name || 'kasir'}
            </div>
            <div className="font-mono text-[11px] text-stone-500">
              {user?.role || 'CASHIER'}
            </div>
          </div>
        </nav>
      </header>

      {/* Main Content Area: Split 2 Sections (Top: Active Queue, Bottom: Completed Audit Log) */}
      <main id="history-main" className="flex-1 min-h-0 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-[1440px] space-y-6 unslop-enter">
        {/* Metric Cards Banner */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {/* Active Queue Count */}
          <div className="rounded-2xl border border-stone-200 border-l-[3px] border-l-[#ed7a32] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium text-stone-600">
              <span>Sedang Diproses</span>
              <span className="h-2 w-2 rounded-full bg-[#ed7a32]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
              {stats.activeCount} <span className="font-sans text-sm font-normal text-stone-500">Pesanan</span>
            </div>
            <div className="mt-1 text-xs text-stone-500">
              Menunggu diserahkan ke customer
            </div>
          </div>

          {/* Selesai Hari Ini */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium text-stone-600">
              <span>Selesai Diserahkan</span>
              <CheckIcon className="h-4 w-4 text-[#0d4715]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#0d4715] tabular-nums">
              {stats.completedCount} <span className="font-sans text-sm font-normal text-stone-500">Pesanan</span>
            </div>
            <div className="mt-1 text-xs text-stone-500">
              Tercatat di log audit utama
            </div>
          </div>

          {/* Rata-rata Durasi Selesai (Lead Time) */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium text-stone-600">
              <span>Rata-Rata Lead Time</span>
              <ClockIcon className="h-4 w-4 text-stone-500" />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-stone-900 tabular-nums">
              {stats.avgMinutes > 0 ? `${stats.avgMinutes} Menit` : '< 1 Menit'}
            </div>
            <div className="mt-1 text-xs text-stone-500">
              Waktu masuk s/d selesai
            </div>
          </div>

          {/* Total Omzet Selesai */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium text-stone-600">
              <span>Omzet Pesanan Selesai</span>
              <BanknoteIcon className="h-4 w-4 text-stone-500" />
            </div>
            <div className="mt-2 font-mono text-xl font-semibold text-stone-900 truncate tabular-nums">
              {formatRupiah(stats.totalOmzet)}
            </div>
            <div className="mt-1 text-xs text-stone-500">
              Status pembayaran lunas
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* BAGIAN ATAS: ANTREAN PESANAN SEDANG DIPROSES (Active Kitchen/Bar Queue)   */}
        {/* ========================================================================= */}
        <section data-testid="active-processing-orders-section" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ed7a32]" />
              <h2 className="text-sm font-semibold text-stone-900">
                Antrean Pesanan Sedang Diproses ({processingOrders.length})
              </h2>
            </div>
            <span className="text-xs text-stone-500">
              Klik &quot;Selesaikan Pesanan&quot; saat pesanan selesai diserahkan
            </span>
          </div>

          {processingOrders.length === 0 ? (
            <div className="flex items-center justify-center py-8 select-none pointer-events-none">
              <BrandLogo className="h-14 w-auto object-contain opacity-20" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {processingOrders.map((tx) => {
                const elapsedMinutes = Math.floor((Date.now() - tx.created_at) / 60000);
                const isUrgent = elapsedMinutes >= 10;

                return (
                  <div
                    key={tx.id}
                    data-testid={`active-order-card-${tx.id}`}
                    className={`flex flex-col justify-between rounded-2xl border p-5 shadow-card transition-[border-color] duration-150 bg-white ${
                      isUrgent
                        ? 'border-rose-300 border-l-[3px] border-l-rose-600'
                        : 'border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div>
                      {/* Card Header: Customer Name Only & Elapsed Time */}
                      <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="text-lg font-semibold text-stone-900 leading-tight truncate">
                              {tx.customer_name_snapshot || 'Pelanggan'}
                            </div>
                            {tx.customer_membership_snapshot && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                  tx.customer_membership_snapshot === 'KOMPENI'
                                    ? 'bg-coffee-100 text-coffee-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {tx.customer_membership_snapshot}
                              </span>
                            )}
                            {tx.order_type && tx.customer_membership_snapshot !== 'KOMPENI' && (
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[9px] font-bold text-stone-700">
                                {tx.order_type === 'TAKEAWAY' ? 'Takeaway' : 'Dine In'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-600">
                            <span>
                              Masuk: {formatWibTime(tx.created_at, true)}
                            </span>
                            {tx.customer_phone_snapshot && (
                              <span className="font-mono text-stone-500">
                                • {tx.customer_phone_snapshot}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                              isUrgent
                                ? 'bg-rose-50 text-rose-800 border border-rose-200 font-mono'
                                : 'bg-amber-50 text-amber-900 border border-amber-200 font-mono'
                            }`}
                          >
                            <HourglassIcon className="h-3 w-3 shrink-0" />
                            <span>{elapsedMinutes < 1 ? '< 1 mnt' : `${elapsedMinutes} mnt lalu`}</span>
                          </span>
                          <div className="mt-1 font-mono text-[10px] text-stone-500">
                            Kasir: {tx.cashier_name}
                          </div>
                        </div>
                      </div>

                      {/* Items Details Box */}
                      <div className="mt-3 rounded-2xl bg-stone-50 p-3.5 border border-stone-100">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-2">
                          Menu Pesanan:
                        </span>
                        <div className="space-y-2 text-base font-bold text-stone-900 leading-snug">
                          {tx.items_summary ? (
                            tx.items_summary.split(' • ').map((itemText, idx) => (
                              <div key={idx} className="flex items-start gap-2">
                                <span className="text-amber-600 font-semibold">•</span>
                                <span>{itemText.replace(/^(\d+)\.0x\s+/, '$1x ')}</span>
                              </div>
                            ))
                          ) : (
                            <div className="text-stone-400 text-sm">{tx.items_count} item</div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Card Footer: Total & Complete Order Button */}
                    <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[10px] text-stone-600 font-medium">
                          {tx.payment_method}
                        </div>
                        <div className="text-sm font-semibold text-stone-900">
                          {formatRupiah(tx.total_amount)}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid={`btn-complete-order-${tx.id}`}
                        disabled={completingId === tx.id}
                        onClick={() => handleCompleteOrder(tx)}
                        className="flex items-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop disabled:opacity-50"
                      >
                        {completingId === tx.id ? (
                          <span>Memproses...</span>
                        ) : (
                          <>
                            <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>Selesaikan Pesanan</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ========================================================================= */}
        {/* BAGIAN BAWAH: LOG AUDIT RIWAYAT TRANSAKSI UTAMA (Main Completed Audit Log)*/}
        {/* ========================================================================= */}
        <section data-testid="main-completed-audit-log-section" className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                Log Riwayat Transaksi Utama (Audit Harian &amp; Bulanan)
              </h2>
              <span className="text-xs text-stone-500">
                Struk masuk ke log ini setelah diselesaikan, lengkap dengan durasi penyelesaian
              </span>
            </div>

            {/* Filters Bar */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Date Filters */}
              <div className="flex rounded-lg bg-stone-200/70 p-0.5 border border-stone-200 font-medium">
                <button
                  type="button"
                  data-testid="filter-date-today"
                  onClick={() => setDateFilter('TODAY')}
                  className={`h-7 rounded-md px-2.5 transition-[background-color,color] duration-150 ease-unslop ${
                    dateFilter === 'TODAY' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  data-testid="filter-date-7days"
                  onClick={() => setDateFilter('7DAYS')}
                  className={`h-7 rounded-md px-2.5 transition-[background-color,color] duration-150 ease-unslop ${
                    dateFilter === '7DAYS' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  7 Hari
                </button>
                <button
                  type="button"
                  data-testid="filter-date-month"
                  onClick={() => setDateFilter('THIS_MONTH')}
                  className={`h-7 rounded-md px-2.5 transition-[background-color,color] duration-150 ease-unslop ${
                    dateFilter === 'THIS_MONTH' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  data-testid="filter-date-all"
                  onClick={() => setDateFilter('ALL')}
                  className={`h-7 rounded-md px-2.5 transition-[background-color,color] duration-150 ease-unslop ${
                    dateFilter === 'ALL' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  Semua
                </button>
              </div>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilterType)}
                className="h-8 rounded-lg border border-stone-300 bg-white px-2.5 font-medium text-stone-900"
              >
                <option value="ALL">Semua Status (Lengkap)</option>
                <option value="PROCESSING">Sedang Diproses Saja</option>
                <option value="COMPLETED">Selesai Saja</option>
                <option value="VOIDED">Void Saja</option>
              </select>

              {/* Search query */}
              <input
                type="text"
                placeholder="Cari invoice atau pelanggan"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 rounded-lg border border-stone-300 bg-white px-3 text-stone-900 placeholder:text-stone-400 w-44"
              />
            </div>
          </div>

          {/* Audit Log Table */}
          <div className="rounded-2xl border border-stone-200 bg-white shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-[#FAF8F4] font-medium text-stone-600">
                    <th className="py-3 px-4 font-medium">Invoice / Waktu Masuk</th>
                    <th className="py-3 px-4 font-medium">Pelanggan &amp; Kasir</th>
                    <th className="py-3 px-4 font-medium">Rincian Menu (Custom)</th>
                    <th className="py-3 px-4 font-medium text-right">Total Bayar</th>
                    <th className="py-3 px-4 font-medium text-center">Status Pesanan</th>
                    <th className="py-3 px-4 font-medium text-center">Durasi Pemenuhan</th>
                    <th className="py-3 px-4 font-medium text-center">Aksi Pesanan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/60">
                  {loading && completedAuditLog.length === 0 ? (
                    <TableSkeletonRows rows={5} columns={7} />
                  ) : completedAuditLog.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-stone-500">
                        Belum ada riwayat pesanan untuk filter ini
                      </td>
                    </tr>
                  ) : (
                    completedAuditLog.map((tx) => {
                      const isVoided = tx.status === 'VOIDED';
                      const isVoidExpired =
                        tx.status === 'VOID_PENDING' &&
                        tx.void_expires_at != null &&
                        nowMs > tx.void_expires_at;
                      const isVoidPending = tx.status === 'VOID_PENDING' && !isVoidExpired;
                      const isProcessing = tx.order_status === 'PROCESSING';

                      return (
                        <tr key={tx.id} className="hover:bg-stone-50/70 transition-colors">
                          {/* 1. Invoice & Time */}
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-stone-900">
                              {tx.invoice_number}
                            </div>
                            <div className="text-[10px] text-stone-600 font-mono">
                              {formatWibTimestamp(tx.created_at)}
                            </div>
                          </td>

                          {/* 2. Customer & Cashier */}
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-stone-900">
                                {tx.customer_name_snapshot || 'Walk-in'}
                              </span>
                              {tx.customer_membership_snapshot && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                    tx.customer_membership_snapshot === 'KOMPENI'
                                      ? 'bg-coffee-100 text-coffee-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {tx.customer_membership_snapshot}
                                </span>
                              )}
                              {tx.order_type && tx.customer_membership_snapshot !== 'KOMPENI' && (
                                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[9px] font-bold text-stone-700">
                                  {tx.order_type === 'TAKEAWAY' ? 'Takeaway' : 'Dine In'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-stone-600">
                              Oleh: {tx.cashier_name}
                            </div>
                          </td>

                          {/* 3. Items summary */}
                          <td className="py-3 px-4 max-w-xs">
                            <div className="line-clamp-2 text-stone-800 font-medium leading-snug">
                              {tx.items_summary || `${tx.items_count} item`}
                            </div>
                          </td>

                          {/* 4. Total Amount & Payment */}
                          <td className="py-3 px-4 text-right">
                            <div className="font-semibold text-stone-900">
                              {formatRupiah(tx.total_amount)}
                            </div>
                            <span className="inline-block rounded-full bg-stone-100 px-2 py-0.5 text-[9px] font-bold text-stone-600 font-mono">
                              {tx.payment_method}
                            </span>
                          </td>

                          {/* 5. Status Pesanan (Fulfillment Status) */}
                          <td className="py-3 px-4 text-center">
                            {isVoided ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700">
                                <XIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>Dibatalkan</span>
                              </span>
                            ) : isVoidPending ? (
                              <span
                                data-testid={`status-badge-void-pending-${tx.id}`}
                                className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2.5 py-1 text-[11px] font-bold text-amber-800"
                              >
                                <HourglassIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>Menunggu Void</span>
                              </span>
                            ) : isProcessing ? (
                              <span
                                data-testid={`status-badge-processing-${tx.id}`}
                                className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-900"
                              >
                                <span className="h-2 w-2 rounded-full bg-[#ed7a32]" />
                                <span>Sedang Diproses</span>
                              </span>
                            ) : (
                              <span
                                data-testid={`status-badge-completed-${tx.id}`}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800"
                              >
                                <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>Selesai</span>
                              </span>
                            )}
                          </td>

                          {/* 6. Durasi Pemenuhan (Lead Time / Running Timer) */}
                          <td className="py-3 px-4 text-center">
                            {isVoided ? (
                              <span className="text-[11px] text-stone-400 font-mono ">—</span>
                            ) : isProcessing ? (
                              (() => {
                                const elapsedMinutes = Math.floor((Date.now() - tx.created_at) / 60000);
                                return (
                                  <span
                                    data-testid={`duration-elapsed-${tx.id}`}
                                    className="inline-flex items-center gap-1 rounded-full bg-stone-100 border border-stone-200 px-2.5 py-0.5 text-[10px] font-bold text-stone-700 font-mono"
                                    title="Waktu berjalan sejak pesanan masuk"
                                  >
                                    <ClockIcon className="h-3 w-3 shrink-0" />
                                    <span>{elapsedMinutes < 1 ? '< 1 mnt berjalan' : `${elapsedMinutes} mnt berjalan`}</span>
                                  </span>
                                );
                              })()
                            ) : (
                              (() => {
                                const durationMinutes = calculateOrderDurationMinutes(tx.created_at, tx.order_completed_at);
                                return (
                                  <span
                                    data-testid={`duration-completed-${tx.id}`}
                                    className="inline-flex items-center gap-1 rounded-full bg-coffee-50 border border-coffee-200 px-2.5 py-0.5 text-[10px] font-bold text-coffee-800 font-mono"
                                  >
                                    <ClockIcon className="h-3 w-3 shrink-0" />
                                    <span>{durationMinutes < 1 ? '< 1 menit' : `${durationMinutes} menit`}</span>
                                  </span>
                                );
                              })()
                            )}
                          </td>

                          {/* 7. Aksi Pesanan: Selesaikan / Struk / Void */}
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {isProcessing && !isVoided && !isVoidPending && (
                                <button
                                  type="button"
                                  data-testid={`table-btn-complete-${tx.id}`}
                                  disabled={completingId === tx.id}
                                  onClick={() => handleCompleteOrder(tx)}
                                  className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 active:scale-95 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop shadow-xs disabled:opacity-50 flex items-center gap-1"
                                  title="Klik jika pesanan sudah selesai dibuat dan diserahkan ke pelanggan"
                                >
                                  <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                                  <span>{completingId === tx.id ? '...' : 'Selesaikan'}</span>
                                </button>
                              )}

                              <a
                                href={`/r/${tx.invoice_number}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-xl border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop shadow-xs"
                              >
                                Struk
                              </a>

                              {isVoidPending ? (
                                tx.active_void_request_id ? (
                                  <button
                                    type="button"
                                    data-testid={`check-pending-void-btn-${tx.invoice_number}`}
                                    onClick={() =>
                                      setActiveWaitingVoid({
                                        voidRequestId: tx.active_void_request_id!,
                                        invoiceNumber: tx.invoice_number,
                                        expiresAt: tx.void_expires_at ?? Date.now() + 300_000,
                                      })
                                    }
                                    className="rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
                                  >
                                    Cek / OTP
                                  </button>
                                ) : (
                                  <span
                                    data-testid={`void-pending-label-${tx.invoice_number}`}
                                    className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700"
                                  >
                                    Menunggu Void
                                  </span>
                                )
                              ) : !isVoided ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedTxForVoid(tx)}
                                  className="rounded-xl border border-rose-200 bg-rose-50/50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop"
                                >
                                  Void
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
        </div>
      </main>
    </div>
  );
};
export default OrderHistoryPage;
