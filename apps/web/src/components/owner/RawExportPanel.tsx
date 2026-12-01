import React, { useState } from 'react';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { exportRawSalesToXlsx } from '../../utils/excelUtils';
import { dateStrToWibEndMs, dateStrToWibStartMs } from '../../utils/format';

export interface RawExportPanelProps {
  fromDate: string;
  toDate: string;
  repository?: Pick<IPosRepository, 'getRawReportExport'>;
}

export const RawExportPanel: React.FC<RawExportPanelProps> = ({
  fromDate,
  toDate,
  repository = posRepository,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleExport = async () => {
    setIsExporting(true);
    setFeedback(null);
    try {
      const fromMs = dateStrToWibStartMs(fromDate);
      const toMs = dateStrToWibEndMs(toDate);
      const res = await repository.getRawReportExport(fromMs, toMs);

      if (!res.rows || res.rows.length === 0) {
        setFeedback({
          type: 'err',
          text: `Tidak ada transaksi COMPLETED pada periode ${fromDate} s/d ${toDate}.`,
        });
        return;
      }

      const filename = `koncoku-laporan-raw-${fromDate}-sd-${toDate}.xlsx`;
      await exportRawSalesToXlsx(res.rows, filename);
      setFeedback({
        type: 'ok',
        text: `Berhasil mengekspor ${res.rows.length} baris ke ${filename}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengekspor laporan Excel',
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        data-testid="export-raw-excel-button"
        disabled={isExporting}
        onClick={() => void handleExport()}
        className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50 active:scale-95 transition-all"
      >
        <svg
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.2}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3"
          />
        </svg>
        <span>{isExporting ? 'Menyiapkan .xlsx...' : 'Export Laporan Raw (.xlsx)'}</span>
      </button>

      {feedback && (
        <span
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`text-[11px] font-semibold ${
            feedback.type === 'err' ? 'text-rose-700' : 'text-emerald-700'
          }`}
        >
          {feedback.text}
        </span>
      )}
    </div>
  );
};
