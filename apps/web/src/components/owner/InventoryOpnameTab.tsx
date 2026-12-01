import React from 'react';
import type { AdminReportSummary, ProductEntity } from '@koncoku/shared';
import { formatStockUnit, formatWibTimestamp } from '../../utils/format';
import { InventoryExpensesSection } from './InventoryExpensesSection';

export interface InventoryOpnameTabProps {
  trackedStockProducts: ProductEntity[];
  recentInventoryLogs: AdminReportSummary['recent_inventory_logs'] | undefined;
  adjustProductId: string;
  adjustChangeType: 'RESTOCK' | 'OPNAME_ADJUST';
  adjustAmount: number;
  adjustNotes: string;
  adjustErrorMessage: string | null;
  adjustSuccessMessage: string | null;
  isAdjusting: boolean;
  onChangeProductId: (value: string) => void;
  onChangeType: (value: 'RESTOCK' | 'OPNAME_ADJUST') => void;
  onChangeAmount: (value: number) => void;
  onChangeNotes: (value: string) => void;
  onSubmitAdjust: (e: React.FormEvent) => void;
  onExpenseCreated: () => void;
}

export const InventoryOpnameTab: React.FC<InventoryOpnameTabProps> = ({
  trackedStockProducts,
  recentInventoryLogs,
  adjustProductId,
  adjustChangeType,
  adjustAmount,
  adjustNotes,
  adjustErrorMessage,
  adjustSuccessMessage,
  isAdjusting,
  onChangeProductId,
  onChangeType,
  onChangeAmount,
  onChangeNotes,
  onSubmitAdjust,
  onExpenseCreated,
}) => {
  return (
    <div
      id="owner-panel-inventory"
      role="tabpanel"
      aria-labelledby="owner-tab-inventory"
      className="space-y-6 unslop-enter"
      data-testid="owner-inventory-section"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form Penyesuaian Stok (Restock / Opname) */}
        <div className="lg:col-span-1 rounded-2xl border border-stone-200 bg-white p-5 shadow-card">
          <h2 className="text-sm font-semibold text-stone-900">
            Form Mutasi &amp; Opname
          </h2>

          <form onSubmit={onSubmitAdjust} className="mt-4 space-y-4 text-xs">
            {/* Select Product */}
            <div>
              <label
                htmlFor="adjust-product-select"
                className="block font-medium text-stone-700"
              >
                Pilih Produk
              </label>
              <select
                id="adjust-product-select"
                value={adjustProductId}
                onChange={(e) => onChangeProductId(e.target.value)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-900"
              >
                <option value="">Pilih produk</option>
                {trackedStockProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — Stok: {p.stock_qty} {formatStockUnit(p.unit)}
                  </option>
                ))}
              </select>
            </div>

            {/* Operation Type: RESTOCK vs OPNAME_ADJUST */}
            <div>
              <span className="block font-medium text-stone-700">
                Jenis Operasi Mutasi
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeType('RESTOCK')}
                  className={`h-9 rounded-lg font-medium transition-[background-color,border-color,color] duration-150 ease-unslop border ${
                    adjustChangeType === 'RESTOCK'
                      ? 'bg-emerald-50 border-[#0d4715] text-[#0d4715]'
                      : 'bg-[#FAF8F4] border-stone-200 text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  Restock
                </button>
                <button
                  type="button"
                  onClick={() => onChangeType('OPNAME_ADJUST')}
                  className={`h-9 rounded-lg font-medium transition-[background-color,border-color,color] duration-150 ease-unslop border ${
                    adjustChangeType === 'OPNAME_ADJUST'
                      ? 'bg-coffee-50 border-coffee-600 text-coffee-900'
                      : 'bg-[#FAF8F4] border-stone-200 text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  Opname
                </button>
              </div>
            </div>

            {/* Amount */}
            <div>
              <label
                htmlFor="adjust-amount-input"
                className="block font-medium text-stone-700"
              >
                {adjustChangeType === 'RESTOCK'
                  ? 'Jumlah Stok Ditambahkan'
                  : 'Hasil Hitung Fisik Terkini'}
              </label>
              <input
                id="adjust-amount-input"
                type="number"
                step="any"
                min="0"
                value={adjustAmount}
                onChange={(e) => onChangeAmount(Number(e.target.value))}
                className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 font-mono text-sm font-medium text-stone-900 tabular-nums"
              />
            </div>

            {/* Notes */}
            <div>
              <label
                htmlFor="adjust-notes-input"
                className="block font-medium text-stone-700"
              >
                Catatan Mutasi
              </label>
              <input
                id="adjust-notes-input"
                type="text"
                placeholder="Kiriman supplier 5kg atau opname shift malam"
                value={adjustNotes}
                onChange={(e) => onChangeNotes(e.target.value)}
                className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400"
              />
            </div>

            {adjustErrorMessage && (
              <div className="rounded-lg bg-rose-50 p-3 font-medium text-rose-700 border border-rose-200">
                {adjustErrorMessage}
              </div>
            )}

            {adjustSuccessMessage && (
              <div className="rounded-lg bg-emerald-50 p-3 font-medium text-[#0d4715] border border-emerald-200">
                {adjustSuccessMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isAdjusting}
              className="h-10 w-full rounded-lg bg-[#0d4715] font-medium text-white shadow-xs hover:bg-[#0a3810] transition-[background-color,transform] duration-150 ease-unslop disabled:opacity-50 active:scale-[0.98]"
            >
              {isAdjusting ? 'Menyimpan Mutasi...' : 'Simpan Mutasi Stok'}
            </button>
          </form>
        </div>

        {/* Buku Besar inventory_logs */}
        <div className="lg:col-span-2 rounded-2xl border border-stone-200 bg-white p-5 shadow-card overflow-hidden">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200/80">
            <h2 className="text-sm font-semibold text-stone-900">
              Riwayat Buku Besar Stok
            </h2>
            <span className="text-xs text-stone-500 font-mono">20 Entri Terakhir</span>
          </div>

          <div className="mt-4 overflow-x-auto overflow-y-auto max-h-[calc(100dvh-310px)] min-h-[280px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-[#FAF8F4] border-b border-stone-200">
                <tr className="font-medium text-stone-600">
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4]">Waktu</th>
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4]">Produk</th>
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4] text-center">Tipe</th>
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4] text-right">Delta</th>
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4] text-right">Stok Akhir</th>
                  <th className="py-2.5 px-3 font-medium bg-[#FAF8F4]">Catatan / Pencatat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/60">
                {!recentInventoryLogs || recentInventoryLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-stone-500">
                      Belum ada riwayat mutasi stok.
                    </td>
                  </tr>
                ) : (
                  recentInventoryLogs.map((log) => {
                    const isPositive = log.qty_delta > 0;
                    return (
                      <tr key={log.id} className="hover:bg-[#FAF8F4] transition-colors duration-150">
                        <td className="py-2.5 px-3 font-mono text-xs text-stone-600 whitespace-nowrap">
                          {formatWibTimestamp(log.created_at)}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-stone-900">{log.product_name}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-medium ${
                              log.change_type === 'RESTOCK'
                                ? 'bg-emerald-50 text-[#0d4715] border border-emerald-200'
                                : log.change_type === 'OPNAME_ADJUST'
                                ? 'bg-coffee-50 text-coffee-800 border border-coffee-200'
                                : log.change_type === 'VOID_RETURN'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            {log.change_type}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-medium tabular-nums ${
                            isPositive ? 'text-[#0d4715]' : 'text-stone-700'
                          }`}
                        >
                          {isPositive ? `+${log.qty_delta}` : log.qty_delta}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-stone-900">
                          {log.stock_after}
                        </td>
                        <td className="py-2.5 px-3 text-stone-600">
                          <div>{log.notes || '-'}</div>
                          <div className="text-[11px] text-stone-500">
                            Oleh: {log.created_by_name}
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
      </div>

      {/* Sub-panel Belanja Mendadak (Ringkas dalam Tab Restock & Stok Opname) */}
      <InventoryExpensesSection onExpenseCreated={onExpenseCreated} />
    </div>
  );
};
