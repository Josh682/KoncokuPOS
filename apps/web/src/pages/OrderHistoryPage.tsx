import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  type TransactionListItem,
  formatRupiah,
  calculateOrderDurationMinutes,
} from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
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
  const user = storeUser || posRepository.getCurrentUser();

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

  const navigateTo = (path: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const items = await posRepository.getTransactions(100);
      setTransactions(items);
    } catch (err) {
      setErrorToast((err as Error)?.message || 'Gagal memuat riwayat transaksi');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTransactions();
    // Auto refresh active queue every 10 seconds
    const interval = setInterval(loadTransactions, 10000);
    return () => clearInterval(interval);
  }, [loadTransactions]);

  // Handle Mark Order as Completed / Selesai
  const handleCompleteOrder = async (tx: TransactionListItem) => {
    setCompletingId(tx.id);
    setErrorToast(null);
    try {
      const res = await posRepository.completeOrder(tx.id);
      setSuccessToast(
        `Pesanan ${tx.invoice_number} selesai diserahkan ke customer (${res.duration_minutes} menit)!`
      );
      await loadTransactions();
    } catch (err) {
      setErrorToast((err as Error)?.message || 'Gagal menyelesaikan pesanan');
    } finally {
      setCompletingId(null);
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
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 86400000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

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
    <div className="h-screen max-h-screen overflow-hidden bg-stone-100 font-sans text-stone-900 flex flex-col select-none">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-xl animate-in fade-in slide-in-from-top-4">
          <span>✓</span>
          <span>{successToast}</span>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="ml-2 rounded-full p-1 hover:bg-emerald-700"
          >
            ✕
          </button>
        </div>
      )}

      {errorToast && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-red-600 px-4 py-3 text-xs font-bold text-white shadow-xl animate-in fade-in slide-in-from-top-4">
          <span>✕</span>
          <span>{errorToast}</span>
          <button
            type="button"
            onClick={() => setErrorToast(null)}
            className="ml-2 rounded-full p-1 hover:bg-red-700"
          >
            ✕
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
          }}
        />
      )}

      {activeWaitingVoid && (
        <WaitingVoidApprovalModal
          voidRequestId={activeWaitingVoid.voidRequestId}
          invoiceNumber={activeWaitingVoid.invoiceNumber}
          expiresAt={activeWaitingVoid.expiresAt}
          onClose={() => setActiveWaitingVoid(null)}
          onVoidCompleted={async () => {
            setActiveWaitingVoid(null);
            await loadTransactions();
          }}
        />
      )}

      {/* Top Navbar */}
      <header className="flex-shrink-0 z-30 flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3.5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-sm font-black text-white shadow-xs font-mono">
            KC
          </div>
          <div>
            <h1 className="text-base font-black tracking-tight text-stone-900 leading-none">
              RIWAYAT &amp; ANTREAN PESANAN
            </h1>
            <span className="text-[11px] font-medium text-stone-600">
              Bar / Kitchen Queue &amp; Log Audit Struk Selesai
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="refresh-history-button"
            onClick={loadTransactions}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 active:scale-95 transition-all disabled:opacity-50"
          >
            <span className={loading ? 'animate-spin' : ''}>🔄</span>
            <span>{loading ? 'Memuat...' : 'Perbarui'}</span>
          </button>

          {/* If Owner: Tombol Kembali ke Halaman Owner */}
          {user?.role === 'OWNER' && (
            <button
              type="button"
              data-testid="history-back-to-owner-button"
              onClick={() => navigateTo('/owner')}
              className="flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-100 px-3 py-1.5 text-xs font-black text-amber-950 hover:bg-amber-200 active:scale-95 transition-all shadow-xs"
              title="Kembali ke Dashboard Owner (Back-Office)"
            >
              <span>←</span>
              <span>👑</span>
              <span>Kembali ke Halaman Owner</span>
            </button>
          )}

          <button
            type="button"
            data-testid="back-to-pos-button"
            onClick={() => navigateTo('/')}
            className="flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-stone-800 active:scale-95 transition-all"
          >
            <span>🖥️</span>
            <span>Kembali ke Layar Kasir</span>
          </button>

          <div className="text-right border-l border-stone-200 pl-3">
            <div className="text-xs font-bold text-stone-900">{user?.name || 'Kasir'}</div>
            <div className="text-[10px] text-stone-600 font-mono">
              ROLE: {user?.role || 'CASHIER'}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area: Split 2 Sections (Top: Active Queue, Bottom: Completed Audit Log) */}
      <main className="flex-1 min-h-0 overflow-y-auto p-6 max-w-7xl w-full mx-auto space-y-6">
        {/* Metric Cards Banner */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {/* Active Queue Count */}
          <div className="rounded-3xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-amber-800 uppercase tracking-wider">
              <span>Sedang Diproses</span>
              <span className="flex h-2.5 w-2.5 rounded-full bg-amber-500 animate-pulse" />
            </div>
            <div className="mt-2 text-2xl font-black text-amber-900">
              {stats.activeCount} <span className="text-sm font-semibold">Pesanan</span>
            </div>
            <div className="mt-0.5 text-[11px] text-amber-700 font-medium">
              Menunggu diserahkan ke customer
            </div>
          </div>

          {/* Selesai Hari Ini */}
          <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-800 uppercase tracking-wider">
              <span>Selesai Diserahkan</span>
              <span>✓</span>
            </div>
            <div className="mt-2 text-2xl font-black text-emerald-900">
              {stats.completedCount} <span className="text-sm font-semibold">Pesanan</span>
            </div>
            <div className="mt-0.5 text-[11px] text-emerald-700 font-medium">
              Tercatat di log audit utama
            </div>
          </div>

          {/* Rata-rata Durasi Selesai (Lead Time) */}
          <div className="rounded-3xl border border-blue-200 bg-blue-50/70 p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-blue-800 uppercase tracking-wider">
              <span>Rata-Rata Lead Time</span>
              <span>⏱️</span>
            </div>
            <div className="mt-2 text-2xl font-black text-blue-900">
              {stats.avgMinutes > 0 ? `${stats.avgMinutes} Menit` : '< 1 Menit'}
            </div>
            <div className="mt-0.5 text-[11px] text-blue-700 font-medium">
              Waktu masuk s/d selesai
            </div>
          </div>

          {/* Total Omzet Selesai */}
          <div className="rounded-3xl border border-stone-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-stone-600 uppercase tracking-wider">
              <span>Omzet Pesanan Selesai</span>
              <span>💵</span>
            </div>
            <div className="mt-2 text-xl font-black text-stone-900 truncate">
              {formatRupiah(stats.totalOmzet)}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-600 font-medium">
              Status pembayaran lunas
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* BAGIAN ATAS: ANTREAN PESANAN SEDANG DIPROSES (Active Kitchen/Bar Queue)   */}
        {/* ========================================================================= */}
        <section data-testid="active-processing-orders-section" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-3 w-3 rounded-full bg-amber-500 animate-ping" />
              <h2 className="text-sm font-black uppercase tracking-wider text-stone-900">
                Antrean Pesanan Sedang Diproses ({processingOrders.length})
              </h2>
            </div>
            <span className="text-xs text-stone-600">
              Klik &quot;Selesaikan Pesanan&quot; saat pesanan selesai diserahkan
            </span>
          </div>

          {processingOrders.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-8 text-center text-stone-600 shadow-xs">
              <div className="text-3xl mb-2">🎉</div>
              <p className="text-sm font-bold text-stone-800">
                Semua pesanan telah selesai dibuat dan diserahkan!
              </p>
              <p className="text-xs text-stone-600 mt-1">
                Pesanan baru dari kasir otomatis masuk ke antrean ini dengan status &quot;Diproses&quot;.
              </p>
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
                    className={`flex flex-col justify-between rounded-3xl border p-5 shadow-xs transition-all bg-white ${
                      isUrgent
                        ? 'border-red-300 ring-2 ring-red-500/20'
                        : 'border-stone-200 hover:border-amber-400'
                    }`}
                  >
                    <div>
                      {/* Card Header: Customer Name Only & Elapsed Time */}
                      <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="text-lg font-black text-stone-900 leading-tight truncate">
                              {tx.customer_name_snapshot || 'Pelanggan'}
                            </div>
                            {tx.customer_membership_snapshot && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                                  tx.customer_membership_snapshot === 'KOMPENI'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {tx.customer_membership_snapshot}
                              </span>
                            )}
                            {tx.order_type && (
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[9px] font-bold text-stone-700">
                                {tx.order_type === 'TAKEAWAY' ? 'Takeaway' : 'Dine In'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-600">
                            <span>
                              Masuk: {new Date(tx.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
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
                            className={`inline-block rounded-full px-2.5 py-1 text-[10px] font-bold ${
                              isUrgent
                                ? 'bg-red-100 text-red-800 border border-red-200 font-mono animate-pulse'
                                : 'bg-amber-100 text-amber-900 border border-amber-200'
                            }`}
                          >
                            ⏳ {elapsedMinutes < 1 ? '< 1 mnt' : `${elapsedMinutes} mnt lalu`}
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
                                <span className="text-amber-600 font-black">•</span>
                                <span>{itemText.replace(/^(\d+)\.0x\s+/, '$1x ')}</span>
                              </div>
                            ))
                          ) : (
                            <div className="text-stone-400 italic text-sm">{tx.items_count} item</div>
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
                        <div className="text-sm font-black text-stone-900">
                          {formatRupiah(tx.total_amount)}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid={`btn-complete-order-${tx.id}`}
                        disabled={completingId === tx.id}
                        onClick={() => handleCompleteOrder(tx)}
                        className="flex items-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 active:scale-95 transition-all disabled:opacity-50"
                      >
                        <span>{completingId === tx.id ? 'Memproses...' : '✓ Selesaikan Pesanan'}</span>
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
        <section data-testid="main-completed-audit-log-section" className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-stone-900">
                Log Riwayat Transaksi Utama (Audit Harian &amp; Bulanan)
              </h2>
              <span className="text-xs text-stone-600">
                Struk masuk ke log ini setelah diselesaikan, lengkap dengan durasi penyelesaian
              </span>
            </div>

            {/* Filters Bar */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Date Filters */}
              <div className="flex rounded-xl bg-stone-200/80 p-0.5 border border-stone-300 font-bold">
                <button
                  type="button"
                  data-testid="filter-date-today"
                  onClick={() => setDateFilter('TODAY')}
                  className={`rounded-lg px-2.5 py-1 transition-all ${
                    dateFilter === 'TODAY' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  data-testid="filter-date-7days"
                  onClick={() => setDateFilter('7DAYS')}
                  className={`rounded-lg px-2.5 py-1 transition-all ${
                    dateFilter === '7DAYS' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  7 Hari
                </button>
                <button
                  type="button"
                  data-testid="filter-date-month"
                  onClick={() => setDateFilter('THIS_MONTH')}
                  className={`rounded-lg px-2.5 py-1 transition-all ${
                    dateFilter === 'THIS_MONTH' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                  }`}
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  data-testid="filter-date-all"
                  onClick={() => setDateFilter('ALL')}
                  className={`rounded-lg px-2.5 py-1 transition-all ${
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
                className="rounded-xl border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-900 focus:outline-none"
              >
                <option value="ALL">Semua Status (Lengkap)</option>
                <option value="PROCESSING">Sedang Diproses Saja</option>
                <option value="COMPLETED">Selesai Saja</option>
                <option value="VOIDED">Void Saja</option>
              </select>

              {/* Search query */}
              <input
                type="text"
                placeholder="Cari invoice / pelanggan..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-1 font-medium text-stone-900 placeholder-stone-400 focus:outline-none w-44"
              />
            </div>
          </div>

          {/* Audit Log Table */}
          <div className="rounded-3xl border border-stone-200 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 font-bold text-stone-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Invoice / Waktu Masuk</th>
                    <th className="py-3 px-4">Pelanggan &amp; Kasir</th>
                    <th className="py-3 px-4">Rincian Menu (Custom)</th>
                    <th className="py-3 px-4 text-right">Total Bayar</th>
                    <th className="py-3 px-4 text-center">Status Pesanan</th>
                    <th className="py-3 px-4 text-center">Durasi Pemenuhan</th>
                    <th className="py-3 px-4 text-center">Aksi Pesanan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {completedAuditLog.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-stone-400">
                        Belum ada riwayat pesanan untuk filter ini
                      </td>
                    </tr>
                  ) : (
                    completedAuditLog.map((tx) => {
                      const isVoided = tx.status === 'VOIDED';
                      const isProcessing = tx.order_status === 'PROCESSING';

                      return (
                        <tr key={tx.id} className="hover:bg-stone-50/70 transition-colors">
                          {/* 1. Invoice & Time */}
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-stone-900">
                              {tx.invoice_number}
                            </div>
                            <div className="text-[10px] text-stone-600 font-mono">
                              {new Date(tx.created_at).toLocaleString('id-ID', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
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
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                                    tx.customer_membership_snapshot === 'KOMPENI'
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {tx.customer_membership_snapshot}
                                </span>
                              )}
                              {tx.order_type && (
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
                            <div className="font-black text-stone-900">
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
                                <span>✕</span>
                                <span>Dibatalkan</span>
                              </span>
                            ) : isProcessing ? (
                              <span
                                data-testid={`status-badge-processing-${tx.id}`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-1 text-[11px] font-bold text-amber-900 shadow-2xs"
                              >
                                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                                <span>Sedang Diproses</span>
                              </span>
                            ) : (
                              <span
                                data-testid={`status-badge-completed-${tx.id}`}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800"
                              >
                                <span>✓</span>
                                <span>Selesai</span>
                              </span>
                            )}
                          </td>

                          {/* 6. Durasi Pemenuhan (Lead Time / Running Timer) */}
                          <td className="py-3 px-4 text-center">
                            {isVoided ? (
                              <span className="text-[11px] text-stone-400 font-mono italic">—</span>
                            ) : isProcessing ? (
                              (() => {
                                const elapsedMinutes = Math.floor((Date.now() - tx.created_at) / 60000);
                                return (
                                  <span
                                    data-testid={`duration-elapsed-${tx.id}`}
                                    className="inline-flex items-center gap-1 rounded-full bg-stone-100 border border-stone-200 px-2.5 py-0.5 text-[10px] font-bold text-stone-700 font-mono"
                                    title="Waktu berjalan sejak pesanan masuk"
                                  >
                                    <span>⏱️</span>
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
                                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold text-blue-800 font-mono"
                                  >
                                    <span>⏱️</span>
                                    <span>{durationMinutes < 1 ? '< 1 menit' : `${durationMinutes} menit`}</span>
                                  </span>
                                );
                              })()
                            )}
                          </td>

                          {/* 7. Aksi Pesanan: Selesaikan / Struk / Void */}
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {isProcessing && !isVoided && (
                                <button
                                  type="button"
                                  data-testid={`table-btn-complete-${tx.id}`}
                                  disabled={completingId === tx.id}
                                  onClick={() => handleCompleteOrder(tx)}
                                  className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 active:scale-95 transition-all shadow-2xs disabled:opacity-50 flex items-center gap-1"
                                  title="Klik jika pesanan sudah selesai dibuat dan diserahkan ke pelanggan"
                                >
                                  <span>✓</span>
                                  <span>{completingId === tx.id ? '...' : 'Selesaikan'}</span>
                                </button>
                              )}

                              <a
                                href={`/r/${tx.invoice_number}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-xl border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 transition-all shadow-2xs"
                              >
                                Struk
                              </a>

                              {!isVoided && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedTxForVoid(tx)}
                                  className="rounded-xl border border-rose-200 bg-rose-50/50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 transition-all"
                                >
                                  Void
                                </button>
                              )}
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
      </main>
    </div>
  );
};
export default OrderHistoryPage;
