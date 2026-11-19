import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatRupiah } from '../../utils/format';

export interface CustomMenuModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddCustomItem: (name: string, price: number, qty: number, notes?: string) => boolean;
}

export function CustomMenuModal({ isOpen, onClose, onAddCustomItem }: CustomMenuModalProps) {
  const titleId = useId();
  const nameId = useId();
  const nameHintId = useId();
  const nameErrId = useId();
  const priceId = useId();
  const priceHintId = useId();
  const priceErrId = useId();
  const notesId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [priceRaw, setPriceRaw] = useState('');
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  const [touchedName, setTouchedName] = useState(false);
  const [touchedPrice, setTouchedPrice] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
      dialog.showModal();
    }
    setName('');
    setPriceRaw('');
    setQty(1);
    setNotes('');
    setTouchedName(false);
    setTouchedPrice(false);
    setSubmitAttempted(false);
  }, [isOpen]);

  const parsedPrice = useMemo(() => {
    const digits = priceRaw.replace(/\D/g, '');
    if (!digits) return 0;
    const n = Number.parseInt(digits, 10);
    return Number.isSafeInteger(n) ? n : 0;
  }, [priceRaw]);

  const trimmedName = name.trim();

  const nameError = useMemo(() => {
    if (!touchedName && !submitAttempted) return null;
    if (trimmedName.length === 0) return 'Nama menu custom wajib diisi';
    if (trimmedName.length > 100) return 'Nama menu custom maksimal 100 karakter';
    return null;
  }, [touchedName, submitAttempted, trimmedName]);

  const priceError = useMemo(() => {
    if (!touchedPrice && !submitAttempted) return null;
    if (!Number.isInteger(parsedPrice) || parsedPrice <= 0) {
      return 'Harga satuan wajib bilangan bulat lebih dari Rp 0';
    }
    return null;
  }, [touchedPrice, submitAttempted, parsedPrice]);

  if (!isOpen) return null;

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open && typeof dialog.close === 'function') {
      dialog.close();
    }
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setTouchedName(true);
    setTouchedPrice(true);

    if (trimmedName.length === 0 || trimmedName.length > 100) {
      nameInputRef.current?.focus();
      return;
    }
    if (!Number.isInteger(parsedPrice) || parsedPrice <= 0) {
      priceInputRef.current?.focus();
      return;
    }

    const ok = onAddCustomItem(trimmedName, parsedPrice, qty, notes.trim() || undefined);
    if (ok) {
      handleClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          handleClose();
        }
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-stone-200 bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-stone-900/60 backdrop:backdrop-blur-xs open:flex open:flex-col overflow-hidden"
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col">
        <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-base font-extrabold text-stone-900">
              Tambah Menu Custom
            </h2>
            <p className="text-xs text-stone-500">
              Item dadakan di luar daftar menu utama kasir.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup modal menu custom"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            Hanya berlaku untuk <span className="font-bold">1 keranjang aktif</span> (1x pesanan) dan tidak ditambahkan ke katalog permanen.
          </div>

          <div>
            <label htmlFor={nameId} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
              Nama Menu Custom *
            </label>
            <input
              ref={nameInputRef}
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setTouchedName(true)}
              placeholder="Contoh: Request Latte Gula Aren Extra Shot"
              maxLength={100}
              required
              aria-invalid={nameError ? 'true' : 'false'}
              aria-describedby={nameError ? `${nameHintId} ${nameErrId}` : nameHintId}
              className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-stone-900 outline-none focus:ring-2 ${
                nameError
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
                  : 'border-stone-300 focus:border-amber-600 focus:ring-amber-200'
              }`}
            />
            <p id={nameHintId} className="mt-1 text-[11px] text-stone-400">
              Maksimal 100 karakter, tercetak langsung pada struk pelanggan.
            </p>
            {nameError && (
              <p id={nameErrId} className="mt-1 text-xs font-semibold text-red-600">
                {nameError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={priceId} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Harga Satuan (Rp) *
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-500">
                  Rp
                </span>
                <input
                  ref={priceInputRef}
                  id={priceId}
                  type="text"
                  inputMode="numeric"
                  value={priceRaw}
                  onChange={(e) => setPriceRaw(e.target.value.replace(/\D/g, ''))}
                  onBlur={() => setTouchedPrice(true)}
                  placeholder="32000"
                  required
                  aria-invalid={priceError ? 'true' : 'false'}
                  aria-describedby={priceError ? `${priceHintId} ${priceErrId}` : priceHintId}
                  className={`w-full rounded-xl border bg-white py-2.5 pl-9 pr-3 text-sm font-bold tabular-nums text-stone-900 outline-none focus:ring-2 ${
                    priceError
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
                      : 'border-stone-300 focus:border-amber-600 focus:ring-amber-200'
                  }`}
                />
              </div>
              <p id={priceHintId} className="mt-1 text-[11px] text-stone-400">
                {parsedPrice > 0 ? formatRupiah(parsedPrice) : 'Bilangan bulat > Rp 0'}
              </p>
              {priceError && (
                <p id={priceErrId} className="mt-1 text-xs font-semibold text-red-600">
                  {priceError}
                </p>
              )}
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
                Jumlah
              </span>
              <div className="flex h-[42px] items-center justify-between rounded-xl border border-stone-300 bg-stone-50 px-2">
                <button
                  type="button"
                  onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                  aria-label="Kurangi jumlah menu custom"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white font-bold text-stone-700 hover:bg-stone-100"
                >
                  −
                </button>
                <span className="text-sm font-extrabold tabular-nums text-stone-900">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((prev) => prev + 1)}
                  aria-label="Tambah jumlah menu custom"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-600 font-bold text-white hover:bg-amber-700"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor={notesId} className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-600">
              Catatan Barista (Opsional)
            </label>
            <input
              id={notesId}
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Ice less, cup terpisah"
              maxLength={120}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-200"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-stone-200 bg-stone-50 px-5 py-3.5">
          <div>
            <span className="block text-[10px] font-semibold uppercase text-stone-500">Subtotal Item</span>
            <span className="text-base font-extrabold tabular-nums text-amber-700">
              {formatRupiah(parsedPrice * qty)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 text-xs font-bold text-stone-700 hover:bg-stone-100"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-amber-600 px-5 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700"
            >
              Tambah ke Keranjang
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
