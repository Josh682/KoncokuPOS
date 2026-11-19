import React, { useId, useMemo, useState } from 'react';
import type { CustomerEntity } from '@koncoku/shared';
import { formatRupiah } from '../../utils/format';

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
  badgeLabel: string;
  badgeClass: string;
  customers: CustomerEntity[];
  searchQuery: string;
  isLoading: boolean;
}

const collator = new Intl.Collator('id-ID', { numeric: true, sensitivity: 'base' });

const MembershipCustomerTable: React.FC<MembershipTableProps> = ({
  testId,
  title,
  subtitle,
  badgeLabel,
  badgeClass,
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
      className="rounded-3xl border border-stone-200 bg-white shadow-sm overflow-hidden owner-panel-containment"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 p-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 id={headingId} className="text-sm font-black text-stone-900 uppercase tracking-wider">
              {title}
            </h2>
            <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${badgeClass}`}>
              {badgeLabel}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-600">{subtitle}</p>
        </div>

        <div className="text-right">
          <div className="text-[11px] font-bold text-stone-500 uppercase">
            {filteredAndSorted.length} Pelanggan
          </div>
          <div className="font-mono text-sm font-black text-stone-900">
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
          <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200">
            <tr className="font-bold text-stone-600 uppercase">
              <th scope="col" className="py-3 px-4 bg-stone-50 w-10">#</th>
              <th
                scope="col"
                aria-sort={sortField === 'name' ? sortDirection : undefined}
                className="bg-stone-50"
              >
                <button
                  type="button"
                  onClick={() => handleSort('name')}
                  className="flex w-full items-center gap-1 py-3 px-4 text-left font-bold uppercase hover:text-stone-900 focus-visible:outline-amber-600"
                >
                  <span>Nama Customer</span>
                  <span aria-hidden="true" className="text-[10px]">
                    {sortField === 'name' ? (sortDirection === 'ascending' ? '▲' : '▼') : '⇅'}
                  </span>
                </button>
              </th>
              <th scope="col" className="py-3 px-4 bg-stone-50">No HP</th>
              <th
                scope="col"
                aria-sort={sortField === 'visit_count' ? sortDirection : undefined}
                className="bg-stone-50 text-center"
              >
                <button
                  type="button"
                  onClick={() => handleSort('visit_count')}
                  className="flex w-full items-center justify-center gap-1 py-3 px-3 font-bold uppercase hover:text-stone-900 focus-visible:outline-amber-600"
                >
                  <span>Order</span>
                  <span aria-hidden="true" className="text-[10px]">
                    {sortField === 'visit_count'
                      ? sortDirection === 'ascending'
                        ? '▲'
                        : '▼'
                      : '⇅'}
                  </span>
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortField === 'total_spent' ? sortDirection : undefined}
                className="bg-stone-50 text-right"
              >
                <button
                  type="button"
                  onClick={() => handleSort('total_spent')}
                  className="flex w-full items-center justify-end gap-1 py-3 px-4 font-bold uppercase hover:text-stone-900 focus-visible:outline-amber-600"
                >
                  <span>Total Expenses (Rp)</span>
                  <span aria-hidden="true" className="text-[10px]">
                    {sortField === 'total_spent'
                      ? sortDirection === 'ascending'
                        ? '▲'
                        : '▼'
                      : '⇅'}
                  </span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-stone-500">
                  Memuat database pelanggan...
                </td>
              </tr>
            ) : filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-stone-500">
                  Belum ada data pelanggan {badgeLabel}.
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((c, index) => (
                <tr key={c.id} className="hover:bg-stone-50/70">
                  <td className="py-3 px-4 font-mono text-stone-400">{index + 1}</td>
                  <td className="py-3 px-4 font-bold text-stone-900">{c.name}</td>
                  <td className="py-3 px-4 font-mono text-stone-600">{c.phone}</td>
                  <td className="py-3 px-3 text-center font-mono font-semibold text-stone-700">
                    {c.visit_count}x
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-black text-stone-900">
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
    <div className="space-y-6" data-testid="owner-customers-section">
      <search className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-1 min-w-[240px] items-center gap-3">
          <label htmlFor="customer-crm-search" className="text-xs font-bold text-stone-600 uppercase">
            Cari Pelanggan:
          </label>
          <input
            id="customer-crm-search"
            data-testid="customer-search-input"
            type="search"
            placeholder="Ketik nama customer atau no HP (628...)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full max-w-md rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-900 placeholder-stone-400"
          />
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={isLoading}
          className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
        >
          {isLoading ? 'Memuat...' : '↻ Refresh CRM'}
        </button>
      </search>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <MembershipCustomerTable
          testId="customers-konco-table"
          title="Tabel Membership Konco"
          subtitle="Pelanggan perseorangan (diurutkan berdasarkan Total Expenses terbesar)"
          badgeLabel="KONCO"
          badgeClass="bg-amber-100 text-amber-900"
          customers={konco}
          searchQuery={searchQuery}
          isLoading={isLoading}
        />

        <MembershipCustomerTable
          testId="customers-kompeni-table"
          title="Tabel Membership Kompeni"
          subtitle="Partner B2B / Owner toko kopi lain (urutan Total Expenses terbesar)"
          badgeLabel="KOMPENI"
          badgeClass="bg-indigo-100 text-indigo-900"
          customers={kompeni}
          searchQuery={searchQuery}
          isLoading={isLoading}
        />
      </div>
    </div>
  );
};
