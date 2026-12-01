import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AdminDiscountSchema,
  type DiscountEntity,
  type DiscountScope,
  type DiscountType,
  type ProductEntity,
} from '@koncoku/shared';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { formatRupiah, formatWibTimestamp } from '../../utils/format';
import { useModalDialog } from './useModalDialog';

export interface DiscountsTabProps {
  discounts: DiscountEntity[];
  products: ProductEntity[];
  isLoading: boolean;
  onRefresh: () => Promise<void> | void;
  repository?: Pick<
    IPosRepository,
    'createDiscount' | 'updateDiscount' | 'deleteDiscount'
  >;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function toWibDatetimeLocal(ms: number): string {
  const shifted = new Date(ms + WIB_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function fromWibDatetimeLocal(val: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(val.trim());
  if (!match) return Number.NaN;
  return (
    Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      0,
      0
    ) - WIB_OFFSET_MS
  );
}

interface DiscountModalProps {
  isOpen: boolean;
  editingDiscount: DiscountEntity | null;
  products: ProductEntity[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
  repository: Pick<IPosRepository, 'createDiscount' | 'updateDiscount'>;
}

export const DiscountModal: React.FC<DiscountModalProps> = ({
  isOpen,
  editingDiscount,
  products,
  onClose,
  onSaved,
  repository,
}) => {
  const titleId = useId();
  const nameInputId = useId();
  const productSelectId = useId();
  const valueInputId = useId();
  const startInputId = useId();
  const endInputId = useId();
  const activeCheckId = useId();

  const [name, setName] = useState(editingDiscount?.name ?? '');
  const [scope, setScope] = useState<DiscountScope>(editingDiscount?.scope ?? 'PRODUCT');
  const [productId, setProductId] = useState<string>(
    editingDiscount?.product_id ?? products[0]?.id ?? ''
  );
  const [discountType, setDiscountType] = useState<DiscountType>(
    editingDiscount?.discount_type ?? 'PERCENTAGE'
  );
  const [discountValueRaw, setDiscountValueRaw] = useState<string>(
    editingDiscount ? String(editingDiscount.discount_value) : '10'
  );
  const [startStr, setStartStr] = useState<string>(() =>
    toWibDatetimeLocal(editingDiscount?.start_at ?? Date.now())
  );
  const [endStr, setEndStr] = useState<string>(() =>
    toWibDatetimeLocal(editingDiscount?.end_at ?? Date.now() + 7 * 24 * 60 * 60 * 1000)
  );
  const [isActive, setIsActive] = useState<boolean>(
    editingDiscount ? editingDiscount.is_active === 1 : true
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { dialogProps, requestClose } = useModalDialog(isOpen, onClose, isSubmitting);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    const parsedValue = Number.parseInt(discountValueRaw.replace(/\D/g, ''), 10);
    const startAt = fromWibDatetimeLocal(startStr);
    const endAt = fromWibDatetimeLocal(endStr);

    if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) {
      setFormError('Tanggal mulai dan berakhir promo wajib diisi dengan valid.');
      return;
    }

    const candidate = {
      name: name.trim(),
      scope,
      product_id: scope === 'PRODUCT' ? productId || null : null,
      discount_type: discountType,
      discount_value: Number.isNaN(parsedValue) ? 0 : parsedValue,
      start_at: startAt,
      end_at: endAt,
      is_active: (isActive ? 1 : 0) as 0 | 1,
    };

    const validation = AdminDiscountSchema.safeParse(candidate);
    if (!validation.success) {
      setFormError(validation.error.errors[0]?.message || 'Aturan diskon tidak valid');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingDiscount) {
        await repository.updateDiscount(editingDiscount.id, validation.data);
        await onSaved(`Promo "${validation.data.name}" berhasil diperbarui.`);
      } else {
        await repository.createDiscount(validation.data);
        await onSaved(`Promo "${validation.data.name}" berhasil ditambahkan.`);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan promo diskon');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      data-testid="discount-form-dialog"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl border border-stone-200 bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm open:flex open:flex-col max-h-[90dvh] overflow-hidden"
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#0a3810] bg-[#0d4715] px-6 py-4 text-white">
          <h2 id={titleId} className="text-base font-black text-white">
            {editingDiscount ? 'Edit Aturan Diskon / Promosi' : 'Tambah Diskon / Promosi Baru'}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Tutup modal diskon"
            className="rounded-xl border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/20"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
          <div>
            <label htmlFor={nameInputId} className="block font-bold text-stone-700 uppercase">
              Nama Promo / Diskon *
            </label>
            <input
              id={nameInputId}
              data-testid="discount-name-input"
              type="text"
              required
              maxLength={100}
              placeholder="Contoh: Happy Hour Latte 20%"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFormError(null);
              }}
              className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-medium text-stone-900"
            />
          </div>

          <fieldset className="space-y-1.5">
            <legend className="font-bold text-stone-700 uppercase">Cakupan Diskon</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5 font-bold text-stone-800 has-[:checked]:border-amber-600 has-[:checked]:bg-amber-50">
                <input
                  type="radio"
                  name="discount_scope"
                  value="PRODUCT"
                  checked={scope === 'PRODUCT'}
                  onChange={() => setScope('PRODUCT')}
                  className="accent-amber-600"
                />
                <span>Per Menu</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5 font-bold text-stone-800 has-[:checked]:border-amber-600 has-[:checked]:bg-amber-50">
                <input
                  type="radio"
                  name="discount_scope"
                  value="CART"
                  checked={scope === 'CART'}
                  onChange={() => setScope('CART')}
                  className="accent-amber-600"
                />
                <span>Per Keranjang</span>
              </label>
            </div>
          </fieldset>

          {scope === 'PRODUCT' && (
            <div>
              <label
                htmlFor={productSelectId}
                className="block font-bold text-stone-700 uppercase"
              >
                Menu Target Diskon *
              </label>
              <select
                id={productSelectId}
                data-testid="discount-product-select"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                required
                className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-medium text-stone-900"
              >
                <option value="">-- Pilih Menu --</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku} — {formatRupiah(p.sell_price)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <fieldset className="space-y-1.5">
              <legend className="font-bold text-stone-700 uppercase">Tipe Potongan</legend>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5 font-bold has-[:checked]:border-amber-600 has-[:checked]:bg-amber-50">
                  <input
                    type="radio"
                    name="discount_type"
                    value="PERCENTAGE"
                    checked={discountType === 'PERCENTAGE'}
                    onChange={() => setDiscountType('PERCENTAGE')}
                    className="accent-amber-600"
                  />
                  <span>Persen</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5 font-bold has-[:checked]:border-amber-600 has-[:checked]:bg-amber-50">
                  <input
                    type="radio"
                    name="discount_type"
                    value="FIXED"
                    checked={discountType === 'FIXED'}
                    onChange={() => setDiscountType('FIXED')}
                    className="accent-amber-600"
                  />
                  <span>Rupiah</span>
                </label>
              </div>
            </fieldset>

            <div>
              <label htmlFor={valueInputId} className="block font-bold text-stone-700 uppercase">
                {discountType === 'PERCENTAGE' ? 'Besar Persen *' : 'Nominal Potongan *'}
              </label>
              <input
                id={valueInputId}
                data-testid="discount-value-input"
                type="text"
                inputMode="numeric"
                required
                value={discountValueRaw}
                onChange={(e) => {
                  setDiscountValueRaw(e.target.value.replace(/\D/g, ''));
                  setFormError(null);
                }}
                className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-mono font-bold text-stone-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={startInputId} className="block font-bold text-stone-700 uppercase">
                Mulai Berlaku *
              </label>
              <input
                id={startInputId}
                data-testid="discount-start-input"
                type="datetime-local"
                required
                value={startStr}
                onChange={(e) => setStartStr(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-sans font-medium text-stone-900"
              />
            </div>

            <div>
              <label htmlFor={endInputId} className="block font-bold text-stone-700 uppercase">
                Berakhir Pada *
              </label>
              <input
                id={endInputId}
                data-testid="discount-end-input"
                type="datetime-local"
                required
                value={endStr}
                onChange={(e) => setEndStr(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-stone-300 px-3 py-2 font-sans font-medium text-stone-900"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id={activeCheckId}
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded accent-amber-600"
            />
            <label htmlFor={activeCheckId} className="font-bold text-stone-800 cursor-pointer">
              Aktifkan promo ini sekarang
            </label>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="rounded-xl border border-stone-200 px-4 py-2 font-bold text-stone-600 hover:bg-stone-50"
            >
              Batal
            </button>
            <button
              type="submit"
              data-testid="save-discount-button"
              disabled={isSubmitting}
              className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Promo'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
};

export const DiscountsTab: React.FC<DiscountsTabProps> = ({
  discounts,
  products,
  isLoading,
  onRefresh,
  repository = posRepository,
}) => {
  const tableTitleId = useId();
  const [modalKey, setModalKey] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<DiscountEntity | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyDiscountIds, setBusyDiscountIds] = useState<Record<string, boolean>>({});
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const productNameById = useMemo(() => {
    const map = new Map<string, ProductEntity>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const handleOpenCreate = () => {
    setEditingDiscount(null);
    setModalKey((k) => k + 1);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (discount: DiscountEntity) => {
    setEditingDiscount(discount);
    setModalKey((k) => k + 1);
    setIsModalOpen(true);
  };

  const handleToggleActive = async (discount: DiscountEntity) => {
    if (busyDiscountIds[discount.id]) return;
    setBusyDiscountIds((prev) => ({ ...prev, [discount.id]: true }));
    setActionError(null);
    setStatusNotice(null);
    try {
      const next = discount.is_active === 1 ? 0 : 1;
      await repository.updateDiscount(discount.id, { is_active: next });
      if (!isMountedRef.current) return;
      setStatusNotice(
        `Promo "${discount.name}" ${next === 1 ? 'diaktifkan' : 'dinonaktifkan'}.`
      );
      await onRefresh();
    } catch (err) {
      if (!isMountedRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Gagal mengubah status promo');
    } finally {
      if (isMountedRef.current) {
        setBusyDiscountIds((prev) => {
          const nextState = { ...prev };
          delete nextState[discount.id];
          return nextState;
        });
      }
    }
  };

  const handleDelete = async (discount: DiscountEntity) => {
    if (busyDiscountIds[discount.id]) return;
    setBusyDiscountIds((prev) => ({ ...prev, [discount.id]: true }));
    setActionError(null);
    setStatusNotice(null);
    try {
      const res = await repository.deleteDiscount(discount.id);
      if (!isMountedRef.current) return;
      setStatusNotice(
        res.mode === 'SOFT_DEACTIVATED'
          ? `Promo "${discount.name}" dinonaktifkan karena sudah tercatat di transaksi.`
          : `Promo "${discount.name}" dihapus permanen.`
      );
      await onRefresh();
    } catch (err) {
      if (!isMountedRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Gagal menghapus promo');
    } finally {
      if (isMountedRef.current) {
        setBusyDiscountIds((prev) => {
          const nextState = { ...prev };
          delete nextState[discount.id];
          return nextState;
        });
      }
    }
  };

  const now = Date.now();

  return (
    <div className="space-y-6" data-testid="owner-discounts-section">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div>
          <h2 id={tableTitleId} className="text-sm font-black text-stone-900 uppercase tracking-wider">
            Manajemen Diskon &amp; Promosi
          </h2>
          <p className="mt-0.5 text-xs text-stone-600">
            Atur promo harga coret per menu (`PRODUCT`) dan potongan checkout per keranjang (`CART`).
            Jika terstack, diskon menu dihitung lebih dulu.
          </p>
        </div>

        <button
          type="button"
          data-testid="add-discount-button"
          onClick={handleOpenCreate}
          className="flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 active:scale-95 transition-all"
        >
          <span>＋</span>
          <span>Tambah Promo Baru</span>
        </button>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800"
        >
          {statusNotice}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700"
        >
          {actionError}
        </div>
      )}

      <div className="rounded-3xl border border-stone-200 bg-white shadow-sm overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={tableTitleId}
          className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)] min-h-[260px]"
        >
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200">
              <tr className="font-bold text-stone-600 uppercase tracking-wider">
                <th scope="col" className="py-3.5 px-4 bg-stone-50">Nama Promo</th>
                <th scope="col" className="py-3.5 px-4 bg-stone-50">Cakupan &amp; Target</th>
                <th scope="col" className="py-3.5 px-4 bg-stone-50 text-right">Potongan</th>
                <th scope="col" className="py-3.5 px-4 bg-stone-50">Periode Aktif (WIB)</th>
                <th scope="col" className="py-3.5 px-4 bg-stone-50 text-center">Status</th>
                <th scope="col" className="py-3.5 px-4 bg-stone-50 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-500">
                    Memuat daftar promosi...
                  </td>
                </tr>
              ) : discounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-500">
                    Belum ada aturan diskon. Klik &ldquo;Tambah Promo Baru&rdquo; untuk membuat promo.
                  </td>
                </tr>
              ) : (
                discounts.map((d) => {
                  const targetProduct = d.product_id ? productNameById.get(d.product_id) : undefined;
                  const statusLabel =
                    d.is_active === 0
                      ? { text: 'Nonaktif', cls: 'bg-stone-100 text-stone-600' }
                      : now < d.start_at
                        ? { text: 'Terjadwal', cls: 'bg-amber-100 text-amber-800' }
                        : now > d.end_at
                          ? { text: 'Kadaluarsa', cls: 'bg-rose-100 text-rose-700' }
                          : { text: 'Aktif Sekarang', cls: 'bg-emerald-100 text-emerald-800' };

                  return (
                    <tr key={d.id} className="hover:bg-stone-50/70">
                      <td className="py-3 px-4 font-bold text-stone-900">{d.name}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            d.scope === 'PRODUCT'
                              ? 'bg-coffee-50 text-coffee-800 border border-coffee-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {d.scope === 'PRODUCT' ? 'PER MENU' : 'PER KERANJANG'}
                        </span>
                        {d.scope === 'PRODUCT' && (
                          <div className="mt-0.5 text-[11px] font-semibold text-stone-700">
                            {targetProduct?.name || d.product_id || '-'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-stone-900">
                        {d.discount_type === 'PERCENTAGE'
                          ? `${d.discount_value}%`
                          : formatRupiah(d.discount_value)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-stone-600">
                        <div>Mulai: {formatWibTimestamp(d.start_at)}</div>
                        <div>Akhir: {formatWibTimestamp(d.end_at)}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusLabel.cls}`}
                        >
                          {statusLabel.text}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busyDiscountIds[d.id])}
                            onClick={() => void handleToggleActive(d)}
                            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                          >
                            {busyDiscountIds[d.id]
                              ? '...'
                              : d.is_active === 1
                                ? 'Nonaktifkan'
                                : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyDiscountIds[d.id])}
                            onClick={() => handleOpenEdit(d)}
                            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyDiscountIds[d.id])}
                            onClick={() => void handleDelete(d)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            Hapus
                          </button>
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

      {isModalOpen && (
        <DiscountModal
          key={modalKey}
          isOpen={isModalOpen}
          editingDiscount={editingDiscount}
          products={products}
          onClose={() => setIsModalOpen(false)}
          onSaved={async (msg) => {
            setStatusNotice(msg);
            await onRefresh();
          }}
          repository={repository}
        />
      )}
    </div>
  );
};
