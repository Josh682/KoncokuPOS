import React from 'react';
import type { ReceivableStatusInfo } from '@koncoku/shared';

interface ReceivableStatusBadgeProps {
  status: ReceivableStatusInfo;
  size?: 'sm' | 'md';
}

export const ReceivableStatusBadge: React.FC<ReceivableStatusBadgeProps> = ({
  status,
  size = 'sm',
}) => {
  let colorClass = 'bg-stone-100 text-stone-700 border-stone-200';

  if (status.base_code === 'PAID') {
    colorClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
  } else if (status.base_code === 'OVERDUE') {
    colorClass = 'bg-red-100 text-red-700 border-red-300';
  } else if (status.base_code === 'DUE_TODAY') {
    colorClass = 'bg-[#FEF5EE] text-[#b34f14] border-[#F9CCAC]';
  } else if (status.base_code === 'NOT_DUE_YET') {
    colorClass = status.is_partially_paid
      ? 'bg-sky-50 text-sky-800 border-sky-200'
      : 'bg-[#F0F7F1] text-[#0d4715] border-[#B5D4B8]';
  } else if (status.base_code === 'NO_DUE_DATE') {
    colorClass = 'bg-stone-100 text-stone-600 border-stone-300 border-dashed';
  }

  const sizeClass =
    size === 'md' ? 'px-3 py-1 text-xs font-extrabold' : 'px-2 py-0.5 text-[11px] font-bold';

  return (
    <span
      data-testid="receivable-status-badge"
      className={`inline-flex items-center rounded-lg border ${sizeClass} ${colorClass}`}
    >
      {status.label}
    </span>
  );
};
