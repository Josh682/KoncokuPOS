import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CreateExpenseSchema,
  generateUUIDv7,
  type ExpenseCategory,
  type ExpenseEntity,
  type PaymentMethod,
} from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { formatRupiah } from '../../utils/format';

export interface ExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExpenseCreated?: (expense: ExpenseEntity) => void;
  repository?: Pick<IPosRepository, 'createExpense' | 'getExpenses'> & {
    voidExpense?: IPosRepository['voidExpense'];
  };
}

const CATEGORY_OPTIONS: ReadonlyArray<{ value: ExpenseCategory; label: string }> = [
  { value: 'OPERATIONAL', label: 'Operasional Toko' },
  { value: 'SUPPLIES', label: 'Bahan Baku & Stok' },
  { value: 'OTHER', label: 'Keperluan Lainnya' },
];

const PAYMENT_OPTIONS: ReadonlyArray<{ value: PaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Tunai (Kas)' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'TRANSFER', label: 'Transfer' },
];

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  OPERATIONAL: 'Operasional Toko',
  SUPPLIES: 'Bahan Baku & Stok',
  OTHER: 'Keperluan Lainnya',
};

function isSameLocalDay(timestampMs: number, referenceDate: Date = new Date()): boolean {
  const target = new Date(timestampMs);
  return (
    target.getFullYear() === referenceDate.getFullYear() &&
    target.getMonth() === referenceDate.getMonth() &&
    target.getDate() === referenceDate.getDate()
  );
}

export function ExpenseModal({
  isOpen,
  onClose,
  onExpenseCreated,
  repository = posRepository,
}: ExpenseModalProps) {
  const titleId = useId();
  const descInputId = useId();
  const descErrId = useId();
  const amountInputId = useId();
  const amountErrId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const descInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('OPERATIONAL');
  const [amountRaw, setAmountRaw] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateUUIDv7());

  const [touchedDesc, setTouchedDesc] = useState(false);
  const [touchedAmount, setTouchedAmount] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [todayExpenses, setTodayExpenses] = useState<ExpenseEntity[]>([]);
  const [todayTotal, setTodayTotal] = useState(0);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [voidingId, setVoidingId] = useState<string | null>(null);

  const loadTodayExpenses = useCallback(async () => {
    setIsLoadingList(true);
    setListError(null);
    try {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
      const res = await repository.getExpenses(start, end);
      setTodayExpenses(res.expenses);
      setTodayTotal(res.total_amount);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal memuat riwayat belanja hari ini');
    } finally {
      setIsLoadingList(false);
    }
  }, [repository]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
      dialog.showModal();
    }
    setServerError(null);
    setSuccessNotice(null);
    setTouchedDesc(false);
    setTouchedAmount(false);
    setSubmitAttempted(false);
    setIdempotencyKey(generateUUIDv7());
    void loadTodayExpenses();
  }, [isOpen, loadTodayExpenses]);

  const parsedAmount = useMemo(() => {
    const digits = amountRaw.replace(/\D/g, '');
    if (!digits) return 0;
    const n = Number.parseInt(digits, 10);
    return Number.isSafeInteger(n) ? n : 0;
  }, [amountRaw]);

  const trimmedDesc = description.trim();

  const descError = useMemo(() => {
    if (!touchedDesc && !submitAttempted) return null;
    if (trimmedDesc.length < 3) return 'Deskripsi minimal 3 karakter (mis. Beli Es Batu 2 Kantong)';
    if (trimmedDesc.length > 255) return 'Deskripsi maksimal 255 karakter';
    return null;
  }, [touchedDesc, submitAttempted, trimmedDesc]);

  const amountError = useMemo(() => {
    if (!touchedAmount && !submitAttempted) return null;
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      return 'Nominal belanja wajib berupa bilangan bulat > Rp 0';
    }
    return null;
  }, [touchedAmount, submitAttempted, parsedAmount]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isSubmitting) return;
    const dialog = dialogRef.current;
    if (dialog?.open && typeof dialog.close === 'function') {
      dialog.close();
    }
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setTouchedDesc(true);
    setTouchedAmount(true);
    setServerError(null);
    setSuccessNotice(null);

    const candidate = {
      idempotency_key: idempotencyKey,
      description: trimmedDesc,
      category,
      amount: parsedAmount,
      payment_method: paymentMethod,
    };

    const parsed = CreateExpenseSchema.safeParse(candidate);
    if (!parsed.success) {
      if (trimmedDesc.length < 3 || trimmedDesc.length > 255) {
        descInputRef.current?.focus();
      } else {
        amountInputRef.current?.focus();
      }
      return;
    }

    setIsSubmitting(true);
    try {
      // Idempotency key intentionally stays fixed until this mutation succeeds
      const created = await repository.createExpense(parsed.data);
      setTodayExpenses((prev) => [created, ...prev]);
      setTodayTotal((prev) => prev + created.amount);
      setDescription('');
      setAmountRaw('');
      setTouchedDesc(false);
      setTouchedAmount(false);
      setSubmitAttempted(false);
      setIdempotencyKey(generateUUIDv7());
      setSuccessNotice(`Tersimpan: ${created.description} (${formatRupiah(created.amount)})`);
      onExpenseCreated?.(created);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Gagal menyimpan belanja mendadak');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVoidExpense = async (expense: ExpenseEntity) => {
    if (!repository.voidExpense || voidingId || !isSameLocalDay(expense.created_at)) {
      return;
    }
    setVoidingId(expense.id);
    setListError(null);
    setSuccessNotice(null);
    try {
      await repository.voidExpense(expense.id);
      setTodayExpenses((prev) => prev.filter((item) => item.id !== expense.id));
      setTodayTotal((prev) => Math.max(0, prev - expense.amount));
      setSuccessNotice(`Dibatalkan: ${expense.description} (${formatRupiah(expense.amount)})`);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal membatalkan belanja mendadak');
    } finally {
      setVoidingId(null);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !isSubmitting) {
          handleClose();
        }
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-2xl border border-stone-200 bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-stone-900/60 backdrop:backdrop-blur-xs open:flex open:flex-col max-h-[90dvh] overflow-hidden"
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between border-b border-[#0a3810] bg-[#0d4715] px-5 py-4 text-white">
          <h2 id={titleId} className="text-lg font-extrabold text-white">
            Belanja / Pengeluaran Mendadak
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label="Tutup modal belanja mendadak"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/25 bg-white/10 text-white hover:bg-white/20 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-12 md:overflow-hidden">
          <form onSubmit={handleSubmit} noValidate className="space-y-4 md:col-span-7 md:overflow-y-auto md:pr-1">
            {serverError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {serverError}
              </div>
            )}

            {successNotice && (
              <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                {successNotice}
              </div>
            )}

            <div>
              <label htmlFor={descInputId} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Keperluan / Deskripsi *
              </label>
              <input
                ref={descInputRef}
                id={descInputId}
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => setTouchedDesc(true)}
                placeholder="Contoh: Beli Es Batu 2 Kantong & Galon"
                maxLength={255}
                required
                aria-invalid={descError ? 'true' : 'false'}
                aria-describedby={descError ? descErrId : undefined}
                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-stone-900 outline-none focus:ring-2 ${
                  descError
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
                    : 'border-stone-300 focus:border-[#ed7a32] focus:ring-amber-200'
                }`}
              />
              {descError && (
                <p id={descErrId} className="mt-1 text-xs font-semibold text-red-600">
                  {descError}
                </p>
              )}
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Kategori
              </span>
              <div className="grid grid-cols-3 gap-2">
                {CATEGORY_OPTIONS.map((opt) => {
                  const active = category === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(opt.value)}
                      className={`min-h-[40px] rounded-xl border px-2 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-[#0d4715] bg-[#0d4715] text-white shadow-xs'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor={amountInputId} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Nominal (Rp) *
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-stone-500">
                  Rp
                </span>
                <input
                  ref={amountInputRef}
                  id={amountInputId}
                  type="text"
                  inputMode="numeric"
                  value={amountRaw}
                  onChange={(e) => setAmountRaw(e.target.value.replace(/\D/g, ''))}
                  onBlur={() => setTouchedAmount(true)}
                  placeholder="25000"
                  required
                  aria-invalid={amountError ? 'true' : 'false'}
                  aria-describedby={amountError ? amountErrId : undefined}
                  className={`w-full rounded-xl border bg-white py-2.5 pl-10 pr-3.5 text-sm font-bold tabular-nums text-stone-900 outline-none focus:ring-2 ${
                    amountError
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
                      : 'border-stone-300 focus:border-[#ed7a32] focus:ring-amber-200'
                  }`}
                />
              </div>
              {amountError && (
                <p id={amountErrId} className="mt-1 text-xs font-semibold text-red-600">
                  {amountError}
                </p>
              )}
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Sumber Pembayaran
              </span>
              <div className="grid grid-cols-3 gap-2">
                {PAYMENT_OPTIONS.map((opt) => {
                  const active = paymentMethod === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPaymentMethod(opt.value)}
                      className={`min-h-[40px] rounded-xl border px-2 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-[#ed7a32] bg-[#ed7a32] text-white shadow-xs'
                          : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={handleClose}
                disabled={isSubmitting}
                className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[44px] rounded-xl bg-[#ed7a32] px-5 text-xs font-extrabold text-white shadow-sm hover:bg-[#d66620] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? 'Menyimpan...' : 'Simpan Pengeluaran'}
              </button>
            </div>
          </form>

          <div className="md:col-span-5 md:relative md:min-h-0">
            <section
              aria-label="Belanja Hari Ini"
              className="flex max-h-80 flex-col rounded-xl border border-stone-200 bg-stone-50/80 p-3.5 md:absolute md:inset-0 md:max-h-none"
            >
            <div className="mb-3 flex shrink-0 items-center justify-between border-b border-stone-200 pb-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-stone-700">
                  Belanja Hari Ini
                </h3>
                <p className="text-[11px] font-bold tabular-nums text-amber-700">
                  Total: {formatRupiah(todayTotal)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadTodayExpenses()}
                disabled={isLoadingList}
                className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100 disabled:opacity-50"
              >
                {isLoadingList ? 'Memuat...' : 'Refresh'}
              </button>
            </div>

            {listError && (
              <p className="mb-2 shrink-0 rounded-lg bg-red-50 p-2 text-[11px] font-medium text-red-600">
                {listError}
              </p>
            )}

            {!isLoadingList && !listError && todayExpenses.length === 0 && (
              <p className="py-6 text-center text-xs text-stone-500">
                Belum ada pengeluaran mendadak tercatat hari ini.
              </p>
            )}

            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
              {todayExpenses.map((exp) => {
                const canVoidToday = Boolean(repository.voidExpense) && isSameLocalDay(exp.created_at);
                const isVoiding = voidingId === exp.id;
                return (
                  <li
                    key={exp.id}
                    className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words font-semibold text-stone-800">{exp.description}</span>
                      <span className="shrink-0 font-extrabold tabular-nums text-stone-900">
                        {formatRupiah(exp.amount)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-stone-600">
                      <span className="truncate">
                        {CATEGORY_LABELS[exp.category]} • {exp.payment_method} •{' '}
                        {new Date(exp.created_at).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {canVoidToday && (
                        <button
                          type="button"
                          data-testid={`void-expense-${exp.id}`}
                          disabled={isVoiding || voidingId !== null}
                          onClick={() => void handleVoidExpense(exp)}
                          className="shrink-0 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          {isVoiding ? 'Membatalkan...' : 'Batalkan'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            </section>
          </div>
        </div>
      </div>
    </dialog>
  );
}
