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
      className="space-y-6"
      data-testid="owner-inventory-section"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form Penyesuaian Stok (Restock / Opname) */}
        <div className="lg:col-span-1 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
            Form Mutasi &amp; Opname
          </h2>

          <form onSubmit={onSubmitAdjust} className="mt-5 space-y-4 text-xs">
            {/* Select Product */}
            <div>
              <label
                htmlFor="adjust-product-select"
                className="block font-bold text-stone-700 uppercase tracking-wider"
              >
                Pilih Produk
              </label>
              <select
                id="adjust-product-select"
                value={adjustProductId}
                onChange={(e) => onChangeProductId(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              >
                <option value="">-- Pilih Produk --</option>
                {trackedStockProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — Stok: {p.stock_qty} {formatStockUnit(p.unit)}
                  </option>
                ))}
              </select>
            </div>

            {/* Operation Type: RESTOCK vs OPNAME_ADJUST */}
            <div>
              <span className="block font-bold text-stone-700 uppercase tracking-wider">
                Jenis Operasi Mutasi
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeType('RESTOCK')}
                  className={`rounded-xl p-2.5 font-bold transition-all border ${
                    adjustChangeType === 'RESTOCK'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                      : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  RESTOCK
                </button>
                <button
                  type="button"
                  onClick={() => onChangeType('OPNAME_ADJUST')}
                  className={`rounded-xl p-2.5 font-bold transition-all border ${
                    adjustChangeType === 'OPNAME_ADJUST'
                      ? 'bg-coffee-50 border-coffee-600 text-coffee-900'
                      : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  OPNAME
                </button>
              </div>
            </div>

            {/* Amount */}
            <div>
              <label
                htmlFor="adjust-amount-input"
                className="block font-bold text-stone-700 uppercase tracking-wider"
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
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-mono text-base font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            {/* Notes */}
            <div>
              <label
                htmlFor="adjust-notes-input"
                className="block font-bold text-stone-700 uppercase tracking-wider"
              >
                Catatan Mutasi
              </label>
              <input
                id="adjust-notes-input"
                type="text"
                placeholder="Contoh: Kiriman supplier 5kg, Opname shift malam"
                value={adjustNotes}
                onChange={(e) => onChangeNotes(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            {adjustErrorMessage && (
              <div className="rounded-xl bg-red-50 p-2.5 font-semibold text-red-600 border border-red-200">
                {adjustErrorMessage}
              </div>
            )}

            {adjustSuccessMessage && (
              <div className="rounded-xl bg-emerald-50 p-2.5 font-semibold text-emerald-700 border border-emerald-200">
                {adjustSuccessMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isAdjusting}
              className="w-full rounded-xl bg-stone-900 py-3 font-bold text-white shadow-sm hover:bg-stone-800 transition-all disabled:opacity-50 active:scale-95"
            >
              {isAdjusting ? 'Menyimpan Mutasi...' : 'Eksekusi Mutasi Stok'}
            </button>
          </form>
        </div>

        {/* Buku Besar inventory_logs */}
        <div className="lg:col-span-2 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between pb-3 border-b border-stone-100">
            <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
              Riwayat Buku Besar Stok
            </h2>
            <span className="text-xs text-stone-600 font-mono">20 Entri Terakhir</span>
          </div>

          <div className="mt-4 overflow-x-auto overflow-y-auto max-h-[calc(100vh-320px)] min-h-[300px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-100 shadow-xs">
                <tr className="font-bold text-stone-600 uppercase">
                  <th className="py-2.5 px-3 bg-stone-50">Waktu</th>
                  <th className="py-2.5 px-3 bg-stone-50">Produk</th>
                  <th className="py-2.5 px-3 bg-stone-50 text-center">Tipe</th>
                  <th className="py-2.5 px-3 bg-stone-50 text-right">Delta</th>
                  <th className="py-2.5 px-3 bg-stone-50 text-right">Stok Akhir</th>
                  <th className="py-2.5 px-3 bg-stone-50">Catatan / Pencatat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 font-medium">
                {!recentInventoryLogs || recentInventoryLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-stone-400">
                      Belum ada riwayat mutasi stok
                    </td>
                  </tr>
                ) : (
                  recentInventoryLogs.map((log) => {
                    const isPositive = log.qty_delta > 0;
                    return (
                      <tr key={log.id} className="hover:bg-stone-50/50">
                        <td className="py-2.5 px-3 font-mono text-[11px] text-stone-600">
                          {formatWibTimestamp(log.created_at)}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-stone-900">{log.product_name}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              log.change_type === 'RESTOCK'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : log.change_type === 'OPNAME_ADJUST'
                                ? 'bg-coffee-50 text-coffee-800 border border-coffee-200'
                                : log.change_type === 'VOID_RETURN'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            {log.change_type}
                          </span>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-bold ${
                            isPositive ? 'text-emerald-600' : 'text-stone-700'
                          }`}
                        >
                          {isPositive ? `+${log.qty_delta}` : log.qty_delta}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-stone-900">
                          {log.stock_after}
                        </td>
                        <td className="py-2.5 px-3 text-stone-600">
                          <div>{log.notes || '-'}</div>
                          <div className="text-[10px] text-stone-600">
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
