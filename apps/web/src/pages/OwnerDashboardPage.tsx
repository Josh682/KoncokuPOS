import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  type ProductEntity,
  type AdminReportSummary,
  type ProductCategory,
  type InventoryType,
  type DiscountEntity,
  type PublicUser,
  type AttendanceLogEntity,
  type AdminCustomersByMembershipResponse,
  type AdminAnalyticsResponse,
  type AnalyticsFilterQuery,
  PRODUCT_CATEGORIES,
  formatRupiah,
} from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { compressImageToWebp, MAX_IMAGE_BYTES } from '../utils/imageCompressor';
import {
  dateStrToWibEndMs,
  dateStrToWibStartMs,
  todayWibDateStr,
} from '../utils/format';
import { CatalogImportModal } from '../components/owner/CatalogImportModal';
import { DiscountsTab } from '../components/owner/DiscountsTab';
import { CustomersTab } from '../components/owner/CustomersTab';
import { CashiersAttendanceTab } from '../components/owner/CashiersAttendanceTab';
import { AnalyticsChartsPanel } from '../components/owner/AnalyticsChartsPanel';
import { RawExportPanel } from '../components/owner/RawExportPanel';
import { InventoryExpensesSection } from '../components/owner/InventoryExpensesSection';

type AdminTab = 'REPORTS' | 'CATALOG' | 'DISCOUNTS' | 'CUSTOMERS' | 'INVENTORY' | 'CASHIERS';

const OWNER_TABS: ReadonlyArray<{
  id: AdminTab;
  testId: string;
  label: string;
}> = [
  { id: 'REPORTS', testId: 'tab-reports-button', label: '📊 Ringkasan Laba & HPP' },
  { id: 'CATALOG', testId: 'tab-catalog-button', label: '☕ Katalog & Ketersediaan Cepat' },
  { id: 'DISCOUNTS', testId: 'tab-discounts-button', label: '🏷️ Diskon & Promosi' },
  { id: 'CUSTOMERS', testId: 'tab-customers-button', label: '👥 Database Customer' },
  { id: 'INVENTORY', testId: 'tab-inventory-button', label: '📦 Restock & Stok Opname' },
  { id: 'CASHIERS', testId: 'tab-cashiers-button', label: '🧑‍🍳 Kasir & Absensi' },
];

export interface OwnerDashboardPageProps {
  initialIsOwner?: boolean;
}

export const OwnerDashboardPage: React.FC<OwnerDashboardPageProps> = ({ initialIsOwner }) => {
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const login = useAuthStore((s) => s.login);
  const logout = useAuthStore((s) => s.logout);

  const [activeTab, setActiveTab] = useState<AdminTab>('REPORTS');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Tab 1: Reports & Analytics State
  const [summary, setSummary] = useState<AdminReportSummary | null>(null);
  const [fromDate, setFromDate] = useState<string>(() =>
    todayWibDateStr(Date.now() - 7 * 24 * 60 * 60 * 1000)
  );
  const [toDate, setToDate] = useState<string>(() => todayWibDateStr());
  const [isReportsLoading, setIsReportsLoading] = useState(false);

  const [analyticsFilters, setAnalyticsFilters] = useState<AnalyticsFilterQuery>({
    period: 'WEEKLY',
    category: 'ALL',
    product_id: 'ALL',
  });
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [isAnalyticsLoading, setIsAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Tab 2: Catalog & Bulk Import State
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<ProductCategory | 'ALL'>('ALL');
  const [isCatalogLoading, setIsCatalogLoading] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);

  // Tab 3: Discounts State
  const [discounts, setDiscounts] = useState<DiscountEntity[]>([]);
  const [isDiscountsLoading, setIsDiscountsLoading] = useState(false);

  // Tab 4: Customers State
  const [customersByMembership, setCustomersByMembership] =
    useState<AdminCustomersByMembershipResponse>({ konco: [], kompeni: [] });
  const [isCustomersLoading, setIsCustomersLoading] = useState(false);

  // Tab 6: Cashiers & Attendance State
  const [cashiers, setCashiers] = useState<PublicUser[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLogEntity[]>([]);
  const [isCashiersLoading, setIsCashiersLoading] = useState(false);

  const tabButtonRefs = useRef<Partial<Record<AdminTab, HTMLButtonElement | null>>>({});

  // Modal Product Add/Edit
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductEntity | null>(null);
  const [formData, setFormData] = useState<{
    sku: string;
    name: string;
    category: ProductCategory;
    inventory_type: InventoryType;
    sell_price: number;
    cost_price: number;
    unit: string;
    stock_qty: number;
    is_available: 0 | 1;
    image_url: string | null;
  }>({
    sku: '',
    name: '',
    category: 'COFFEE',
    inventory_type: 'AVAILABILITY_ONLY',
    sell_price: 20000,
    cost_price: 10000,
    unit: 'cup',
    stock_qty: 0,
    is_available: 1,
    image_url: null,
  });
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Tab 3: Inventory Mutation State
  const [adjustProductId, setAdjustProductId] = useState('');
  const [adjustChangeType, setAdjustChangeType] = useState<'RESTOCK' | 'OPNAME_ADJUST'>('RESTOCK');
  const [adjustAmount, setAdjustAmount] = useState<number>(10);
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustSuccessMessage, setAdjustSuccessMessage] = useState<string | null>(null);
  const [adjustErrorMessage, setAdjustErrorMessage] = useState<string | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);

  const currentUser = user || posRepository.getCurrentUser();
  const isOwner =
    initialIsOwner ??
    Boolean((isAuthenticated || posRepository.getCurrentUser()) && currentUser?.role === 'OWNER');

  // Navigation back to POS
  const navigateToPos = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  // Handle Owner Username/Password Login if unauthenticated or logged in as Cashier
  const handleOwnerLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!ownerUsername.trim() || ownerPassword.length < 4) {
      setLoginError('Masukkan username dan password Owner yang valid');
      return;
    }
    setIsLoading(true);
    try {
      await login(ownerUsername.trim().toLowerCase(), ownerPassword);
      const currentUser = posRepository.getCurrentUser();
      if (currentUser?.role !== 'OWNER') {
        setLoginError('Akun ini adalah Kasir biasa. Hanya role OWNER yang dapat mengakses Back-Office.');
      } else {
        setOwnerUsername('');
        setOwnerPassword('');
      }
    } catch (err) {
      setLoginError((err as Error)?.message || 'Username atau password salah');
    } finally {
      setIsLoading(false);
    }
  };

  // Load Reports Summary
  const loadReports = useCallback(async () => {
    if (!isOwner) return;
    setIsReportsLoading(true);
    try {
      const fromMs = dateStrToWibStartMs(fromDate);
      const toMs = dateStrToWibEndMs(toDate);
      const data = await posRepository.getAdminReportSummary(fromMs, toMs);
      setSummary(data);
    } catch (err) {
      console.error('Failed to load reports summary:', err);
    } finally {
      setIsReportsLoading(false);
    }
  }, [isOwner, fromDate, toDate]);

  // Load Analytics Graphs
  const loadAnalytics = useCallback(
    async (filters: AnalyticsFilterQuery) => {
      if (!isOwner) return;
      setIsAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const data = await posRepository.getAdminAnalytics(filters);
        setAnalytics(data);
      } catch (err) {
        setAnalyticsError(
          err instanceof Error ? err.message : 'Gagal memuat data grafik analitik'
        );
      } finally {
        setIsAnalyticsLoading(false);
      }
    },
    [isOwner]
  );

  // Load Products for Catalog & Analytics Item Dropdown
  const loadProducts = useCallback(async () => {
    if (!isOwner) return;
    setIsCatalogLoading(true);
    try {
      const data = await posRepository.getAdminProducts();
      setProducts(data);
    } catch (err) {
      console.error('Failed to load admin products:', err);
    } finally {
      setIsCatalogLoading(false);
    }
  }, [isOwner]);

  const loadDiscounts = useCallback(async () => {
    if (!isOwner) return;
    setIsDiscountsLoading(true);
    try {
      const data = await posRepository.getAdminDiscounts();
      setDiscounts(data);
    } catch (err) {
      console.error('Failed to load admin discounts:', err);
    } finally {
      setIsDiscountsLoading(false);
    }
  }, [isOwner]);

  const loadCustomers = useCallback(async () => {
    if (!isOwner) return;
    setIsCustomersLoading(true);
    try {
      const data = await posRepository.getAdminCustomers();
      setCustomersByMembership(data);
    } catch (err) {
      console.error('Failed to load admin customers:', err);
    } finally {
      setIsCustomersLoading(false);
    }
  }, [isOwner]);

  const loadUsers = useCallback(async () => {
    if (!isOwner) return;
    setIsCashiersLoading(true);
    try {
      const users = await posRepository.getAdminUsers();
      setCashiers(users);
    } catch (err) {
      console.error('Failed to load admin users:', err);
    } finally {
      setIsCashiersLoading(false);
    }
  }, [isOwner]);

  const loadAttendance = useCallback(
    async (params?: { from?: number; to?: number; user_id?: string }) => {
      if (!isOwner) return;
      try {
        const logs = await posRepository.getAttendanceLogs(params);
        setAttendanceLogs(logs);
      } catch (err) {
        console.error('Failed to load attendance logs:', err);
      }
    },
    [isOwner]
  );

  useEffect(() => {
    if (!isOwner) return;
    if (activeTab === 'REPORTS') {
      void loadReports();
      void loadProducts();
    } else if (activeTab === 'CATALOG' || activeTab === 'INVENTORY') {
      void loadProducts();
      if (activeTab === 'INVENTORY') {
        void loadReports();
      }
    } else if (activeTab === 'DISCOUNTS') {
      void loadProducts();
      void loadDiscounts();
    } else if (activeTab === 'CUSTOMERS') {
      void loadCustomers();
    } else if (activeTab === 'CASHIERS') {
      void loadUsers();
      void loadAttendance();
    }
  }, [
    isOwner,
    activeTab,
    loadReports,
    loadProducts,
    loadDiscounts,
    loadCustomers,
    loadUsers,
    loadAttendance,
  ]);

  useEffect(() => {
    if (isOwner && activeTab === 'REPORTS') {
      void loadAnalytics(analyticsFilters);
    }
  }, [isOwner, activeTab, analyticsFilters, loadAnalytics]);

  const selectAdminTab = (tabId: AdminTab) => {
    setActiveTab(tabId);
    const btn = tabButtonRefs.current[tabId];
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const currentIndex = OWNER_TABS.findIndex((t) => t.id === activeTab);
    if (currentIndex === -1) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % OWNER_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + OWNER_TABS.length) % OWNER_TABS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = OWNER_TABS.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const nextTab = OWNER_TABS[nextIndex]!;
      selectAdminTab(nextTab.id);
      tabButtonRefs.current[nextTab.id]?.focus();
    }
  };

  // Open modal for Create Product
  const handleOpenCreateModal = () => {
    setEditingProduct(null);
    setFormData({
      sku: '',
      name: '',
      category: 'COFFEE',
      inventory_type: 'AVAILABILITY_ONLY',
      sell_price: 20000,
      cost_price: 10000,
      unit: 'cup',
      stock_qty: 0,
      is_available: 1,
      image_url: null,
    });
    setFormError(null);
    setUploadStatus(null);
    setIsProductModalOpen(true);
  };

  // Open modal for Edit Product
  const handleOpenEditModal = (p: ProductEntity) => {
    setEditingProduct(p);
    setFormData({
      sku: p.sku,
      name: p.name,
      category: p.category,
      inventory_type: p.inventory_type,
      sell_price: p.sell_price,
      cost_price: p.cost_price,
      unit: p.unit,
      stock_qty: p.stock_qty,
      is_available: p.is_available,
      image_url: p.image_url,
    });
    setFormError(null);
    setUploadStatus(null);
    setIsProductModalOpen(true);
  };

  // Instant toggle is_available
  const handleToggleAvailability = async (p: ProductEntity) => {
    const nextAvailability = p.is_available === 1 ? 0 : 1;
    // Optimistic update
    setProducts((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, is_available: nextAvailability } : item))
    );
    try {
      await posRepository.updateProduct(p.id, { is_available: nextAvailability });
    } catch (err) {
      console.error('Failed to update availability:', err);
      // Revert on failure
      setProducts((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, is_available: p.is_available } : item))
      );
    }
  };

  // Handle Image Upload & Client Compression
  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadStatus('Mengompresi gambar ke .webp < 40KB...');
    setFormError(null);

    try {
      const originalSize = file.size;
      const compressedBlob = await compressImageToWebp(file, { maxDimension: 400, maxBytes: MAX_IMAGE_BYTES });

      setUploadStatus(
        `Kompresi berhasil (${(originalSize / 1024).toFixed(1)} KB → ${(compressedBlob.size / 1024).toFixed(1)} KB). Mengunggah ke R2...`
      );

      const result = await posRepository.uploadImage(compressedBlob);
      setFormData((prev) => ({ ...prev, image_url: result.url }));
      setUploadStatus(`Unggah sukses! (${(compressedBlob.size / 1024).toFixed(1)} KB)`);
    } catch (err) {
      console.error('Compression/upload error:', err);
      setUploadStatus(null);
      setFormError((err as Error)?.message || 'Gagal mengompresi atau mengunggah gambar');
    }
  };

  // Submit Add / Edit Product Form
  const handleProductFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    try {
      if (editingProduct) {
        await posRepository.updateProduct(editingProduct.id, {
          sku: formData.sku,
          name: formData.name,
          category: formData.category,
          inventory_type: formData.inventory_type,
          sell_price: Math.round(Number(formData.sell_price)),
          cost_price: Math.round(Number(formData.cost_price)),
          unit: formData.unit,
          is_available: formData.is_available,
          image_url: formData.image_url,
        });
      } else {
        await posRepository.createProduct({
          sku: formData.sku,
          name: formData.name,
          category: formData.category,
          inventory_type: formData.inventory_type,
          sell_price: Math.round(Number(formData.sell_price)),
          cost_price: Math.round(Number(formData.cost_price)),
          unit: formData.unit,
          stock_qty: Number(formData.stock_qty),
          is_available: formData.is_available,
          image_url: formData.image_url,
        });
      }
      setIsProductModalOpen(false);
      await loadProducts();
    } catch (err) {
      setFormError((err as Error)?.message || 'Gagal menyimpan produk');
    }
  };

  // Handle Inventory Adjust Form
  const handleInventoryAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjustErrorMessage(null);
    setAdjustSuccessMessage(null);

    if (!adjustProductId) {
      setAdjustErrorMessage('Pilih produk yang ingin disesuaikan stoknya');
      return;
    }

    setIsAdjusting(true);
    try {
      const res = await posRepository.adjustInventory({
        product_id: adjustProductId,
        change_type: adjustChangeType,
        amount: Number(adjustAmount),
        notes: adjustNotes || undefined,
      });

      setAdjustSuccessMessage(
        `Sukses! Stok akhir: ${res.stock_after} (Perubahan: ${res.qty_delta > 0 ? '+' : ''}${res.qty_delta})`
      );
      setAdjustNotes('');
      await loadProducts();
      await loadReports();
    } catch (err) {
      setAdjustErrorMessage((err as Error)?.message || 'Gagal menyesuaikan stok');
    } finally {
      setIsAdjusting(false);
    }
  };

  // Filter products for Catalog Tab
  const filteredProducts = products.filter((p) => {
    const matchesCat = catalogCategory === 'ALL' || p.category === catalogCategory;
    const query = catalogSearch.toLowerCase().trim();
    const matchesQuery =
      !query || p.name.toLowerCase().includes(query) || p.sku.toLowerCase().includes(query);
    return matchesCat && matchesQuery;
  });

  // Tracked stock products for Restock / Opname Tab
  const trackedStockProducts = products.filter((p) => p.inventory_type === 'TRACKED_STOCK');

  // Guard screen: Require Owner Username & Password login
  if (!isOwner) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-stone-100 p-4 font-sans text-stone-900">
        <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-8 shadow-xl">
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-600 text-2xl font-black text-white shadow-md">
              👑
            </div>
            <h1 className="mt-4 text-2xl font-black tracking-tight text-stone-900">
              Koncoku Back-Office
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Area khusus Owner Koncoku Cafe &amp; Roastery. Masuk dengan Username &amp; Password Owner untuk membuka dashboard audit &amp; manajemen.
            </p>
          </div>

          <form onSubmit={handleOwnerLoginSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="owner-username-input" className="block text-xs font-bold text-stone-700 uppercase tracking-wider">
                Username Owner
              </label>
              <input
                id="owner-username-input"
                type="text"
                autoComplete="username"
                value={ownerUsername}
                onChange={(e) => setOwnerUsername(e.target.value)}
                placeholder="owner"
                autoFocus
                className="mt-1 block w-full rounded-2xl border border-stone-300 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div>
              <label htmlFor="owner-password-input" className="block text-xs font-bold text-stone-700 uppercase tracking-wider">
                Password Owner
              </label>
              <input
                id="owner-password-input"
                type="password"
                autoComplete="current-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="••••••"
                className="mt-1 block w-full rounded-2xl border border-stone-300 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            {loginError && (
              <div className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600 border border-red-200">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || !ownerUsername.trim() || ownerPassword.length < 4}
              className="w-full rounded-2xl bg-stone-900 py-3.5 text-sm font-bold text-white shadow hover:bg-stone-800 disabled:opacity-50 transition-all active:scale-[0.98]"
            >
              {isLoading ? 'Memverifikasi...' : 'Buka Dashboard Owner'}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-stone-100 flex items-center justify-between">
            <button
              type="button"
              onClick={navigateToPos}
              className="text-xs font-bold text-stone-600 hover:text-stone-900 flex items-center gap-1"
            >
              ← Kembali ke Layar Kasir
            </button>
            {isAuthenticated && (
              <button
                type="button"
                onClick={logout}
                className="text-xs font-bold text-red-600 hover:text-red-700"
              >
                Ganti Akun
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-stone-100 font-sans text-stone-900 flex flex-col">
      {/* Top Navbar */}
      <header className="flex-shrink-0 z-30 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-6 py-3 shadow-sm">
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-sm font-black text-white shadow-sm font-mono">
            👑
          </div>
          <div>
            <h1 className="text-base font-black tracking-tight text-stone-900 leading-none">
              KONCOKU BACK-OFFICE
            </h1>
            <span className="text-[11px] font-medium text-stone-600">
              Audit Laba, Promo, CRM, Inventori &amp; Kasir
            </span>
          </div>
        </div>

        {/* Single-row Horizontal Scrollable Accessible Tablist */}
        <nav
          role="tablist"
          aria-label="Menu Back-Office Owner"
          onKeyDown={handleTabListKeyDown}
          className="tablist-scroll-row order-3 lg:order-2 w-full lg:w-auto max-w-full items-center gap-1 rounded-2xl bg-stone-100 p-1 border border-stone-200 text-xs font-bold"
        >
          {OWNER_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[tab.id] = el;
                }}
                id={`owner-tab-${tab.id.toLowerCase()}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`owner-panel-${tab.id.toLowerCase()}`}
                tabIndex={selected ? 0 : -1}
                data-testid={tab.testId}
                onClick={() => selectAdminTab(tab.id)}
                className={`relative flex-none whitespace-nowrap rounded-xl px-3.5 py-2 transition-colors ${
                  selected
                    ? 'bg-white text-stone-900 shadow-sm after:content-[""] after:absolute after:inset-x-3 after:bottom-0.5 after:border-b-2 after:border-amber-600'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* User Info & Actions */}
        <div className="flex items-center gap-3 order-2 lg:order-3 shrink-0">
          <button
            type="button"
            onClick={navigateToPos}
            className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50 transition-all flex items-center gap-1.5"
          >
            <span>🖥️</span>
            <span>Buka Layar Kasir</span>
          </button>

          <div className="text-right border-l border-stone-200 pl-3">
            <div className="text-xs font-bold text-stone-900">{user?.name}</div>
            <div className="text-[10px] text-amber-700 font-mono font-semibold">ROLE: OWNER</div>
          </div>

          <button
            type="button"
            onClick={logout}
            title="Keluar"
            className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50 hover:text-stone-900"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 p-6 overflow-y-auto max-w-7xl w-full mx-auto">
        {/* ========================================================= */}
        {/* TAB 1: RINGKASAN AUDIT LABA & HPP                         */}
        {/* ========================================================= */}
        {activeTab === 'REPORTS' && (
          <div
            id="owner-panel-reports"
            role="tabpanel"
            aria-labelledby="owner-tab-reports"
            className="space-y-6"
            data-testid="owner-reports-section"
          >
            {/* Filter Date Range Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-stone-600 uppercase tracking-wider">
                  Rentang Tanggal:
                </span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
                <span className="text-xs text-stone-400">s/d</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />
                <button
                  type="button"
                  onClick={loadReports}
                  disabled={isReportsLoading}
                  className="rounded-xl bg-stone-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-stone-800 transition-all disabled:opacity-50"
                >
                  {isReportsLoading ? 'Memuat...' : 'Terapkan Filter'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="text-xs text-stone-600 font-mono">
                  Status: Hanya menghitung transaksi <span className="font-bold text-emerald-600">COMPLETED</span> (Void dikecualikan)
                </div>
                <RawExportPanel fromDate={fromDate} toDate={toDate} />
              </div>
            </div>

            {/* Metric Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Omzet Kotor */}
              <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-stone-600 uppercase tracking-wider">
                  <span>Total Omzet Kotor</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 text-[10px]">
                    {summary?.total_transactions || 0} Trx
                  </span>
                </div>
                <div className="mt-3 text-2xl font-black text-stone-900">
                  {formatRupiah(summary?.total_omzet || 0)}
                </div>
                <div className="mt-1 text-[11px] text-stone-600">
                  Total pemasukan penjualan lunas
                </div>
              </div>

              {/* Total HPP */}
              <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-stone-600 uppercase tracking-wider">
                  <span>Total HPP (Modal)</span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700 text-[10px]">
                    Cost Basis
                  </span>
                </div>
                <div className="mt-3 text-2xl font-black text-stone-800">
                  {formatRupiah(summary?.total_cost || 0)}
                </div>
                <div className="mt-1 text-[11px] text-stone-600">
                  Total harga pokok bahan & produk
                </div>
              </div>

              {/* Laba Bersih / Margin */}
              <div className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800 uppercase tracking-wider">
                  <span>Laba Kotor (Margin)</span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800 text-[10px] font-mono">
                    {summary?.total_omzet
                      ? `${Math.round((summary.gross_profit / summary.total_omzet) * 100)}%`
                      : '0%'}
                  </span>
                </div>
                <div className="mt-3 text-2xl font-black text-emerald-700">
                  {formatRupiah(summary?.gross_profit || 0)}
                </div>
                <div className="mt-1 text-[11px] text-emerald-600">
                  Omzet dikurangi HPP (Net Gross)
                </div>
              </div>

              {/* Total Void */}
              <div className="rounded-3xl border border-rose-200 bg-rose-50/50 p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-rose-800 uppercase tracking-wider">
                  <span>Struk Dibatalkan (Void)</span>
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800 text-[10px]">
                    Audit Log
                  </span>
                </div>
                <div className="mt-3 text-2xl font-black text-rose-700">
                  {summary?.total_void_transactions || 0} <span className="text-sm font-semibold">Struk</span>
                </div>
                <div className="mt-1 text-[11px] text-rose-600">
                  Nilai: {formatRupiah(summary?.total_void_amount || 0)} (dikeluarkan dari laba)
                </div>
              </div>
            </div>

            {/* Stage 8 Net Financial Summary Cards (Belanja Mendadak & Net Margin) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-3xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-amber-800 uppercase tracking-wider">
                  <span>Belanja Mendadak (Expenses)</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 text-[10px]">
                    Shift &amp; Owner
                  </span>
                </div>
                <div className="mt-2 text-2xl font-black text-amber-800">
                  {formatRupiah(summary?.total_expenses || 0)}
                </div>
                <div className="mt-1 text-[11px] text-amber-700">
                  Total pengeluaran operasional tercatat pada periode terpilih
                </div>
              </div>

              <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-stone-700 uppercase tracking-wider">
                  <span>Net Margin (Laba Bersih)</span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700 text-[10px] font-mono">
                    Laba Kotor - Expenses
                  </span>
                </div>
                {(() => {
                  const netMarginValue =
                    summary?.net_margin ??
                    ((summary?.gross_profit || 0) - (summary?.total_expenses || 0));
                  return (
                    <div
                      className={`mt-2 text-2xl font-black ${
                        netMarginValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatRupiah(netMarginValue)}
                    </div>
                  );
                })()}
                <div className="mt-1 text-[11px] text-stone-600">
                  Profit bersih setelah potongan HPP dan belanja operasional
                </div>
              </div>
            </div>

            {/* Payment Method Breakdown */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
                Rincian Per Metode Pembayaran
              </h2>
              <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* CASH */}
                <div className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-700">💵 TUNAI (CASH)</span>
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-700 font-mono">
                      {summary?.payment_breakdown.CASH.count || 0} Trx
                    </span>
                  </div>
                  <div className="mt-2 text-xl font-black text-stone-900">
                    {formatRupiah(summary?.payment_breakdown.CASH.total || 0)}
                  </div>
                </div>

                {/* QRIS */}
                <div className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-700">📱 QRIS</span>
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-700 font-mono">
                      {summary?.payment_breakdown.QRIS.count || 0} Trx
                    </span>
                  </div>
                  <div className="mt-2 text-xl font-black text-stone-900">
                    {formatRupiah(summary?.payment_breakdown.QRIS.total || 0)}
                  </div>
                </div>

                {/* TRANSFER */}
                <div className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-stone-700">🏦 TRANSFER BANK</span>
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-700 font-mono">
                      {summary?.payment_breakdown.TRANSFER.count || 0} Trx
                    </span>
                  </div>
                  <div className="mt-2 text-xl font-black text-stone-900">
                    {formatRupiah(summary?.payment_breakdown.TRANSFER.total || 0)}
                  </div>
                </div>
              </div>
            </div>

            {/* Stage 8 & 10 Reactive Visual Analytics (Mingguan [Default] / Bulanan / Tahunan) */}
            <AnalyticsChartsPanel
              analytics={analytics}
              filters={analyticsFilters}
              products={products}
              isLoading={isAnalyticsLoading}
              error={analyticsError}
              onChangeFilters={setAnalyticsFilters}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: KATALOG & KETERSEDIAAN CEPAT (READY / HABIS)       */}
        {/* ========================================================= */}
        {activeTab === 'CATALOG' && (
          <div
            id="owner-panel-catalog"
            role="tabpanel"
            aria-labelledby="owner-tab-catalog"
            className="space-y-6"
            data-testid="owner-catalog-section"
          >
            {/* Top Bar: Search, Category Filter, Add Button */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  placeholder="Cari nama kopi, alat, atau SKU..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  className="w-64 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                />

                <select
                  value={catalogCategory}
                  onChange={(e) => setCatalogCategory(e.target.value as ProductCategory | 'ALL')}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                >
                  <option value="ALL">Semua Kategori</option>
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="open-bulk-import-button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 shadow-sm hover:bg-stone-50 transition-all active:scale-95"
                >
                  <span>📥</span>
                  <span>Import Menu Excel</span>
                </button>
                <button
                  type="button"
                  data-testid="add-product-button"
                  onClick={handleOpenCreateModal}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 transition-all active:scale-95"
                >
                  <span>➕</span>
                  <span>Tambah Produk Baru</span>
                </button>
              </div>
            </div>

            {/* Products Table */}
            <div className="rounded-3xl border border-stone-200 bg-white shadow-sm overflow-hidden flex flex-col">
              <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-270px)] min-h-[350px]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-200 shadow-xs">
                    <tr className="font-bold text-stone-600 uppercase tracking-wider">
                      <th className="py-3.5 px-4 bg-stone-50">Produk</th>
                      <th className="py-3.5 px-4 bg-stone-50">SKU / Kategori</th>
                      <th className="py-3.5 px-4 bg-stone-50">Tipe Inventori</th>
                      <th className="py-3.5 px-4 bg-stone-50 text-right">Harga Jual</th>
                      <th className="py-3.5 px-4 bg-stone-50 text-right">HPP (Modal)</th>
                      <th className="py-3.5 px-4 bg-stone-50 text-center">Stok Fisik</th>
                      <th className="py-3.5 px-4 bg-stone-50 text-center">Ketersediaan Cepat</th>
                      <th className="py-3.5 px-4 bg-stone-50 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-stone-400">
                          {isCatalogLoading ? 'Memuat katalog produk...' : 'Tidak ada produk ditemukan'}
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map((p) => {
                        const isReady = p.is_available === 1;
                        return (
                          <tr key={p.id} className="hover:bg-stone-50/70 transition-colors">
                            {/* Product Image & Name */}
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                {p.image_url ? (
                                  <img
                                    src={p.image_url}
                                    alt={p.name}
                                    className="h-10 w-10 rounded-xl object-cover border border-stone-200"
                                  />
                                ) : (
                                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-xs font-black text-amber-800">
                                    {p.name.slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                                <div>
                                  <div className="font-bold text-stone-900">{p.name}</div>
                                  <div className="text-[10px] text-stone-600 font-mono">v{p.version}</div>
                                </div>
                              </div>
                            </td>

                            {/* SKU & Category */}
                            <td className="py-3 px-4">
                              <div className="font-mono text-stone-800 font-semibold">{p.sku}</div>
                              <span className="inline-block mt-0.5 rounded-full bg-stone-100 px-2 py-0.5 text-[9px] font-bold text-stone-600">
                                {p.category.replace(/_/g, ' ')}
                              </span>
                            </td>

                            {/* Inventory Type */}
                            <td className="py-3 px-4">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  p.inventory_type === 'TRACKED_STOCK'
                                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                    : 'bg-stone-100 text-stone-600'
                                }`}
                              >
                                {p.inventory_type === 'TRACKED_STOCK' ? 'Stok Dihitung' : 'Siap Saji'}
                              </span>
                            </td>

                            {/* Sell Price */}
                            <td className="py-3 px-4 text-right font-black text-stone-900">
                              {formatRupiah(p.sell_price)}
                            </td>

                            {/* Cost Price (HPP) */}
                            <td className="py-3 px-4 text-right font-bold text-stone-600">
                              {formatRupiah(p.cost_price)}
                            </td>

                            {/* Stock Qty */}
                            <td className="py-3 px-4 text-center">
                              {p.inventory_type === 'TRACKED_STOCK' ? (
                                <span
                                  className={`font-mono font-bold ${
                                    p.stock_qty <= 0
                                      ? 'text-rose-600'
                                      : p.stock_qty <= 3
                                      ? 'text-amber-600'
                                      : 'text-stone-800'
                                  }`}
                                >
                                  {p.stock_qty} {p.unit}
                                </span>
                              ) : (
                                <span className="text-stone-400 font-mono">-</span>
                              )}
                            </td>

                            {/* Instant Toggle Ready / Habis */}
                            <td className="py-3 px-4 text-center">
                              <button
                                type="button"
                                data-testid={`toggle-availability-${p.id}`}
                                onClick={() => handleToggleAvailability(p)}
                                className={`rounded-full px-3 py-1 text-[11px] font-bold shadow-sm transition-all active:scale-95 ${
                                  isReady
                                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    : 'bg-rose-600 text-white hover:bg-rose-700'
                                }`}
                              >
                                {isReady ? '✓ Ready' : '✕ Habis'}
                              </button>
                            </td>

                            {/* Action Edit */}
                            <td className="py-3 px-4 text-center">
                              <button
                                type="button"
                                data-testid={`edit-product-${p.id}`}
                                onClick={() => handleOpenEditModal(p)}
                                className="rounded-xl border border-stone-200 bg-white px-3 py-1 font-bold text-stone-700 hover:bg-stone-50 transition-all"
                              >
                                Edit
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 5: RESTOCK & STOK OPNAME + BELANJA MENDADAK           */}
        {/* ========================================================= */}
        {activeTab === 'INVENTORY' && (
          <div
            id="owner-panel-inventory"
            role="tabpanel"
            aria-labelledby="owner-tab-inventory"
            className="space-y-6"
            data-testid="owner-inventory-section"
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Form Penyesuaian Stok (Restock / Opname) */}
              <div className="lg:col-span-1 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="text-lg">⚖️</span>
                  <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
                    Form Mutasi & Opname
                  </h2>
                </div>
                <p className="mt-1 text-xs text-stone-600">
                  Perbarui stok fisik biji kopi, alat, atau bahan baku secara atomik ke buku besar.
                </p>

                <form onSubmit={handleInventoryAdjustSubmit} className="mt-5 space-y-4 text-xs">
                  {/* Select Product */}
                  <div>
                    <label htmlFor="adjust-product-select" className="block font-bold text-stone-700 uppercase tracking-wider">
                      Pilih Produk (Tracked Stock)
                    </label>
                    <select
                      id="adjust-product-select"
                      value={adjustProductId}
                      onChange={(e) => setAdjustProductId(e.target.value)}
                      className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    >
                      <option value="">-- Pilih Produk --</option>
                      {trackedStockProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Stok Saat Ini: {p.stock_qty} {p.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Operation Type: RESTOCK vs OPNAME_ADJUST */}
                  <div>
                    <span className="block font-bold text-stone-700 uppercase tracking-wider">
                      Jenis Operasi Mutasi
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAdjustChangeType('RESTOCK')}
                        className={`rounded-xl p-2.5 font-bold transition-all border ${
                          adjustChangeType === 'RESTOCK'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                            : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        ➕ RESTOCK (Tambah)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustChangeType('OPNAME_ADJUST')}
                        className={`rounded-xl p-2.5 font-bold transition-all border ${
                          adjustChangeType === 'OPNAME_ADJUST'
                            ? 'bg-purple-50 border-purple-500 text-purple-800'
                            : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        📐 OPNAME (Set Fisik)
                      </button>
                    </div>
                  </div>

                  {/* Amount */}
                  <div>
                    <label htmlFor="adjust-amount-input" className="block font-bold text-stone-700 uppercase tracking-wider">
                      {adjustChangeType === 'RESTOCK'
                        ? 'Jumlah Stok Ditambahkan (+)'
                        : 'Hasil Hitung Fisik Terkini (=)'}
                    </label>
                    <input
                      id="adjust-amount-input"
                      type="number"
                      step="any"
                      min="0"
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(Number(e.target.value))}
                      className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-mono text-base font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>

                  {/* Notes */}
                  <div>
                    <label htmlFor="adjust-notes-input" className="block font-bold text-stone-700 uppercase tracking-wider">
                      Catatan Mutasi
                    </label>
                    <input
                      id="adjust-notes-input"
                      type="text"
                      placeholder="Contoh: Kiriman supplier 5kg, Opname shift malam"
                      value={adjustNotes}
                      onChange={(e) => setAdjustNotes(e.target.value)}
                      className="mt-1 block w-full rounded-xl border border-stone-300 p-2.5 font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>

                  {adjustErrorMessage && (
                    <div className="rounded-xl bg-red-50 p-2.5 font-semibold text-red-600 border border-red-200">
                      {adjustErrorMessage}
                    </div>
                  )}

                  {adjustSuccessMessage && (
                    <div className="rounded-xl bg-emerald-50 p-2.5 font-semibold text-emerald-700 border border-emerald-200">
                      {adjustSuccessMessage}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isAdjusting}
                    className="w-full rounded-xl bg-stone-900 py-3 font-bold text-white shadow-sm hover:bg-stone-800 transition-all disabled:opacity-50 active:scale-95"
                  >
                    {isAdjusting ? 'Menyimpan Mutasi...' : 'Eksekusi Mutasi Stok'}
                  </button>
                </form>
              </div>

              {/* Buku Besar inventory_logs */}
              <div className="lg:col-span-2 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm overflow-hidden">
                <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                  <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
                    Riwayat Buku Besar Stok (Append-Only Ledger)
                  </h2>
                  <span className="text-xs text-stone-600 font-mono">20 Entri Terakhir</span>
                </div>

                <div className="mt-4 overflow-x-auto overflow-y-auto max-h-[calc(100vh-320px)] min-h-[300px]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10 bg-stone-50 border-b border-stone-100 shadow-xs">
                      <tr className="font-bold text-stone-600 uppercase">
                        <th className="py-2.5 px-3 bg-stone-50">Waktu</th>
                        <th className="py-2.5 px-3 bg-stone-50">Produk</th>
                        <th className="py-2.5 px-3 bg-stone-50 text-center">Tipe</th>
                        <th className="py-2.5 px-3 bg-stone-50 text-right">Delta</th>
                        <th className="py-2.5 px-3 bg-stone-50 text-right">Stok Akhir</th>
                        <th className="py-2.5 px-3 bg-stone-50">Catatan / Pencatat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 font-medium">
                      {!summary?.recent_inventory_logs || summary.recent_inventory_logs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-stone-400">
                            Belum ada riwayat mutasi stok
                          </td>
                        </tr>
                      ) : (
                        summary.recent_inventory_logs.map((log) => {
                          const isPositive = log.qty_delta > 0;
                          return (
                            <tr key={log.id} className="hover:bg-stone-50/50">
                              <td className="py-2.5 px-3 font-mono text-[11px] text-stone-600">
                                {new Date(log.created_at).toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-stone-900">
                                {log.product_name}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                    log.change_type === 'RESTOCK'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : log.change_type === 'OPNAME_ADJUST'
                                      ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                      : log.change_type === 'VOID_RETURN'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-blue-50 text-blue-700'
                                  }`}
                                >
                                  {log.change_type}
                                </span>
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono font-bold ${
                                  isPositive ? 'text-emerald-600' : 'text-stone-700'
                                }`}
                              >
                                {isPositive ? `+${log.qty_delta}` : log.qty_delta}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-stone-900">
                                {log.stock_after}
                              </td>
                              <td className="py-2.5 px-3 text-stone-600">
                                <div>{log.notes || '-'}</div>
                                <div className="text-[10px] text-stone-600">Oleh: {log.created_by_name}</div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Sub-panel Belanja Mendadak (Ringkas dalam Tab Restock & Stok Opname) */}
            <InventoryExpensesSection
              onExpenseCreated={() => {
                void loadReports();
                void loadAnalytics(analyticsFilters);
              }}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: DISKON & PROMOSI                                   */}
        {/* ========================================================= */}
        {activeTab === 'DISCOUNTS' && (
          <div
            id="owner-panel-discounts"
            role="tabpanel"
            aria-labelledby="owner-tab-discounts"
            data-testid="owner-discounts-section"
          >
            <DiscountsTab
              discounts={discounts}
              products={products}
              isLoading={isDiscountsLoading}
              onRefresh={loadDiscounts}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 4: DATABASE CUSTOMER (KONCO & KOMPENI)                */}
        {/* ========================================================= */}
        {activeTab === 'CUSTOMERS' && (
          <div
            id="owner-panel-customers"
            role="tabpanel"
            aria-labelledby="owner-tab-customers"
            data-testid="owner-customers-section"
          >
            <CustomersTab
              konco={customersByMembership.konco}
              kompeni={customersByMembership.kompeni}
              isLoading={isCustomersLoading}
              onRefresh={loadCustomers}
            />
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 6: MANAJEMEN KASIR & LOG ABSENSI                      */}
        {/* ========================================================= */}
        {activeTab === 'CASHIERS' && (
          <div
            id="owner-panel-cashiers"
            role="tabpanel"
            aria-labelledby="owner-tab-cashiers"
            data-testid="owner-cashiers-section"
          >
            <CashiersAttendanceTab
              users={cashiers}
              attendanceLogs={attendanceLogs}
              isLoading={isCashiersLoading}
              onRefreshUsers={loadUsers}
              onFilterAttendance={loadAttendance}
            />
          </div>
        )}
      </main>

      {/* ========================================================= */}
      {/* MODAL: TAMBAH / EDIT PRODUK                               */}
      {/* ========================================================= */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <h2 className="text-base font-black text-stone-900">
                {editingProduct ? 'Edit Detail Produk' : 'Tambah Produk Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:text-stone-700"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleProductFormSubmit} className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                {/* SKU */}
                <div>
                  <label htmlFor="product-sku-input" className="block font-bold text-stone-700 uppercase">SKU Produk</label>
                  <input
                    id="product-sku-input"
                    type="text"
                    required
                    placeholder="COF-LATTE-01"
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-medium text-stone-900"
                  />
                </div>

                {/* Nama Produk */}
                <div>
                  <label htmlFor="product-name-input" className="block font-bold text-stone-700 uppercase">Nama Produk</label>
                  <input
                    id="product-name-input"
                    type="text"
                    required
                    placeholder="Cafe Latte Hot"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Kategori */}
                <div>
                  <label htmlFor="product-category-select" className="block font-bold text-stone-700 uppercase">Kategori</label>
                  <select
                    id="product-category-select"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value as ProductCategory })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
                  >
                    {PRODUCT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tipe Inventori */}
                <div>
                  <label htmlFor="product-inventory-type-select" className="block font-bold text-stone-700 uppercase">Tipe Inventori</label>
                  <select
                    id="product-inventory-type-select"
                    value={formData.inventory_type}
                    onChange={(e) => setFormData({ ...formData, inventory_type: e.target.value as InventoryType })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
                  >
                    <option value="AVAILABILITY_ONLY">AVAILABILITY_ONLY (Minuman/Siap Saji)</option>
                    <option value="TRACKED_STOCK">TRACKED_STOCK (Stok Dihitung)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Harga Jual (Rupiah Integer) */}
                <div>
                  <label htmlFor="product-sell-price-input" className="block font-bold text-stone-700 uppercase">
                    Harga Jual (Rp - Integer)
                  </label>
                  <input
                    id="product-sell-price-input"
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={formData.sell_price}
                    onChange={(e) => setFormData({ ...formData, sell_price: Math.round(Number(e.target.value)) })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-bold text-stone-900"
                  />
                </div>

                {/* HPP (Modal) */}
                <div>
                  <label htmlFor="product-cost-price-input" className="block font-bold text-stone-700 uppercase">
                    HPP / Modal (Rp - Integer)
                  </label>
                  <input
                    id="product-cost-price-input"
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={formData.cost_price}
                    onChange={(e) => setFormData({ ...formData, cost_price: Math.round(Number(e.target.value)) })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-bold text-stone-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Unit */}
                <div>
                  <label htmlFor="product-unit-input" className="block font-bold text-stone-700 uppercase">Satuan Unit</label>
                  <input
                    id="product-unit-input"
                    type="text"
                    required
                    placeholder="cup / pack / pcs / gram"
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-medium text-stone-900"
                  />
                </div>

                {/* Initial Stock (Only for new tracked product) */}
                {!editingProduct && formData.inventory_type === 'TRACKED_STOCK' && (
                  <div>
                    <label htmlFor="product-initial-stock-input" className="block font-bold text-stone-700 uppercase">Stok Awal</label>
                    <input
                      id="product-initial-stock-input"
                      type="number"
                      step="any"
                      min="0"
                      value={formData.stock_qty}
                      onChange={(e) => setFormData({ ...formData, stock_qty: Number(e.target.value) })}
                      className="mt-1 block w-full rounded-xl border border-stone-300 p-2 font-mono font-medium text-stone-900"
                    />
                  </div>
                )}
              </div>

              {/* Photo Upload with Client Compressor */}
              <div className="rounded-2xl border border-dashed border-stone-300 p-4 bg-stone-50">
                <span className="block font-bold text-stone-700 uppercase">
                  Foto Produk (Kompresi Otomatis .webp &lt; 40KB)
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileChange}
                  className="mt-2 block w-full text-xs text-stone-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-stone-900 file:text-white file:text-xs file:font-bold hover:file:bg-stone-800"
                />

                {uploadStatus && (
                  <div className="mt-2 text-[11px] font-semibold text-amber-700">
                    {uploadStatus}
                  </div>
                )}

                {formData.image_url && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={formData.image_url}
                      alt="Preview"
                      className="h-12 w-12 rounded-xl object-cover border border-stone-200"
                    />
                    <div className="text-[11px] text-stone-600 truncate max-w-xs font-mono">
                      {formData.image_url}
                    </div>
                  </div>
                )}
              </div>

              {formError && (
                <div className="rounded-xl bg-red-50 p-2.5 font-semibold text-red-600 border border-red-200">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 font-bold text-stone-600 hover:bg-stone-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white shadow-sm hover:bg-amber-700 transition-all"
                >
                  Simpan Produk
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: BULK IMPORT MENU EXCEL (6 KOLOM WAJIB)             */}
      {/* ========================================================= */}
      <CatalogImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onImported={loadProducts}
      />
    </div>
  );
};

export default OwnerDashboardPage;
