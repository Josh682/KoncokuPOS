import React, { useState, useEffect, useCallback, useRef } from 'react';
import { XIcon } from '../common/Icons';
import {
  formatIndonesianDate,
  formatRupiah,
  type ReceivableDetailResponse,
  type ReceivableListItem,
} from '@koncoku/shared';
import { posRepository } from '../../services/posRepository';
import { isAbortError } from '../../utils/async';
import { formatWibTimestamp } from '../../utils/format';
import { ReceivableStatusBadge } from './ReceivableStatusBadge';

interface ReceivableDetailModalProps {
  transactionId: string | null;
  initialDetail?: ReceivableDetailResponse | null;
  onClose: () => void;
  onOpenPayModal: (receivable: ReceivableListItem) => void;
  onUpdated: () => void;
}

export const ReceivableDetailModal: React.FC<ReceivableDetailModalProps> = ({
  transactionId,
  initialDetail = null,
  onClose,
  onOpenPayModal,
  onUpdated,
}) => {
  const [detail, setDetail] = useState<ReceivableDetailResponse | null>(initialDetail);
  const [loading, setLoading] = useState<boolean>(
    Boolean(transactionId && !initialDetail)
  );
  const [error, setError] = useState<string | null>(null);

  // Due date edit state
  const [isEditingDueDate, setIsEditingDueDate] = useState(false);
  const [newDueDate, setNewDueDate] = useState('');
  const [dueDateReason, setDueDateReason] = useState('');
  const [savingDueDate, setSavingDueDate] = useState(false);

  const isMountedRef = useRef(true);
  const activeControllerRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeControllerRef.current?.abort();
    };
  }, []);

  const loadDetail = useCallback(async (id: string, externalSignal?: AbortSignal) => {
    const seq = ++loadSeqRef.current;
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
      const data = await posRepository.getReceivableDetail(id, controller.signal);
      if (!isMountedRef.current || controller.signal.aborted || seq !== loadSeqRef.current) return;
      setDetail(data);
      setNewDueDate(data.receivable.due_date || '');
    } catch (err: unknown) {
      if (!isMountedRef.current || controller.signal.aborted || isAbortError(err)) return;
      setError((err as Error)?.message || 'Gagal memuat detail nota piutang');
    } finally {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
      }
      if (isMountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (initialDetail) {
      setDetail(initialDetail);
      setNewDueDate(initialDetail.receivable.due_date || '');
      setLoading(false);
      return undefined;
    }
    if (transactionId) {
      const controller = new AbortController();
      setIsEditingDueDate(false);
      setDueDateReason('');
      void loadDetail(transactionId, controller.signal);
      return () => controller.abort();
    }
    activeControllerRef.current?.abort();
    setDetail(null);
    return undefined;
  }, [transactionId, initialDetail, loadDetail]);

  if (!transactionId && !initialDetail) return null;

  const handleSaveDueDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newDueDate || savingDueDate) return;

    setSavingDueDate(true);
    setError(null);
    try {
      await posRepository.updateReceivableDueDate(detail.receivable.transaction_id, {
        due_date: newDueDate,
        reason: dueDateReason.trim() || undefined,
      });
      if (!isMountedRef.current) return;
      setIsEditingDueDate(false);
      setDueDateReason('');
      await loadDetail(detail.receivable.transaction_id);
      if (!isMountedRef.current) return;
      onUpdated();
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setError((err as Error)?.message || 'Gagal memperbarui tanggal jatuh tempo');
    } finally {
      if (isMountedRef.current) {
        setSavingDueDate(false);
      }
    }
  };

  const rec = detail?.receivable;

  return (
    <div
      data-testid="receivable-detail-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-float">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#FDFBF7] px-6 py-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Detail Nota Piutang {rec ? `#${rec.invoice_number}` : ''}
            </h2>
            {rec && (
              <p className="mt-0.5 text-xs text-stone-500">
                {rec.customer_name} • Dibuat {formatWibTimestamp(rec.created_at)} WIB
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail nota"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && (
            <div className="py-12 text-center text-xs font-semibold text-stone-500">
              Memuat detail nota dan riwayat pembayaran...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {detail && rec && (
            <>
              {/* Financial & Due Date Overview */}
              <div className="rounded-2xl border border-[#DFCFC0] bg-[#F6F1E7] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ReceivableStatusBadge status={rec.status_info} size="md" />
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-[#5C3D28]">
                      Jatuh Tempo:{' '}
                      <strong className="text-[#2B1B12]">
                        {rec.due_date ? formatIndonesianDate(rec.due_date) : 'Belum ditentukan'}
                      </strong>
                    </span>
                    {rec.remaining_amount > 0 && !isEditingDueDate && (
                      <button
                        type="button"
                        data-testid="edit-due-date-button"
                        onClick={() => {
                          setNewDueDate(rec.due_date || '');
                          setIsEditingDueDate(true);
                        }}
                        className="rounded-lg border border-[#2B1B12]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#2B1B12] hover:bg-stone-50"
                      >
                        Ubah Jatuh Tempo
                      </button>
                    )}
                  </div>
                </div>

                {isEditingDueDate && (
                  <form
                    onSubmit={handleSaveDueDate}
                    className="rounded-xl border border-stone-200 bg-white p-3 space-y-2.5"
                  >
                    <div className="text-xs font-bold text-stone-800">
                      Ubah Tanggal Jatuh Tempo
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="date"
                        required
                        data-testid="edit-due-date-input"
                        value={newDueDate}
                        onChange={(e) => setNewDueDate(e.target.value)}
                        className="rounded-lg border border-stone-300 px-3 py-1.5 font-sans text-xs text-stone-900 focus:border-[#0d4715] focus:outline-none"
                      />
                      <input
                        type="text"
                        data-testid="edit-due-date-reason-input"
                        value={dueDateReason}
                        onChange={(e) => setDueDateReason(e.target.value)}
                        placeholder="Alasan perubahan (opsional)"
                        className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-stone-900 focus:border-[#0d4715] focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingDueDate(false)}
                        className="rounded-lg border border-stone-300 px-3 py-1 text-[11px] font-bold text-stone-600"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        data-testid="save-due-date-button"
                        disabled={!newDueDate || savingDueDate}
                        className="rounded-lg bg-[#0d4715] px-3 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                      >
                        {savingDueDate ? 'Menyimpan...' : 'Simpan Tanggal'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-3 gap-3 border-t border-[#DFCFC0] pt-3 text-xs">
                  <div>
                    <div className="text-[11px] font-semibold text-[#5C3D28]">Total Nota</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#2B1B12]">
                      {formatRupiah(rec.total_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#5C3D28]">Sudah Dibayar</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700">
                      {formatRupiah(rec.paid_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#5C3D28]">Sisa Tagihan</div>
                    <div
                      data-testid="detail-remaining-amount"
                      className="mt-0.5 text-sm font-semibold tabular-nums text-[#b34f14]"
                    >
                      {formatRupiah(rec.remaining_amount)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Invoice Items */}
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Rincian Item Nota
                </h3>
                <div className="overflow-hidden rounded-xl border border-stone-200 divide-y divide-stone-100">
                  {detail.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between px-3.5 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-stone-900">
                          {item.product_name_snapshot}
                        </span>
                        <span className="ml-2 text-stone-500">
                          {item.qty} × {formatRupiah(item.sell_price_snapshot)}
                        </span>
                      </div>
                      <div className="font-bold tabular-nums text-stone-900">
                        {formatRupiah(item.subtotal)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Chronological Payment History */}
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-700">
                  Riwayat Pembayaran ({detail.payments.length})
                </h3>
                {detail.payments.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-4 text-center text-xs text-stone-500">
                    Belum ada pembayaran yang dicatat untuk nota ini.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-stone-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-50 text-[11px] font-bold uppercase text-stone-600 border-b border-stone-200">
                        <tr>
                          <th className="px-3 py-2">Tgl Bayar</th>
                          <th className="px-3 py-2">Metode</th>
                          <th className="px-3 py-2">Dicatat Oleh</th>
                          <th className="px-3 py-2">Catatan</th>
                          <th className="px-3 py-2 text-right">Jumlah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {detail.payments.map((pay) => (
                          <tr key={pay.id} data-testid={`payment-history-row-${pay.id}`}>
                            <td className="px-3 py-2 font-medium text-stone-900">
                              {formatIndonesianDate(pay.payment_date)}
                            </td>
                            <td className="px-3 py-2">
                              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-bold text-stone-800">
                                {pay.payment_method === 'CASH'
                                  ? 'Tunai'
                                  : pay.payment_method === 'QRIS'
                                    ? 'QRIS'
                                    : 'Transfer'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-stone-700">
                              {pay.created_by_name_snapshot}
                            </td>
                            <td className="px-3 py-2 text-stone-600">{pay.notes || '-'}</td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-700">
                              {formatRupiah(pay.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Due Date Audit Logs */}
              {detail.due_date_logs.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Riwayat Perubahan Jatuh Tempo
                  </h3>
                  <div className="space-y-1.5">
                    {detail.due_date_logs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-700"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span>
                            <strong className="text-stone-900">
                              {log.changed_by_name_snapshot}
                            </strong>{' '}
                            mengubah dari{' '}
                            <span className="font-mono">
                              {log.old_due_date ? formatIndonesianDate(log.old_due_date) : '-'}
                            </span>{' '}
                            ke{' '}
                            <span className="font-mono font-bold text-[#0d4715]">
                              {formatIndonesianDate(log.new_due_date)}
                            </span>
                          </span>
                          <span className="text-[11px] text-stone-500">
                            {formatWibTimestamp(log.changed_at)} WIB
                          </span>
                        </div>
                        {log.reason && (
                          <div className="mt-0.5 text-[11px] text-stone-600">
                            Alasan: {log.reason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-stone-200 bg-stone-50 px-6 py-3.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100"
          >
            Tutup
          </button>
          {rec && rec.remaining_amount > 0 && (
            <button
              type="button"
              data-testid="detail-pay-button"
              onClick={() => onOpenPayModal(rec)}
              className="rounded-xl bg-[#0d4715] px-5 py-2 text-xs font-bold text-white shadow hover:bg-[#0a3810]"
            >
              Bayar ({formatRupiah(rec.remaining_amount)})
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
