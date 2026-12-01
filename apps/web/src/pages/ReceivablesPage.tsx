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
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#F7F4EE] font-sans text-stone-900"
    >
      <a href="#receivables-main" className="skip-link">
        Lewati ke konten utama
      </a>
      {!isLoggedIn && <LoginModal />}

      {/* Top Navbar */}
      <header className="z-30 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#FDFBF7] px-6 py-3 shadow-xs">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-8 w-auto object-contain" />
          <div className="border-l border-stone-200 pl-3">
            <h1 className="text-sm font-semibold text-stone-900 leading-tight">
              Piutang
            </h1>
            <p className="text-xs text-stone-500">
              Daftar Nota Penjualan Tempo &amp; Pencatatan Pembayaran
            </p>
          </div>
        </div>

        <nav aria-label="Navigasi Kasir" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="receivables-current-button"
            aria-current="page"
            onClick={() => navigateTo('/piutang')}
            className="inline-flex h-9 items-center rounded-lg border border-stone-300 bg-[#EFE9DF] px-3 text-xs font-medium text-stone-900"
          >
            <span>Piutang</span>
          </button>

          <button
            type="button"
            data-testid="receivables-to-history-button"
            onClick={() => navigateTo('/history')}
            className="inline-flex h-9 items-center rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop"
          >
            <span>Riwayat &amp; Antrean</span>
          </button>

          <button
            type="button"
            data-testid="receivables-back-to-pos-button"
            onClick={() => navigateTo('/')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0d4715] px-4 text-xs font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
          >
            <span>Kembali ke Layar Kasir</span>
          </button>

          <div className="border-l border-stone-200 pl-3 text-right">
            <div className="text-xs font-medium text-stone-900">
              {user?.username || user?.name || 'kasir'}
            </div>
            <div className="font-mono text-[11px] text-stone-500">
              {user?.role || 'CASHIER'}
            </div>
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main id="receivables-main" className="flex-1 min-h-0 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto w-full max-w-[1440px] unslop-enter">
          <ReceivablesView initialData={initialData} />
        </div>
      </main>
    </div>
  );
};

export default ReceivablesPage;
