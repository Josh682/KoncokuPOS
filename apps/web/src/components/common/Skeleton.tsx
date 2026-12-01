import React from 'react';

export interface TableSkeletonRowsProps {
  rows?: number;
  columns: number;
}

export const TableSkeletonRows: React.FC<TableSkeletonRowsProps> = ({
  rows = 5,
  columns,
}) => (
  <>
    {Array.from({ length: rows }).map((_, rowIdx) => (
      <tr key={rowIdx} aria-hidden="true" className="border-b border-stone-200/70">
        {Array.from({ length: columns }).map((__, colIdx) => (
          <td key={colIdx} className="px-4 py-3.5">
            <div
              className={`h-3.5 rounded bg-stone-200/80 ${
                colIdx === 0 ? 'w-3/4' : colIdx === columns - 1 ? 'ml-auto w-16' : 'w-2/3'
              }`}
            />
          </td>
        ))}
      </tr>
    ))}
  </>
);

export const CardSkeletonBlock: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div aria-hidden="true" className={`space-y-3 ${className}`}>
    {Array.from({ length: lines }).map((_, idx) => (
      <div
        key={idx}
        className={`rounded bg-stone-200/80 ${
          idx === 0 ? 'h-3 w-28' : idx === 1 ? 'h-7 w-44' : 'h-3 w-20'
        }`}
      />
    ))}
  </div>
);
