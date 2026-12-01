import React, { useId, useMemo, useState } from 'react';
import type { CustomerEntity } from '@koncoku/shared';
import { formatRupiah } from '../../utils/format';
import {
  ChevronDownIcon,
  ChevronsUpDownIcon,
  ChevronUpIcon,
  RefreshIcon,
} from '../common/Icons';
import { TableSkeletonRows } from '../common/Skeleton';

export interface CustomersTabProps {
  konco: CustomerEntity[];
  kompeni: CustomerEntity[];
  isLoading: boolean;
  onRefresh: () => Promise<void> | void;
}

type CustomerSortField = 'name' | 'visit_count' | 'total_spent';
type SortDirection = 'ascending' | 'descending';

interface MembershipTableProps {
  testId: string;
  title: string;
  subtitle: string;
  accentDotClass: string;
  customers: CustomerEntity[];
  searchQuery: string;
  isLoading: boolean;
}

const collator = new Intl.Collator('id-ID', { numeric: true, sensitivity: 'base' });

const SortIcon: React.FC<{ active: boolean; direction: SortDirection }> = ({
  active,
  direction,
}) => {
  if (!active) return <ChevronsUpDownIcon className="h-3.5 w-3.5 text-stone-400 shrink-0" />;
  return direction === 'ascending' ? (
    <ChevronUpIcon className="h-3.5 w-3.5 text-stone-800 shrink-0" />
  ) : (
    <ChevronDownIcon className="h-3.5 w-3.5 text-stone-800 shrink-0" />
  );
};

const MembershipCustomerTable: React.FC<MembershipTableProps> = ({
  testId,
  title,
  subtitle,
  accentDotClass,
  customers,
  searchQuery,
  isLoading,
}) => {
  const headingId = useId();
  const [sortField, setSortField] = useState<CustomerSortField>('total_spent');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');

  const handleSort = (field: CustomerSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'descending' ? 'ascending' : 'descending'));
    } else {
      setSortField(field);
      setSortDirection(field === 'name' ? 'ascending' : 'descending');
    }
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
    const factor = sortDirection === 'ascending' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === 'name') {
        return factor * collator.compare(a.name, b.name);
      }
      if (sortField === 'visit_count') {
        return factor * (a.visit_count - b.visit_count);
      }
      return factor * (a.total_spent - b.total_spent);
    });
  }, [customers, searchQuery, sortField, sortDirection]);

  const groupTotalSpent = useMemo(
    () => filteredAndSorted.reduce((sum, c) => sum + c.total_spent, 0),
    [filteredAndSorted]
  );

  return (
    <section
      data-testid={testId}
      className="rounded-2xl border border-stone-200 bg-white shadow-card overflow-hidden owner-panel-containment"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#FDFBF7] px-5 py-4">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${accentDotClass}`}
          />
          <div>
            <h2 id={headingId} className="text-sm font-semibold text-stone-900">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">{subtitle}</p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-xs text-stone-500 font-mono tabular-nums">
            {filteredAndSorted.length} Pelanggan
          </div>
          <div className="font-mono text-sm font-semibold text-stone-900 tabular-nums">
            {formatRupiah(groupTotalSpent)}
          </div>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={headingId}
        className="overflow-x-auto max-h-[500px]"
      >
        <table className="w-full min-w-[460px] border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 bg-[#FAF8F4] border-b border-stone-200">
            <tr className="font-medium text-stone-600">
              <th scope="col" className="py-3 px-4 bg-[#FAF8F4] w-10 font-medium">#</th>
              <th
                scope="col"
                aria-sort={sortField === 'name' ? sortDirection : undefined}
                className="bg-[#FAF8F4] font-medium"
              >
                <button
                  type="button"
                  onClick={() => handleSort('name')}
                  className="flex w-full items-center gap-1 py-3 px-4 text-left font-medium hover:text-stone-900"
                >
                  <span>Nama Customer</span>
                  <SortIcon active={sortField === 'name'} direction={sortDirection} />
                </button>
              </th>
              <th scope="col" className="py-3 px-4 bg-[#FAF8F4] font-medium">No HP</th>
              <th
                scope="col"
                aria-sort={sortField === 'visit_count' ? sortDirection : undefined}
                className="bg-[#FAF8F4] text-center font-medium"
              >
                <button
                  type="button"
                  onClick={() => handleSort('visit_count')}
                  className="flex w-full items-center justify-center gap-1 py-3 px-3 font-medium hover:text-stone-900"
                >
                  <span>Order</span>
                  <SortIcon active={sortField === 'visit_count'} direction={sortDirection} />
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortField === 'total_spent' ? sortDirection : undefined}
                className="bg-[#FAF8F4] text-right font-medium"
              >
                <button
                  type="button"
                  onClick={() => handleSort('total_spent')}
                  className="flex w-full items-center justify-end gap-1 py-3 px-4 font-medium hover:text-stone-900"
                >
                  <span>Total Expenses (Rp)</span>
                  <SortIcon active={sortField === 'total_spent'} direction={sortDirection} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200/60">
            {isLoading && filteredAndSorted.length === 0 ? (
              <TableSkeletonRows rows={5} columns={5} />
            ) : filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-stone-500">
                  Belum ada data pelanggan.
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((c, index) => (
                <tr key={c.id} className="hover:bg-[#FAF8F4] transition-colors duration-150">
                  <td className="py-3 px-4 font-mono text-stone-400 tabular-nums">{index + 1}</td>
                  <td className="py-3 px-4 font-medium text-stone-900">{c.name}</td>
                  <td className="py-3 px-4 font-mono text-stone-600">{c.phone}</td>
                  <td className="py-3 px-3 text-center font-mono font-medium text-stone-700 tabular-nums">
                    {c.visit_count}x
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-stone-900 tabular-nums">
                    {formatRupiah(c.total_spent)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

export const CustomersTab: React.FC<CustomersTabProps> = ({
  konco,
  kompeni,
  isLoading,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="space-y-6 unslop-enter" data-testid="owner-customers-section">
      <search className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex flex-1 min-w-[240px] items-center gap-3">
          <label htmlFor="customer-crm-search" className="text-xs font-medium text-stone-600">
            Cari Pelanggan
          </label>
          <input
            id="customer-crm-search"
            data-testid="customer-search-input"
            type="search"
            placeholder="Nama pelanggan atau nomor HP"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 w-full max-w-md rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400"
          />
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={isLoading}
          title="Perbarui data pelanggan"
          aria-label="Perbarui data pelanggan"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-[#FDFBF7] text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop disabled:opacity-50"
        >
          <RefreshIcon className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </search>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <MembershipCustomerTable
          testId="customers-konco-table"
          title="Tabel Membership Konco"
          subtitle="Pelanggan perseorangan"
          accentDotClass="bg-[#ed7a32]"
          customers={konco}
          searchQuery={searchQuery}
          isLoading={isLoading}
        />

        <MembershipCustomerTable
          testId="customers-kompeni-table"
          title="Tabel Membership Kompeni"
          subtitle="Partner B2B / Owner toko kopi lain"
          accentDotClass="bg-[#5C3D28]"
          customers={kompeni}
          searchQuery={searchQuery}
          isLoading={isLoading}
        />
      </div>
    </div>
  );
};
