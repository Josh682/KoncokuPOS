import React, { useEffect, useState, useCallback } from 'react';
import type { CreateTransactionInput, OfflineTxQueueItem } from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { formatRupiah, formatWibTimestamp } from '../../utils/format';

export interface OfflineConflictModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResolved: () => Promise<void> | void;
  repository?: IPosRepository;
  initialItems?: OfflineTxQueueItem[];
}

export const OfflineConflictModal: React.FC<OfflineConflictModalProps> = ({
  isOpen,
  onClose,
  onResolved,
  repository = posRepository,
  initialItems,
}) => {
  const [items, setItems] = useState<OfflineTxQueueItem[]>(initialItems ?? []);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const loadConflicts = useCallback(async () => {
    setLoading(true);
    try {
      const failed = await repository.getFailedOfflineTransactions();
      setItems(failed);
    } catch (err) {
      setFeedbackError((err as Error)?.message || 'Gagal memuat daftar antrean gagal sync');
    } finally {
      setLoading(false);
    }
  }, [repository]);

  useEffect(() => {
    if (!isOpen || initialItems !== undefined) return;
    let cancelled = false;
    setLoading(true);
    setFeedbackError(null);
    repository
      .getFailedOfflineTransactions()
      .then((failed) => {
        if (!cancelled) setItems(failed);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedbackError((err as Error)?.message || 'Gagal memuat daftar antrean gagal sync');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, initialItems, repository]);

  if (!isOpen) return null;

  const handleRetry = async (key: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setFeedbackError(null);
    try {
      const res = await repository.retryFailedOfflineTransaction(key);
      if (res.failedCount > 0 && res.errors[0]) {
        setFeedbackError(res.errors[0]);
      }
      await loadConflicts();
      await onResolved();
    } catch (err) {
      setFeedbackError((err as Error)?.message || 'Gagal mencoba sinkronisasi ulang');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDiscard = async (key: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setFeedbackError(null);
    try {
      await repository.discardFailedOfflineTransaction(key);
      await loadConflicts();
      await onResolved();
    } catch (err) {
      setFeedbackError((err as Error)?.message || 'Gagal menghapus item antrean');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      data-testid="offline-conflict-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Antrean Gagal Sinkronisasi</h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Transaksi offline di bawah ini ditolak server. Coba sinkron ulang setelah stok/promo diperbaiki, atau hapus dari antrean lokal.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-offline-conflict-modal"
            onClick={onClose}
            className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-bold text-stone-600 hover:bg-stone-100"
          >
            Tutup
          </button>
        </div>

        {feedbackError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {feedbackError}
          </div>
        )}

        <div className="mt-4 max-h-[55vh] overflow-y-auto space-y-2.5">
          {loading ? (
            <div className="py-8 text-center text-xs text-stone-500">Memuat antrean gagal...</div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-xs font-medium text-stone-500">
              Tidak ada transaksi gagal sinkronisasi tersisa.
            </div>
          ) : (
            items.map((item) => {
              const payload = item.payload as CreateTransactionInput;
              const invoiceCode = `OFFLINE-${item.idempotency_key.slice(-8).toUpperCase()}`;
              const isBusy = busyKey === item.idempotency_key;
              return (
                <div
                  key={item.idempotency_key}
                  data-testid={`conflict-item-${item.idempotency_key}`}
                  className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs font-semibold text-stone-900">
                        {invoiceCode}
                      </div>
                      <div className="text-[11px] text-stone-600">
                        {payload.customer?.name || 'Pelanggan Umum'} • {payload.payment_method} •{' '}
                        {payload.items.length} item • {formatWibTimestamp(item.created_at)}
                      </div>
                    </div>
                    {payload.cash_received !== undefined && (
                      <div className="text-xs font-bold text-stone-800 tabular-nums">
                        {formatRupiah(payload.cash_received)}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-700">
                    Alasan Server: {item.error_message || 'Konflik validasi atau stok tidak mencukupi'}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid={`discard-conflict-${item.idempotency_key}`}
                      disabled={isBusy}
                      onClick={() => void handleDiscard(item.idempotency_key)}
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                    >
                      Hapus Antrean
                    </button>
                    <button
                      type="button"
                      data-testid={`retry-conflict-${item.idempotency_key}`}
                      disabled={isBusy}
                      onClick={() => void handleRetry(item.idempotency_key)}
                      className="rounded-lg bg-[#0d4715] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#09350f] disabled:opacity-50"
                    >
                      {isBusy ? 'Memproses...' : 'Coba Sinkron Ulang'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
