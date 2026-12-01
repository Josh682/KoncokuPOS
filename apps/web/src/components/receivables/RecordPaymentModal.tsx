import React, { useState, useEffect } from 'react';
import { XIcon } from '../common/Icons';
import {
  formatIndonesianDate,
  formatRupiah,
  generateUUIDv7,
  getTodayWibDateString,
  type ReceivableListItem,
  type ReceivablePaymentMethod,
} from '@koncoku/shared';
import { posRepository, type RecordReceivablePaymentResponse } from '../../services/posRepository';

interface RecordPaymentModalProps {
  receivable: ReceivableListItem | null;
  onClose: () => void;
  onSuccess: (result: RecordReceivablePaymentResponse) => void;
}

export const RecordPaymentModal: React.FC<RecordPaymentModalProps> = ({
  receivable,
  onClose,
  onSuccess,
}) => {
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(getTodayWibDateString());
  const [paymentMethod, setPaymentMethod] = useState<ReceivablePaymentMethod>('TRANSFER');
  const [notes, setNotes] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateUUIDv7());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (receivable) {
      setAmountInput(String(receivable.remaining_amount));
      setPaymentDate(getTodayWibDateString());
      setPaymentMethod('TRANSFER');
      setNotes('');
      setIdempotencyKey(generateUUIDv7());
      setServerError(null);
      setIsSubmitting(false);
    }
  }, [receivable]);

  if (!receivable) return null;

  const remaining = Math.max(0, receivable.remaining_amount);
  const parsedAmount = Number(amountInput);
  const isValidInteger =
    amountInput.trim() !== '' && Number.isFinite(parsedAmount) && Number.isInteger(parsedAmount);

  let validationError: string | null = null;
  if (!isValidInteger || parsedAmount <= 0) {
    validationError = 'Jumlah pembayaran harus berupa bilangan bulat lebih besar dari Rp 0';
  } else if (parsedAmount > remaining) {
    validationError = `Jumlah pembayaran melebihi sisa tagihan ${formatRupiah(remaining)}`;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validationError || isSubmitting || !paymentDate) return;

    setIsSubmitting(true);
    setServerError(null);

    try {
      const result = await posRepository.recordReceivablePayment(receivable.transaction_id, {
        idempotency_key: idempotencyKey,
        amount: parsedAmount,
        payment_date: paymentDate,
        payment_method: paymentMethod,
        notes: notes.trim() || undefined,
      });
      onSuccess(result);
    } catch (err: unknown) {
      setServerError((err as Error)?.message || 'Gagal mencatat pembayaran piutang');
      setIsSubmitting(false);
    }
  };

  return (
    <div
      data-testid="record-payment-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-float">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-200 bg-[#FDFBF7] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Catat Pembayaran Piutang</h2>
            <p className="mt-0.5 text-xs text-stone-500 font-mono">
              {receivable.invoice_number} • {receivable.customer_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup form pembayaran"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 hover:text-stone-900"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Summary Box */}
          <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-[#FAF8F4] px-4 py-3 text-xs">
            <div>
              <div className="text-xs font-medium text-stone-700">
                Sisa Tagihan Saat Ini
              </div>
              <div className="text-xs text-stone-500 mt-0.5">
                Jatuh Tempo: {formatIndonesianDate(receivable.due_date)}
              </div>
            </div>
            <div className="font-mono text-lg font-semibold tabular-nums text-stone-900">
              {formatRupiah(remaining)}
            </div>
          </div>

          {/* Jumlah Pembayaran */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="rec-pay-amount"
                className="text-xs font-bold uppercase tracking-wider text-stone-700"
              >
                Jumlah Pembayaran (Rp) *
              </label>
              <button
                type="button"
                data-testid="pay-full-preset-button"
                onClick={() => setAmountInput(String(remaining))}
                className="text-[11px] font-bold text-[#0d4715] hover:underline"
              >
                Lunasi Semua ({formatRupiah(remaining)})
              </button>
            </div>
            <input
              id="rec-pay-amount"
              data-testid="receivable-pay-amount-input"
              type="number"
              min={1}
              step={1}
              required
              disabled={isSubmitting}
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setServerError(null);
              }}
              className="no-spinner w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-bold tabular-nums text-stone-900 focus:border-[#0d4715] focus:outline-none focus:ring-2 focus:ring-[#0d4715]/15"
            />
            {validationError && (
              <p
                data-testid="receivable-pay-validation-error"
                className="mt-1 text-xs font-semibold text-red-600"
              >
                {validationError}
              </p>
            )}
          </div>

          {/* Tanggal Bayar */}
          <div>
            <label
              htmlFor="rec-pay-date"
              className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-700"
            >
              Tanggal Bayar *
            </label>
            <input
              id="rec-pay-date"
              data-testid="receivable-pay-date-input"
              type="date"
              required
              disabled={isSubmitting}
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 font-sans text-sm text-stone-900 focus:border-[#0d4715] focus:outline-none focus:ring-2 focus:ring-[#0d4715]/15"
            />
          </div>

          {/* Metode Pembayaran: Tunai / QRIS / Transfer */}
          <div>
            <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-stone-700">
              Metode Pembayaran *
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH', label: 'Tunai' },
                  { id: 'QRIS', label: 'QRIS' },
                  { id: 'TRANSFER', label: 'Transfer' },
                ] as const
              ).map((m) => {
                const selected = paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`receivable-pay-method-${m.id}`}
                    aria-pressed={selected}
                    disabled={isSubmitting}
                    onClick={() => setPaymentMethod(m.id)}
                    className={`rounded-xl border py-2.5 text-xs font-bold transition-[background-color,border-color,color,opacity,transform] duration-150 ease-unslop ${
                      selected
                        ? 'border-[#0d4715] bg-[#0d4715] text-white shadow-sm'
                        : 'border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Catatan Opsional */}
          <div>
            <label
              htmlFor="rec-pay-notes"
              className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-700"
            >
              Catatan (Opsional)
            </label>
            <input
              id="rec-pay-notes"
              data-testid="receivable-pay-notes-input"
              type="text"
              maxLength={255}
              disabled={isSubmitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: No. ref transfer BCA / cicilan tahap 1"
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 placeholder-stone-400 focus:border-[#0d4715] focus:outline-none focus:ring-2 focus:ring-[#0d4715]/15"
            />
          </div>

          {serverError && (
            <div
              data-testid="receivable-pay-server-error"
              className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700"
            >
              {serverError}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
            >
              Batal
            </button>
            <button
              type="submit"
              data-testid="submit-receivable-payment-button"
              disabled={Boolean(validationError) || !paymentDate || isSubmitting}
              className="rounded-xl bg-[#0d4715] px-5 py-2.5 text-xs font-bold text-white shadow hover:bg-[#0a3810] disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Pembayaran'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
