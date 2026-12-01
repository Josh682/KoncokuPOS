import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CreateExpenseSchema,
  generateUUIDv7,
  type ExpenseCategory,
  type ExpenseEntity,
  type PaymentMethod,
} from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { isAbortError } from '../../utils/async';
import {
  dateStrToWibEndMs,
  dateStrToWibStartMs,
  formatRupiah,
  formatWibTimestamp,
  todayWibDateStr,
} from '../../utils/format';

export interface InventoryExpensesSectionProps {
  onExpenseCreated?: () => Promise<void> | void;
  repository?: Pick<IPosRepository, 'createExpense' | 'getExpenses'>;
}

const EXPENSE_CAT_LABELS: Record<ExpenseCategory, string> = {
  OPERATIONAL: 'Operasional Toko',
  SUPPLIES: 'Bahan Baku & Stok',
  OTHER: 'Keperluan Lainnya',
};

const PAYMENT_OPTIONS: ReadonlyArray<{ value: PaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Tunai' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'TRANSFER', label: 'Transfer' },
];

export const InventoryExpensesSection: React.FC<InventoryExpensesSectionProps> = ({
  onExpenseCreated,
  repository = posRepository,
}) => {
  const headingId = useId();
  const descInputId = useId();
  const categorySelectId = useId();
  const amountInputId = useId();
  const paymentSelectId = useId();

  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('OPERATIONAL');
  const [amountRaw, setAmountRaw] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateUUIDv7());

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState(() =>
    todayWibDateStr(Date.now() - 6 * 24 * 60 * 60 * 1000)
  );
  const [toDate, setToDate] = useState(() => todayWibDateStr());
  const [expenses, setExpenses] = useState<ExpenseEntity[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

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

  const loadExpenses = useCallback(
    async (externalSignal?: AbortSignal) => {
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

      setIsLoadingList(true);
      setListError(null);
      try {
        const fromMs = dateStrToWibStartMs(fromDate);
        const toMs = dateStrToWibEndMs(toDate);
        const res = await repository.getExpenses(fromMs, toMs, controller.signal);
        if (!isMountedRef.current || controller.signal.aborted || seq !== loadSeqRef.current) return;
        setExpenses(res.expenses);
        setTotalAmount(res.total_amount);
      } catch (err) {
        if (!isMountedRef.current || controller.signal.aborted || isAbortError(err)) return;
        setListError(err instanceof Error ? err.message : 'Gagal memuat riwayat pengeluaran');
      } finally {
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
        }
        if (isMountedRef.current && seq === loadSeqRef.current) {
          setIsLoadingList(false);
        }
      }
    },
    [fromDate, toDate, repository]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadExpenses(controller.signal);
    return () => controller.abort();
  }, [loadExpenses]);

  const parsedAmount = useMemo(() => {
    const digits = amountRaw.replace(/\D/g, '');
    if (!digits) return 0;
    const n = Number.parseInt(digits, 10);
    return Number.isSafeInteger(n) ? n : 0;
  }, [amountRaw]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);
    setFormSuccess(null);

    const candidate = {
      idempotency_key: idempotencyKey,
      description: description.trim(),
      category,
      amount: parsedAmount,
      payment_method: paymentMethod,
    };

    const parsed = CreateExpenseSchema.safeParse(candidate);
    if (!parsed.success) {
      setFormError(parsed.error.errors[0]?.message || 'Data pengeluaran tidak valid');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await repository.createExpense(parsed.data);
      if (!isMountedRef.current) return;
      setExpenses((prev) => [created, ...prev]);
      setTotalAmount((prev) => prev + created.amount);
      setDescription('');
      setAmountRaw('');
      setIdempotencyKey(generateUUIDv7());
      setFormSuccess(
        `Pengeluaran "${created.description}" (${formatRupiah(created.amount)}) dicatat ke buku kas.`
      );
      await onExpenseCreated?.();
    } catch (err) {
      if (!isMountedRef.current) return;
      setFormError(err instanceof Error ? err.message : 'Gagal mencatat pengeluaran');
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <section
      data-testid="owner-inventory-expenses-subpanel"
      className="rounded-2xl border border-stone-200 bg-white p-5 shadow-card space-y-5 owner-panel-containment"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 pb-4">
        <h2 id={headingId} className="text-sm font-semibold text-stone-900">
          Belanja &amp; Pengeluaran Mendadak
        </h2>

        <div className="rounded-xl border border-stone-200 bg-[#FAF8F4] px-4 py-2 text-right">
          <div className="text-xs font-medium text-stone-500">Total Periode Dipilih</div>
          <div className="font-mono text-sm font-semibold text-rose-700 tabular-nums">
            {formatRupiah(totalAmount)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form Input Expense */}
        <form onSubmit={handleSubmit} className="lg:col-span-1 space-y-3 text-xs">
          <div>
            <label htmlFor={descInputId} className="block font-medium text-stone-700">
              Keterangan Belanja *
            </label>
            <input
              id={descInputId}
              data-testid="owner-expense-description-input"
              type="text"
              required
              placeholder="Beli 3 galon air mineral"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor={categorySelectId} className="block font-medium text-stone-700">
                Kategori
              </label>
              <select
                id={categorySelectId}
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-900"
              >
                {Object.entries(EXPENSE_CAT_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={paymentSelectId} className="block font-medium text-stone-700">
                Sumber Kas
              </label>
              <select
                id={paymentSelectId}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-900"
              >
                {PAYMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={amountInputId} className="block font-medium text-stone-700">
              Nominal Pengeluaran *
            </label>
            <input
              id={amountInputId}
              data-testid="owner-expense-amount-input"
              type="text"
              inputMode="numeric"
              required
              placeholder="25000"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value.replace(/\D/g, ''))}
              className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 font-mono text-sm font-medium text-stone-900 tabular-nums"
            />
            {parsedAmount > 0 && (
              <span className="mt-1 block font-mono text-xs text-stone-500 tabular-nums">
                Terbaca: {formatRupiah(parsedAmount)}
              </span>
            )}
          </div>

          {formError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 font-medium text-rose-700">
              {formError}
            </div>
          )}

          {formSuccess && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 font-medium text-[#0d4715]">
              {formSuccess}
            </div>
          )}

          <button
            type="submit"
            data-testid="owner-submit-expense-button"
            disabled={isSubmitting}
            className="h-10 w-full rounded-lg bg-[#0d4715] font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop disabled:opacity-50"
          >
            {isSubmitting ? 'Menyimpan...' : 'Catat Pengeluaran Owner'}
          </button>
        </form>

        {/* Append-Only Expense History Table */}
        <div className="lg:col-span-2 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Tanggal awal pengeluaran"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-xl border border-stone-300 px-2.5 py-1.5 font-medium"
              />
              <span className="text-stone-400">s/d</span>
              <input
                type="date"
                aria-label="Tanggal akhir pengeluaran"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-xl border border-stone-300 px-2.5 py-1.5 font-medium"
              />
              <button
                type="button"
                onClick={() => void loadExpenses()}
                disabled={isLoadingList}
                className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 font-bold text-stone-700 hover:bg-stone-100"
              >
                {isLoadingList ? 'Memuat...' : 'Filter'}
              </button>
            </div>
          </div>

          {listError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 font-semibold text-red-700">
              {listError}
            </div>
          )}

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={headingId}
            className="overflow-x-auto max-h-72 rounded-2xl border border-stone-200"
          >
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200">
                <tr className="font-bold text-stone-600 uppercase">
                  <th scope="col" className="py-2.5 px-3 bg-stone-50">Waktu</th>
                  <th scope="col" className="py-2.5 px-3 bg-stone-50">Keterangan</th>
                  <th scope="col" className="py-2.5 px-3 bg-stone-50">Kategori / Kas</th>
                  <th scope="col" className="py-2.5 px-3 bg-stone-50">Pencatat</th>
                  <th scope="col" className="py-2.5 px-3 bg-stone-50 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-stone-500">
                      Belum ada catatan belanja mendadak pada periode ini.
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-stone-50/60">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-stone-600">
                        {formatWibTimestamp(exp.created_at)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-stone-900">{exp.description}</td>
                      <td className="py-2.5 px-3 text-[11px] text-stone-700">
                        {EXPENSE_CAT_LABELS[exp.category] || exp.category} •{' '}
                        <span className="font-mono font-bold">{exp.payment_method}</span>
                      </td>
                      <td className="py-2.5 px-3 text-stone-600">
                        {exp.created_by_name_snapshot}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-700">
                        {formatRupiah(exp.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};
