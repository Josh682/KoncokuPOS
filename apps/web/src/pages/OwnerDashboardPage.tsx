import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  type ProductEntity,
  type AdminReportSummary,
  type ProductCategory,
  type DiscountEntity,
  type PublicUser,
  type AttendanceLogEntity,
  type AdminCustomersByMembershipResponse,
  type AdminAnalyticsResponse,
  type AnalyticsFilterQuery,
  type AnalyticsPeriod,
  type PaymentMethod,
  DAY_MS,
  getWibParts,
} from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { isAbortError } from '../utils/async';
import { compressImageToWebp, MAX_IMAGE_BYTES } from '../utils/imageCompressor';
import {
  dateStrToWibEndMs,
  dateStrToWibStartMs,
  todayWibDateStr,
} from '../utils/format';
import { navigateTo } from '../utils/navigation';
import { BrandLogo } from '../components/common/BrandLogo';
import { LoginModal } from '../components/pos/LoginModal';
import { CatalogImportModal } from '../components/owner/CatalogImportModal';
import { DiscountsTab } from '../components/owner/DiscountsTab';
import { CustomersTab } from '../components/owner/CustomersTab';
import { CashiersAttendanceTab } from '../components/owner/CashiersAttendanceTab';
import { ReceivablesView } from '../components/receivables/ReceivablesView';
import { OwnerProfileTab } from '../components/owner/OwnerProfileTab';
import { ReportsAnalyticsTab } from '../components/owner/ReportsAnalyticsTab';
import { CatalogProductsTab } from '../components/owner/CatalogProductsTab';
import { InventoryOpnameTab } from '../components/owner/InventoryOpnameTab';
import { ProductFormModal, type ProductFormData } from '../components/owner/ProductFormModal';

type AdminTab =
  | 'REPORTS'
  | 'RECEIVABLES'
  | 'CATALOG'
  | 'DISCOUNTS'
  | 'CUSTOMERS'
  | 'INVENTORY'
  | 'CASHIERS'
  | 'PROFILE';

const OWNER_TABS: ReadonlyArray<{
  id: AdminTab;
  testId: string;
  label: string;
}> = [
  { id: 'REPORTS', testId: 'tab-reports-button', label: 'Ringkasan Laba & HPP' },
  { id: 'RECEIVABLES', testId: 'tab-receivables-button', label: 'Piutang' },
  { id: 'CATALOG', testId: 'tab-catalog-button', label: 'Katalog & Ketersediaan Cepat' },
  { id: 'DISCOUNTS', testId: 'tab-discounts-button', label: 'Diskon & Promosi' },
  { id: 'CUSTOMERS', testId: 'tab-customers-button', label: 'Database Customer' },
  { id: 'INVENTORY', testId: 'tab-inventory-button', label: 'Restock & Stok Opname' },
  { id: 'CASHIERS', testId: 'tab-cashiers-button', label: 'Kasir & Absensi' },
  { id: 'PROFILE', testId: 'tab-profile-button', label: 'Profil Owner' },
];

function computePresetDateRange(preset: AnalyticsPeriod, nowMs = Date.now()): {
  fromDate: string;
  toDate: string;
} {
  const toDate = todayWibDateStr(nowMs);
  if (preset === 'WEEKLY') {
    return { fromDate: todayWibDateStr(nowMs - 6 * DAY_MS), toDate };
  }
  if (preset === 'MONTHLY') {
    return { fromDate: todayWibDateStr(nowMs - 27 * DAY_MS), toDate };
  }
  // YEARLY: first day of month 11 months back in WIB
  const parts = getWibParts(nowMs);
  const totalMonths = parts.year * 12 + (parts.month - 1) - 11;
  const year = Math.floor(totalMonths / 12);
  const month1To12 = ((totalMonths % 12) + 12) % 12 + 1;
  return {
    fromDate: `${year}-${String(month1To12).padStart(2, '0')}-01`,
    toDate,
  };
}

export interface OwnerDashboardPageProps {
  initialIsOwner?: boolean;
}

export const OwnerDashboardPage: React.FC<OwnerDashboardPageProps> = ({ initialIsOwner }) => {
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);

  const [activeTab, setActiveTab] = useState<AdminTab>('REPORTS');

  // Tab 1: Unified Reports & Analytics State (7 days default matching WEEKLY)
  const [summary, setSummary] = useState<AdminReportSummary | null>(null);
  const [activeDatePreset, setActiveDatePreset] = useState<AnalyticsPeriod | 'CUSTOM'>('WEEKLY');
  const [fromDate, setFromDate] = useState<string>(
    () => computePresetDateRange('WEEKLY').fromDate
  );
  const [toDate, setToDate] = useState<string>(() => computePresetDateRange('WEEKLY').toDate);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | 'ALL'>('ALL');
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
  const [formData, setFormData] = useState<ProductFormData>({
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
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [togglingProductIds, setTogglingProductIds] = useState<Record<string, boolean>>({});
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Tab 3: Inventory Mutation State
  const [adjustProductId, setAdjustProductId] = useState('');
  const [adjustChangeType, setAdjustChangeType] = useState<'RESTOCK' | 'OPNAME_ADJUST'>('RESTOCK');
  const [adjustAmount, setAdjustAmount] = useState<number>(10);
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustSuccessMessage, setAdjustSuccessMessage] = useState<string | null>(null);
  const [adjustErrorMessage, setAdjustErrorMessage] = useState<string | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);

  const currentUser = user || posRepository.getCurrentUser();
  const isLoggedIn = Boolean(isAuthenticated || posRepository.getCurrentUser());
  const isOwner =
    initialIsOwner ??
    Boolean(isLoggedIn && currentUser?.role === 'OWNER');

  useEffect(() => {
    if (!initialIsOwner && isAuthenticated && currentUser && currentUser.role !== 'OWNER') {
      navigateTo('/');
    }
  }, [initialIsOwner, isAuthenticated, currentUser]);

  // Load Reports Summary
  const loadReports = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner) return;
      setIsReportsLoading(true);
      try {
        const fromMs = dateStrToWibStartMs(fromDate);
        const toMs = dateStrToWibEndMs(toDate);
        const data = await posRepository.getAdminReportSummary(fromMs, toMs, signal);
        if (!isMountedRef.current || signal?.aborted) return;
        setSummary(data);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        console.error('Failed to load reports summary:', err);
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsReportsLoading(false);
        }
      }
    },
    [isOwner, fromDate, toDate]
  );

  // Load Analytics Graphs (synced with global [fromDate, toDate] & payment method)
  const loadAnalytics = useCallback(
    async (
      filters: AnalyticsFilterQuery,
      range?: { fromDate: string; toDate: string },
      paymentMethod: PaymentMethod | 'ALL' = 'ALL',
      signal?: AbortSignal
    ) => {
      if (!isOwner) return;
      setIsAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const activeFrom = range?.fromDate ?? fromDate;
        const activeTo = range?.toDate ?? toDate;
        const fromMs = dateStrToWibStartMs(activeFrom);
        const toMs = dateStrToWibEndMs(activeTo);
        const data = await posRepository.getAdminAnalytics(
          {
            ...filters,
            from: fromMs,
            to: toMs,
            payment_method: paymentMethod,
          },
          signal
        );
        if (!isMountedRef.current || signal?.aborted) return;
        setAnalytics(data);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        setAnalyticsError(
          err instanceof Error ? err.message : 'Gagal memuat data grafik analitik'
        );
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsAnalyticsLoading(false);
        }
      }
    },
    [isOwner, fromDate, toDate]
  );

  const handleSelectDatePreset = (preset: AnalyticsPeriod) => {
    const nextRange = computePresetDateRange(preset);
    setActiveDatePreset(preset);
    setFromDate(nextRange.fromDate);
    setToDate(nextRange.toDate);
    setAnalyticsFilters((prev) => ({
      ...prev,
      period: preset,
    }));
  };

  const handleChangeAnalyticsFilters = (next: AnalyticsFilterQuery) => {
    if (next.period && next.period !== analyticsFilters.period) {
      const nextRange = computePresetDateRange(next.period);
      setActiveDatePreset(next.period);
      setFromDate(nextRange.fromDate);
      setToDate(nextRange.toDate);
    }
    setAnalyticsFilters(next);
  };

  const handleTogglePaymentMethodFilter = (method: PaymentMethod) => {
    setSelectedPaymentMethod((prev) => (prev === method ? 'ALL' : method));
  };

  // Load Products for Catalog & Analytics Item Dropdown
  const loadProducts = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner) return;
      setIsCatalogLoading(true);
      try {
        const data = await posRepository.getAdminProducts(signal);
        if (!isMountedRef.current || signal?.aborted) return;
        setProducts(data);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        console.error('Failed to load admin products:', err);
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsCatalogLoading(false);
        }
      }
    },
    [isOwner]
  );

  const loadDiscounts = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner) return;
      setIsDiscountsLoading(true);
      try {
        const data = await posRepository.getAdminDiscounts(signal);
        if (!isMountedRef.current || signal?.aborted) return;
        setDiscounts(data);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        console.error('Failed to load admin discounts:', err);
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsDiscountsLoading(false);
        }
      }
    },
    [isOwner]
  );

  const loadCustomers = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner) return;
      setIsCustomersLoading(true);
      try {
        const data = await posRepository.getAdminCustomers(signal);
        if (!isMountedRef.current || signal?.aborted) return;
        setCustomersByMembership(data);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        console.error('Failed to load admin customers:', err);
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsCustomersLoading(false);
        }
      }
    },
    [isOwner]
  );

  const loadUsers = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner) return;
      setIsCashiersLoading(true);
      try {
        const users = await posRepository.getAdminUsers(signal);
        if (!isMountedRef.current || signal?.aborted) return;
        setCashiers(users);
      } catch (err) {
        if (!isMountedRef.current || signal?.aborted || isAbortError(err)) return;
        console.error('Failed to load admin users:', err);
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsCashiersLoading(false);
        }
      }
    },
    [isOwner]
  );

  const attendanceControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      attendanceControllerRef.current?.abort();
    };
  }, []);

  const loadAttendance = useCallback(
    async (params?: { from?: number; to?: number; user_id?: string }, externalSignal?: AbortSignal) => {
      if (!isOwner) return;
      attendanceControllerRef.current?.abort();
      const controller = new AbortController();
      attendanceControllerRef.current = controller;

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
        } else {
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }

      try {
        const logs = await posRepository.getAttendanceLogs(params, controller.signal);
        if (!isMountedRef.current || controller.signal.aborted) return;
        setAttendanceLogs(logs);
      } catch (err) {
        if (!isMountedRef.current || controller.signal.aborted || isAbortError(err)) return;
        console.error('Failed to load attendance logs:', err);
      } finally {
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (attendanceControllerRef.current === controller) {
          attendanceControllerRef.current = null;
        }
      }
    },
    [isOwner]
  );

  useEffect(() => {
    if (!isOwner) return;
    const controller = new AbortController();
    const { signal } = controller;

    if (activeTab === 'REPORTS') {
      void loadReports(signal);
      void loadProducts(signal);
    } else if (activeTab === 'CATALOG' || activeTab === 'INVENTORY') {
      void loadProducts(signal);
      if (activeTab === 'INVENTORY') {
        void loadReports(signal);
      }
    } else if (activeTab === 'DISCOUNTS') {
      void loadProducts(signal);
      void loadDiscounts(signal);
    } else if (activeTab === 'CUSTOMERS') {
      void loadCustomers(signal);
    } else if (activeTab === 'CASHIERS') {
      void loadUsers(signal);
      void loadAttendance(undefined, signal);
    }

    return () => controller.abort();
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
    if (!isOwner || activeTab !== 'REPORTS') return;
    const controller = new AbortController();
    void loadAnalytics(
      analyticsFilters,
      { fromDate, toDate },
      selectedPaymentMethod,
      controller.signal
    );
    return () => controller.abort();
  }, [isOwner, activeTab, analyticsFilters, fromDate, toDate, selectedPaymentMethod, loadAnalytics]);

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

  // Instant toggle is_available with per-product in-flight lock
  const handleToggleAvailability = async (p: ProductEntity) => {
    if (togglingProductIds[p.id]) return;
    setTogglingProductIds((prev) => ({ ...prev, [p.id]: true }));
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
      if (isMountedRef.current) {
        setProducts((prev) =>
          prev.map((item) => (item.id === p.id ? { ...item, is_available: p.is_available } : item))
        );
      }
    } finally {
      if (isMountedRef.current) {
        setTogglingProductIds((prev) => {
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
      }
    }
  };

  // Handle Image Upload & Client Compression
  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isUploadingImage) return;

    setIsUploadingImage(true);
    setUploadStatus('Mengompresi gambar ke .webp < 40KB...');
    setFormError(null);

    try {
      const originalSize = file.size;
      const compressedBlob = await compressImageToWebp(file, { maxDimension: 400, maxBytes: MAX_IMAGE_BYTES });
      if (!isMountedRef.current) return;

      setUploadStatus(
        `Kompresi berhasil (${(originalSize / 1024).toFixed(1)} KB → ${(compressedBlob.size / 1024).toFixed(1)} KB). Mengunggah ke R2...`
      );

      const result = await posRepository.uploadImage(compressedBlob);
      if (!isMountedRef.current) return;
      setFormData((prev) => ({ ...prev, image_url: result.url }));
      setUploadStatus(`Unggah sukses! (${(compressedBlob.size / 1024).toFixed(1)} KB)`);
    } catch (err) {
      console.error('Compression/upload error:', err);
      if (!isMountedRef.current) return;
      setUploadStatus(null);
      setFormError((err as Error)?.message || 'Gagal mengompresi atau mengunggah gambar');
    } finally {
      if (isMountedRef.current) {
        setIsUploadingImage(false);
      }
    }
  };

  // Submit Add / Edit Product Form
  const handleProductFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProduct || isUploadingImage) return;
    setIsSavingProduct(true);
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
      if (!isMountedRef.current) return;
      setIsProductModalOpen(false);
      await loadProducts();
    } catch (err) {
      if (!isMountedRef.current) return;
      setFormError((err as Error)?.message || 'Gagal menyimpan produk');
    } finally {
      if (isMountedRef.current) {
        setIsSavingProduct(false);
      }
    }
  };

  // Handle Inventory Adjust Form
  const handleInventoryAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAdjusting) return;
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
      if (!isMountedRef.current) return;

      setAdjustSuccessMessage(
        `Sukses! Stok akhir: ${res.stock_after} (Perubahan: ${res.qty_delta > 0 ? '+' : ''}${res.qty_delta})`
      );
      setAdjustNotes('');
      await loadProducts();
      await loadReports();
    } catch (err) {
      if (!isMountedRef.current) return;
      setAdjustErrorMessage((err as Error)?.message || 'Gagal menyesuaikan stok');
    } finally {
      if (isMountedRef.current) {
        setIsAdjusting(false);
      }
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

  // Unified login / non-Owner role guard
  if (!isOwner) {
    if (!isLoggedIn || !currentUser) {
      return (
        <div className="min-h-screen w-screen bg-gradient-to-br from-[#0d4715] via-[#F6F1E7] to-[#2B1B12]">
          <LoginModal initialIsAuthenticated={false} />
        </div>
      );
    }

    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0d4715] p-4 font-sans text-stone-900">
        <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-8 shadow-xl text-center">
          <BrandLogo className="mx-auto h-12 w-auto object-contain" />
          <p className="mt-4 text-sm font-bold text-stone-900">
            Akses Khusus Owner
          </p>
          <p className="mt-1 text-xs text-stone-600">
            Akun kasir tidak memiliki akses ke halaman Back-Office.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="rounded-xl bg-[#0d4715] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0a3810]"
            >
              ← Kembali ke Layar Kasir
            </button>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
            >
              Ganti Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-[#F4F0E8] font-sans text-stone-900 flex flex-col">
      {/* Top Navbar (2-tier compact layout prevents tab clipping on 1280px–1440px laptop screens) */}
      <header className="flex-shrink-0 z-30 border-b border-[#0a3810] bg-[#0d4715] text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-6 py-2.5">
          <div className="flex items-center gap-3 shrink-0">
            <BrandLogo variant="white" className="h-9 w-auto object-contain" />
            <div className="border-l border-white/25 pl-3">
              <div className="text-xs font-black uppercase tracking-wider text-white leading-none">
                Back-Office
              </div>
            </div>
          </div>

          {/* User Info & Compact Cashier Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              title="Buka Layar Kasir"
              aria-label="Buka Layar Kasir"
              className="whitespace-nowrap rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition-all flex items-center gap-1.5"
            >
              <span>Layar Kasir</span>
            </button>

            <button
              type="button"
              onClick={() => selectAdminTab('PROFILE')}
              title="Buka Profil Owner"
              className="text-right border-l border-white/25 pl-3 hover:opacity-85 transition-opacity"
            >
              <div className="text-xs font-bold text-white">
                {user?.username || user?.name || 'owner'}
              </div>
              <div className="text-[10px] text-white/80 font-mono font-semibold">
                {user?.role || 'OWNER'}
              </div>
            </button>

            <button
              type="button"
              onClick={logout}
              title="Keluar"
              className="rounded-xl border border-white/25 bg-white/10 p-2 text-white hover:bg-white/20"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>

        {/* Dedicated Full-Width Tab Row */}
        <div className="border-t border-white/15 bg-[#0a3810]/70 px-6 py-1.5">
          <nav
            role="tablist"
            aria-label="Menu Back-Office Owner"
            onKeyDown={handleTabListKeyDown}
            className="tablist-scroll-row mx-auto flex max-w-7xl items-center gap-1.5 text-xs font-bold"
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
                  className={`relative flex-none whitespace-nowrap rounded-xl px-3.5 py-1.5 transition-colors ${
                    selected
                      ? 'bg-white/15 text-white shadow-xs ring-1 ring-white/25 after:content-[""] after:absolute after:inset-x-3 after:bottom-0 after:border-b-2 after:border-[#ed7a32]'
                      : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 p-6 overflow-y-auto max-w-7xl w-full mx-auto">
        {/* ========================================================= */}
        {/* TAB 1: RINGKASAN AUDIT LABA & HPP                         */}
        {/* ========================================================= */}
        {activeTab === 'REPORTS' && (
          <ReportsAnalyticsTab
            summary={summary}
            analytics={analytics}
            analyticsFilters={analyticsFilters}
            products={products}
            activeDatePreset={activeDatePreset}
            fromDate={fromDate}
            toDate={toDate}
            selectedPaymentMethod={selectedPaymentMethod}
            isReportsLoading={isReportsLoading}
            isAnalyticsLoading={isAnalyticsLoading}
            analyticsError={analyticsError}
            onSelectDatePreset={handleSelectDatePreset}
            onChangeFromDate={(val) => {
              setActiveDatePreset('CUSTOM');
              setFromDate(val);
            }}
            onChangeToDate={(val) => {
              setActiveDatePreset('CUSTOM');
              setToDate(val);
            }}
            onApplyFilter={() => {
              void loadReports();
              void loadAnalytics(
                analyticsFilters,
                { fromDate, toDate },
                selectedPaymentMethod
              );
            }}
            onChangeAnalyticsFilters={handleChangeAnalyticsFilters}
            onTogglePaymentMethodFilter={handleTogglePaymentMethodFilter}
            onClearPaymentMethod={() => setSelectedPaymentMethod('ALL')}
          />
        )}

        {/* ========================================================= */}
        {/* TAB 2: KATALOG & KETERSEDIAAN CEPAT (READY / HABIS)       */}
        {/* ========================================================= */}
        {activeTab === 'CATALOG' && (
          <CatalogProductsTab
            products={filteredProducts}
            searchQuery={catalogSearch}
            categoryFilter={catalogCategory}
            isLoading={isCatalogLoading}
            togglingProductIds={togglingProductIds}
            onSearchChange={setCatalogSearch}
            onCategoryChange={setCatalogCategory}
            onOpenBulkImport={() => setIsBulkImportOpen(true)}
            onOpenCreateModal={handleOpenCreateModal}
            onToggleAvailability={(p) => void handleToggleAvailability(p)}
            onOpenEditModal={handleOpenEditModal}
          />
        )}

        {/* ========================================================= */}
        {/* TAB 5: RESTOCK & STOK OPNAME + BELANJA MENDADAK           */}
        {/* ========================================================= */}
        {activeTab === 'INVENTORY' && (
          <InventoryOpnameTab
            trackedStockProducts={trackedStockProducts}
            recentInventoryLogs={summary?.recent_inventory_logs}
            adjustProductId={adjustProductId}
            adjustChangeType={adjustChangeType}
            adjustAmount={adjustAmount}
            adjustNotes={adjustNotes}
            adjustErrorMessage={adjustErrorMessage}
            adjustSuccessMessage={adjustSuccessMessage}
            isAdjusting={isAdjusting}
            onChangeProductId={setAdjustProductId}
            onChangeType={setAdjustChangeType}
            onChangeAmount={setAdjustAmount}
            onChangeNotes={setAdjustNotes}
            onSubmitAdjust={handleInventoryAdjustSubmit}
            onExpenseCreated={() => {
              void loadReports();
              void loadAnalytics(analyticsFilters);
            }}
          />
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

        {/* ========================================================= */}
        {/* TAB: PIUTANG (PENJUALAN TEMPO)                            */}
        {/* ========================================================= */}
        {activeTab === 'RECEIVABLES' && (
          <div
            id="owner-panel-receivables"
            role="tabpanel"
            aria-labelledby="owner-tab-receivables"
            data-testid="owner-receivables-section"
          >
            <ReceivablesView />
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB: PROFIL OWNER (READ & UPDATE DATA DIRI SENDIRI)       */}
        {/* ========================================================= */}
        {activeTab === 'PROFILE' && (
          <div
            id="owner-panel-profile"
            role="tabpanel"
            aria-labelledby="owner-tab-profile"
          >
            <OwnerProfileTab />
          </div>
        )}
      </main>

      {/* ========================================================= */}
      {/* MODAL: TAMBAH / EDIT PRODUK                               */}
      {/* ========================================================= */}
      <ProductFormModal
        isOpen={isProductModalOpen}
        editingProduct={editingProduct}
        formData={formData}
        uploadStatus={uploadStatus}
        formError={formError}
        isUploadingImage={isUploadingImage}
        isSavingProduct={isSavingProduct}
        onChangeFormData={setFormData}
        onImageFileChange={(e) => void handleImageFileChange(e)}
        onSubmit={(e) => void handleProductFormSubmit(e)}
        onClose={() => setIsProductModalOpen(false)}
      />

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
