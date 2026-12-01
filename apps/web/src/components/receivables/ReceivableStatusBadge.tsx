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
    colorClass = 'bg-emerald-50 text-[#0d4715] border-emerald-200';
  } else if (status.base_code === 'OVERDUE') {
    colorClass = 'bg-rose-50 text-rose-700 border-rose-200';
  } else if (status.base_code === 'DUE_TODAY') {
    colorClass = 'bg-[#FEF5EE] text-[#b34f14] border-[#F9CCAC]';
  } else if (status.base_code === 'NOT_DUE_YET') {
    colorClass = status.is_partially_paid
      ? 'bg-coffee-50 text-coffee-800 border-coffee-200'
      : 'bg-emerald-50 text-[#0d4715] border-emerald-200';
  } else if (status.base_code === 'NO_DUE_DATE') {
    colorClass = 'bg-stone-100 text-stone-600 border-stone-300 border-dashed';
  }

  const sizeClass =
    size === 'md' ? 'px-2.5 py-1 text-xs font-medium' : 'px-2 py-0.5 text-xs font-medium';

  return (
    <span
      data-testid="receivable-status-badge"
      className={`inline-flex items-center rounded-md border ${sizeClass} ${colorClass}`}
    >
      {status.label}
    </span>
  );
};
