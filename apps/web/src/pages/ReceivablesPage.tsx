import React from 'react';
import type { ReceivablesListResponse } from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { navigateTo } from '../utils/navigation';
import { BrandLogo } from '../components/common/BrandLogo';
import { LoginModal } from '../components/pos/LoginModal';
import { ReceivablesView } from '../components/receivables/ReceivablesView';

export interface ReceivablesPageProps {
  initialData?: ReceivablesListResponse | null;
}

export const ReceivablesPage: React.FC<ReceivablesPageProps> = ({ initialData = null }) => {
  const storeUser = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = storeUser || posRepository.getCurrentUser();
  const isLoggedIn = Boolean(isAuthenticated || posRepository.getCurrentUser());

  return (
    <div
      data-testid="receivables-page"
      className="h-screen max-h-screen overflow-hidden bg-[#F4F0E8] font-sans text-stone-900 flex flex-col"
    >
      {!isLoggedIn && <LoginModal />}

      {/* Top Navbar */}
      <header className="flex-shrink-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-6 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-9 w-auto object-contain" />
          <div className="border-l border-stone-200 pl-3">
            <h1 className="text-sm font-black tracking-tight text-stone-900 leading-none uppercase">
              Piutang
            </h1>
            <span className="text-[11px] font-medium text-stone-600">
              Daftar Nota Penjualan Tempo &amp; Pencatatan Pembayaran
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="receivables-current-button"
            aria-current="page"
            onClick={() => navigateTo('/piutang')}
            className="flex items-center rounded-xl border border-stone-300 bg-stone-200/80 px-3 py-1.5 text-xs font-bold text-stone-900 shadow-xs"
          >
            <span>Piutang</span>
          </button>

          <button
            type="button"
            data-testid="receivables-to-history-button"
            onClick={() => navigateTo('/history')}
            className="flex items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 active:scale-95 transition-all shadow-xs"
          >
            <span>Riwayat &amp; Antrean</span>
          </button>

          <button
            type="button"
            data-testid="receivables-back-to-pos-button"
            onClick={() => navigateTo('/')}
            className="flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-stone-800 active:scale-95 transition-all"
          >
            <span>Kembali ke Layar Kasir</span>
          </button>

          <div className="text-right border-l border-stone-200 pl-3">
            <div className="text-xs font-bold text-stone-900">
              {user?.username || user?.name || 'kasir'}
            </div>
            <div className="text-[10px] text-coffee-700 font-mono font-semibold">
              {user?.role || 'CASHIER'}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto p-6 max-w-7xl w-full mx-auto">
        <ReceivablesView initialData={initialData} />
      </main>
    </div>
  );
};

export default ReceivablesPage;
