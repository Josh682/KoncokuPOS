import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { LocalProduct, TransactionListItem, ItemCustomization } from '@koncoku/shared';
import { posRepository, type ProductFilterCategory } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { useCartStore, type CartItem } from '../stores/cartStore';

import { SearchBar } from '../components/pos/SearchBar';
import { CategoryTabs } from '../components/pos/CategoryTabs';
import { ProductCard } from '../components/pos/ProductCard';
import { ActiveCartPanel } from '../components/pos/ActiveCartPanel';
import { ClearCartModal } from '../components/pos/ClearCartModal';
import { LoginModal } from '../components/pos/LoginModal';
import { TransactionHistoryModal } from '../components/pos/TransactionHistoryModal';
import { RequestVoidModal } from '../components/pos/RequestVoidModal';
import { WaitingVoidApprovalModal } from '../components/pos/WaitingVoidApprovalModal';
import { ProductCustomizeModal } from '../components/pos/ProductCustomizeModal';
import { OutOfStockSummary } from '../components/pos/OutOfStockSummary';
import { ShiftStockModal } from '../components/pos/ShiftStockModal';
import { CustomMenuModal } from '../components/pos/CustomMenuModal';
import { ExpenseModal } from '../components/pos/ExpenseModal';
import { OfflineConflictModal } from '../components/pos/OfflineConflictModal';
import { BrandLogo } from '../components/common/BrandLogo';
import { isProductOutOfStock } from '../utils/format';

export const PosPage: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<ProductFilterCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState<LocalProduct[]>([]);
  const [allCatalogProducts, setAllCatalogProducts] = useState<LocalProduct[]>([]);
  const [outOfStockProducts, setOutOfStockProducts] = useState<LocalProduct[]>([]);
  const [shiftStockModalState, setShiftStockModalState] = useState<{
    isOpen: boolean;
    filterEmpty: boolean;
  }>({ isOpen: false, filterEmpty: false });
  const [isCustomMenuModalOpen, setIsCustomMenuModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);

  // Drink & Product Customization Modal State
  const [customizingProduct, setCustomizingProduct] = useState<{
    product: LocalProduct;
    editingItem?: CartItem | null;
  } | null>(null);

  // History & Void Modals State
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [selectedTxForVoid, setSelectedTxForVoid] = useState<TransactionListItem | null>(null);
  const [activeWaitingVoid, setActiveWaitingVoid] = useState<{
    voidRequestId: string;
    invoiceNumber: string;
    expiresAt: number;
  } | null>(null);

  // Offline Queue State
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [failedQueueCount, setFailedQueueCount] = useState(0);
  const [isOfflineConflictModalOpen, setIsOfflineConflictModalOpen] = useState(false);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  const storeUser = useAuthStore((s) => s.user);
  const user = storeUser || posRepository.getCurrentUser();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);

  const canCheckout = useCartStore((s) => s.canCheckout)();
  const isSubmitting = useCartStore((s) => s.isSubmitting);
  const submitCheckout = useCartStore((s) => s.submitCheckout);
  const isConfirmationOpen = useCartStore((s) => s.isConfirmationOpen);
  const lastReceipt = useCartStore((s) => s.lastReceipt);
  const addItem = useCartStore((s) => s.addItem);
  const addCustomItem = useCartStore((s) => s.addCustomItem);
  const setDiscounts = useCartStore((s) => s.setDiscounts);
  const updateItemCustomization = useCartStore((s) => s.updateItemCustomization);
  const setQty = useCartStore((s) => s.setQty);

  const handleProductSelect = useCallback((product: LocalProduct) => {
    const isBeverage =
      product.category === 'COFFEE' ||
      product.category === 'NON_COFFEE' ||
      product.category === 'MANUAL_BREW';

    if (isBeverage) {
      setCustomizingProduct({ product, editingItem: null });
    } else {
      addItem(product);
    }
  }, [addItem]);

  const handleConfirmCustomization = useCallback(
    (
      product: LocalProduct,
      customization: ItemCustomization,
      notes: string,
      qty: number
    ) => {
      if (customizingProduct?.editingItem) {
        updateItemCustomization(customizingProduct.editingItem.id, customization, notes);
        setQty(customizingProduct.editingItem.id, qty);
      } else {
        addItem(product, customization, notes, qty);
      }
      setCustomizingProduct(null);
    },
    [customizingProduct, addItem, updateItemCustomization, setQty]
  );

  // 1. Zero-Latency Read from local Dexie.js (<10ms, strictly 0 HTTP calls)
  const refreshProductsFromDexie = useCallback(async () => {
    try {
      const [items, allItems, activeDiscounts] = await Promise.all([
        posRepository.searchProductsLocal(searchQuery, selectedCategory),
        posRepository.searchProductsLocal('', 'ALL'),
        posRepository.getActiveDiscountsLocal(),
      ]);
      setProducts(items);
      setAllCatalogProducts(allItems);
      setOutOfStockProducts(allItems.filter(isProductOutOfStock));
      setDiscounts(activeDiscounts);
    } catch (err) {
      console.error('Failed to query local Dexie database:', err);
    }
  }, [searchQuery, selectedCategory, setDiscounts]);

  const refreshProductsRef = useRef(refreshProductsFromDexie);
  useEffect(() => {
    refreshProductsRef.current = refreshProductsFromDexie;
  }, [refreshProductsFromDexie]);

  // Query Dexie whenever category or query changes (purely local, 0 network requests)
  useEffect(() => {
    refreshProductsFromDexie();
  }, [refreshProductsFromDexie]);

  // 2. Initial / Manual catalog sync (decoupled from searchQuery/selectedCategory)
  const handleSync = useCallback(async () => {
    try {
      await posRepository.syncCatalogIfNeeded();
      await refreshProductsRef.current();
    } catch {
      // Offline mode continues using local Dexie
    }
  }, []);

  const refreshOfflineCount = useCallback(async () => {
    try {
      const summary = await posRepository.getOfflineQueueSummary();
      setOfflineQueueCount(summary.pendingCount);
      setFailedQueueCount(summary.failedCount);
    } catch {
      // ignore
    }
  }, []);

  const handleFlushOfflineQueue = useCallback(async () => {
    setIsFlushingQueue(true);
    try {
      const result = await posRepository.flushOfflineQueue();
      await refreshOfflineCount();
      if (result.syncedCount > 0) {
        await refreshProductsRef.current();
      }
      if (result.failedCount > 0) {
        setIsOfflineConflictModalOpen(true);
      }
    } finally {
      setIsFlushingQueue(false);
    }
  }, [refreshOfflineCount]);

  useEffect(() => {
    if (user || isAuthenticated) {
      void handleSync();
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void posRepository.getOfflineQueueSummary().then((summary) => {
          if (summary.pendingCount > 0) {
            void handleFlushOfflineQueue();
          }
        });
      }
    }
  }, [handleSync, handleFlushOfflineQueue, isAuthenticated, user?.id]);

  useEffect(() => {
    refreshOfflineCount();
    const interval = setInterval(refreshOfflineCount, 5000);
    return () => clearInterval(interval);
  }, [refreshOfflineCount]);

  // 3. Global 'Enter' key shortcut to submit checkout when valid
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        const hasActiveSession = isAuthenticated && Boolean(user);
        // Do not intercept Enter if typing inside text input, interactive button/select, unauthenticated, or any modal is open
        if (
          hasActiveSession &&
          !customizingProduct &&
          !isConfirmationOpen &&
          !lastReceipt &&
          !isSubmitting &&
          !isHistoryOpen &&
          !shiftStockModalState.isOpen &&
          !isCustomMenuModalOpen &&
          !isExpenseModalOpen &&
          !isOfflineConflictModalOpen &&
          !selectedTxForVoid &&
          !activeWaitingVoid &&
          canCheckout &&
          activeTag !== 'input' &&
          activeTag !== 'textarea' &&
          activeTag !== 'select' &&
          activeTag !== 'button' &&
          activeTag !== 'a'
        ) {
          e.preventDefault();
          submitCheckout(posRepository)
            .then(() => {
              if (typeof window !== 'undefined') {
                window.history.pushState({}, '', '/history');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            })
            .catch(() => {});
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isAuthenticated,
    user,
    customizingProduct,
    canCheckout,
    isConfirmationOpen,
    lastReceipt,
    isSubmitting,
    isHistoryOpen,
    shiftStockModalState.isOpen,
    isCustomMenuModalOpen,
    isExpenseModalOpen,
    isOfflineConflictModalOpen,
    selectedTxForVoid,
    activeWaitingVoid,
    submitCheckout,
  ]);

  const handleVoidCompleted = useCallback(async () => {
    setActiveWaitingVoid(null);
    setSelectedTxForVoid(null);
    await handleSync();
  }, [handleSync]);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0d4715] font-sans text-stone-900 select-none">
      {/* Username & Password Login Modal Overlay */}
      {!isAuthenticated && <LoginModal />}

      {/* Confirmation Modals */}
      <ClearCartModal />

      {/* Cashier History & Void Modals */}
      <TransactionHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        onRequestVoid={(tx) => {
          setSelectedTxForVoid(tx);
        }}
        onCheckPendingVoid={(tx) => {
          if (tx.active_void_request_id) {
            setActiveWaitingVoid({
              voidRequestId: tx.active_void_request_id,
              invoiceNumber: tx.invoice_number,
              expiresAt: tx.void_expires_at || Date.now() + 300000,
            });
          }
        }}
      />

      {selectedTxForVoid && (
        <RequestVoidModal
          transaction={selectedTxForVoid}
          onClose={() => setSelectedTxForVoid(null)}
          onRequestSuccess={(voidRequestId, expiresAt) => {
            const invoice = selectedTxForVoid.invoice_number;
            setSelectedTxForVoid(null);
            setActiveWaitingVoid({
              voidRequestId,
              invoiceNumber: invoice,
              expiresAt,
            });
          }}
        />
      )}

      {activeWaitingVoid && (
        <WaitingVoidApprovalModal
          voidRequestId={activeWaitingVoid.voidRequestId}
          invoiceNumber={activeWaitingVoid.invoiceNumber}
          expiresAt={activeWaitingVoid.expiresAt}
          onClose={() => setActiveWaitingVoid(null)}
          onVoidCompleted={handleVoidCompleted}
        />
      )}

      {/* Drink & Product Customization Modal */}
      {customizingProduct && (
        <ProductCustomizeModal
          product={customizingProduct.product}
          editingItem={customizingProduct.editingItem}
          isOpen={Boolean(customizingProduct)}
          onClose={() => setCustomizingProduct(null)}
          onConfirm={handleConfirmCustomization}
        />
      )}

      {/* Cashier Shift Availability & Stock Modal */}
      <ShiftStockModal
        isOpen={shiftStockModalState.isOpen}
        products={allCatalogProducts}
        initialFilterEmpty={shiftStockModalState.filterEmpty}
        onClose={() => setShiftStockModalState({ isOpen: false, filterEmpty: false })}
        onUpdated={refreshProductsFromDexie}
      />

      {/* Ephemeral 1-Cart Custom Menu Modal */}
      <CustomMenuModal
        isOpen={isCustomMenuModalOpen}
        onClose={() => setIsCustomMenuModalOpen(false)}
        onAddCustomItem={(name, price, qty, notes) => addCustomItem(name, price, qty, notes)}
      />

      {/* Shift Ad-Hoc Expense Modal (Belanja Mendadak) */}
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
      />

      {/* Offline Queue Conflict Management Modal */}
      <OfflineConflictModal
        isOpen={isOfflineConflictModalOpen}
        onClose={() => setIsOfflineConflictModalOpen(false)}
        onResolved={async () => {
          await refreshOfflineCount();
          await refreshProductsRef.current();
        }}
      />

      {/* Main Split-Screen Container */}
      <div className="flex h-full w-full flex-col lg:flex-row overflow-hidden p-3 gap-3">
        {/* ========================================================= */}
        {/* PANEL KIRI (65% Lebar Layar) — Katalog & Filter Instan    */}
        {/* ========================================================= */}
        <section
          data-testid="left-catalog-panel"
          className="flex h-full w-full lg:w-[65%] flex-col rounded-2xl border border-stone-200 bg-white p-4 shadow-sm overflow-hidden"
        >
          {/* Header Bar: Brand Logo, Quick Shift Actions, History Button, Cashier Info, Logout */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3 mb-3">
            <div className="flex items-center shrink-0">
              <BrandLogo className="h-9 w-auto object-contain" />
            </div>

            {/* Actions: Offline Queue Indicator, Quick Cashier Modals, Back-Office Owner, History, Cashier status & Logout */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {/* Failed Offline Sync Conflict Button */}
              {failedQueueCount > 0 && (
                <button
                  type="button"
                  data-testid="offline-conflict-indicator"
                  onClick={() => setIsOfflineConflictModalOpen(true)}
                  title="Tinjau transaksi offline yang gagal sinkronisasi"
                  className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 active:scale-95 transition-all shadow-sm"
                >
                  <span>⚠</span>
                  <span>Gagal Sync ({failedQueueCount})</span>
                </button>
              )}

              {/* Antrean Offline Indicator Button */}
              {offlineQueueCount > 0 && (
                <button
                  type="button"
                  data-testid="offline-queue-indicator"
                  onClick={handleFlushOfflineQueue}
                  disabled={isFlushingQueue}
                  title="Klik untuk menyinkronkan antrean transaksi offline ke server"
                  className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 active:scale-95 transition-all shadow-sm"
                >
                  <span className="inline-block animate-pulse">⚡</span>
                  <span>{isFlushingQueue ? 'Syncing...' : `Antrean Offline (${offlineQueueCount})`}</span>
                </button>
              )}

              {/* Owner Back-Office shortcut button */}
              {user?.role === 'OWNER' && (
                <button
                  type="button"
                  data-testid="back-to-owner-button"
                  onClick={() => {
                    window.history.pushState({}, '', '/owner');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-coffee-300 bg-coffee-50 px-3 py-1.5 text-xs font-black text-coffee-900 hover:bg-coffee-100 active:scale-95 transition-all shadow-xs"
                  title="Kembali ke Halaman Owner (Back-Office)"
                >
                  <span>←</span>
                  <span>Kembali ke Halaman Owner</span>
                </button>
              )}

              {/* Shift Ad-Hoc Expense Button (Belanja Mendadak) */}
              <button
                type="button"
                data-testid="open-expense-modal-button"
                onClick={() => setIsExpenseModalOpen(true)}
                className="flex items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-95 transition-all shadow-xs"
                title="Catat belanja/pengeluaran mendadak shift"
              >
                <span>Belanja Mendadak</span>
              </button>

              {/* Shift Stock & Availability Button (for Cashier & Owner) */}
              <button
                type="button"
                data-testid="open-shift-stock-button"
                onClick={() => setShiftStockModalState({ isOpen: true, filterEmpty: false })}
                className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-95 transition-all shadow-xs"
                title="Atur menu kosong / stok shift saat opening atau operasional"
              >
                <span>Stok Shift</span>
                {outOfStockProducts.length > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white leading-none">
                    {outOfStockProducts.length}
                  </span>
                )}
              </button>

              {/* Piutang Page Button */}
              <button
                type="button"
                data-testid="open-receivables-button"
                onClick={() => {
                  window.history.pushState({}, '', '/piutang');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
                className="flex items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-95 transition-all shadow-xs"
              >
                <span>Piutang</span>
              </button>

              {/* History & Active Queue Page Button */}
              <button
                type="button"
                data-testid="open-history-button"
                onClick={() => {
                  window.history.pushState({}, '', '/history');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
                className="flex items-center rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 hover:text-stone-900 active:scale-95 transition-all shadow-xs"
              >
                <span>Riwayat &amp; Antrean</span>
              </button>

              <div className="text-right border-l border-stone-200 pl-2.5">
                <div className="text-xs font-bold text-stone-900">
                  {user?.username || user?.name || 'kasir'}
                </div>
                <div className="text-[10px] text-coffee-700 font-mono font-semibold">
                  {user?.role || 'CASHIER'}
                </div>
              </div>

              <button
                type="button"
                data-testid="cashier-logout-button"
                onClick={logout}
                title="Ganti Kasir / Keluar"
                className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-50 hover:text-stone-900"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                </svg>
              </button>
            </div>
          </div>

          {/* Search Bar with Debounce 50ms & Shortcut '/' */}
          <div className="mb-3">
            <SearchBar onSearchChange={setSearchQuery} />
          </div>

          {/* Horizontal Pill Tabs for 8 Categories */}
          <div className="mb-3">
            <CategoryTabs
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
            />
          </div>

          {/* Compact Out-Of-Stock / Unavailable Menu Summary */}
          <OutOfStockSummary
            products={outOfStockProducts}
            onSelectCategory={(cat) => setSelectedCategory(cat)}
            onManageStock={() => setShiftStockModalState({ isOpen: true, filterEmpty: true })}
          />

          {/* Grid Kartu Produk (3–4 Kolom) */}
          <div className="flex-grow overflow-y-auto pr-1">
            {products.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center text-center text-stone-600">
                <p className="text-sm font-semibold">Tidak ada produk ditemukan</p>
                <p className="text-xs text-stone-600 mt-1">
                  Coba ganti kategori atau kata kunci pencarian
                </p>
              </div>
            ) : (
              <div
                data-testid="products-grid"
                className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 pb-4"
              >
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={handleProductSelect}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ========================================================= */}
        {/* PANEL KANAN (35% Lebar Layar) — Active Cart & Checkout    */}
        {/* ========================================================= */}
        <section
          data-testid="right-checkout-panel"
          className="flex h-full w-full lg:w-[35%] flex-col overflow-hidden"
        >
          <ActiveCartPanel
            onOpenCustomMenu={() => setIsCustomMenuModalOpen(true)}
            onEditItem={(item) =>
              setCustomizingProduct({
                product: item.product,
                editingItem: item,
              })
            }
          />
        </section>
      </div>
    </div>
  );
};
