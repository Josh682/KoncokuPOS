import React, { useState } from 'react';
import { posRepository, type IPosRepository } from '../../services/posRepository';
import { exportRawSalesToXlsx } from '../../utils/excelUtils';
import { dateStrToWibEndMs, dateStrToWibStartMs } from '../../utils/format';
import { DownloadIcon } from '../common/Icons';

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
        className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0d4715] px-3.5 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] disabled:opacity-50 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
      >
        <DownloadIcon className="h-4 w-4 shrink-0" />
        <span>{isExporting ? 'Menyiapkan .xlsx...' : 'Export Laporan Raw (.xlsx)'}</span>
      </button>

      {feedback && (
        <span
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            feedback.type === 'err' ? 'text-rose-700' : 'text-[#0d4715]'
          }`}
        >
          {feedback.text}
        </span>
      )}
    </div>
  );
};
