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
  type AnalyticsPeriod,
  type PaymentMethod,
  PRODUCT_CATEGORIES,
  formatRupiah,
} from '@koncoku/shared';
import { posRepository } from '../services/posRepository';
import { useAuthStore } from '../stores/authStore';
import { isAbortError } from '../utils/async';
import { compressImageToWebp, MAX_IMAGE_BYTES } from '../utils/imageCompressor';
import {
  dateStrToWibEndMs,
  dateStrToWibStartMs,
  formatStockUnit,
  todayWibDateStr,
} from '../utils/format';
import { BrandLogo } from '../components/common/BrandLogo';
import { LoginModal } from '../components/pos/LoginModal';
import { CatalogImportModal } from '../components/owner/CatalogImportModal';
import { DiscountsTab } from '../components/owner/DiscountsTab';
import { CustomersTab } from '../components/owner/CustomersTab';
import { CashiersAttendanceTab } from '../components/owner/CashiersAttendanceTab';
import { AnalyticsChartsPanel } from '../components/owner/AnalyticsChartsPanel';
import { RawExportPanel } from '../components/owner/RawExportPanel';
import { InventoryExpensesSection } from '../components/owner/InventoryExpensesSection';
import { ReceivablesView } from '../components/receivables/ReceivablesView';
import { OwnerProfileTab } from '../components/owner/OwnerProfileTab';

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

const DAY_MS = 24 * 60 * 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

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
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const totalMonths = shifted.getUTCFullYear() * 12 + shifted.getUTCMonth() - 11;
  const year = Math.floor(totalMonths / 12);
  const month1To12 = (totalMonths % 12) + 1;
  return {
    fromDate: `${year}-${String(month1To12).padStart(2, '0')}-01`,
    toDate,
  };
}

function formatPeriodDeltaBadge(
  current: number,
  previous: number | undefined,
  invertPolarity = false
): { text: string; className: string } | null {
  if (previous === undefined) return null;
  if (previous === 0 && current === 0) {
    return {
      text: '0% vs periode lalu',
      className: 'bg-stone-100 text-stone-600',
    };
  }
  if (previous === 0) {
    const positive = current > 0;
    const favorable = invertPolarity ? !positive : positive;
    return {
      text: positive ? '↑ Baru vs periode lalu' : '↓ Turun vs periode lalu',
      className: favorable
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-rose-100 text-rose-800',
    };
  }

  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(pct * 10) / 10;
  const arrow = rounded > 0 ? '↑ +' : rounded < 0 ? '↓ ' : '';
  const formattedPct = `${arrow}${rounded.toFixed(1).replace(/\.0$/, '').replace('.', ',')}%`;
  const favorable = invertPolarity ? rounded <= 0 : rounded >= 0;

  return {
    text: `${formattedPct} vs periode lalu`,
    className:
      rounded === 0
        ? 'bg-stone-100 text-stone-600'
        : favorable
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-rose-100 text-rose-800',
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

  // Navigation back to POS
  const navigateToPos = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  useEffect(() => {
    if (!initialIsOwner && isAuthenticated && currentUser && currentUser.role !== 'OWNER') {
      navigateToPos();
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
              onClick={navigateToPos}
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
              onClick={navigateToPos}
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
          <div
            id="owner-panel-reports"
            role="tabpanel"
            aria-labelledby="owner-tab-reports"
            className="space-y-6"
            data-testid="owner-reports-section"
          >
            {/* Unified Global Filter Bar (Controls KPIs, Payment Breakdown, & Analytics Charts) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                {/* Period Quick Presets */}
                <div
                  role="group"
                  aria-label="Preset periode laporan"
                  className="flex items-center rounded-xl border border-stone-200 bg-stone-100 p-0.5 text-xs font-bold"
                >
                  {(
                    [
                      { id: 'WEEKLY', label: '7 Hari' },
                      { id: 'MONTHLY', label: '28 Hari' },
                      { id: 'YEARLY', label: '12 Bulan' },
                    ] as const
                  ).map((preset) => {
                    const active = activeDatePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`global-preset-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => handleSelectDatePreset(preset.id)}
                        className={`rounded-lg px-2.5 py-1 transition-all ${
                          active
                            ? 'bg-[#0d4715] text-white shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-stone-600 uppercase tracking-wider">
                    Rentang:
                  </span>
                  <input
                    type="date"
                    aria-label="Tanggal mulai laporan"
                    value={fromDate}
                    onChange={(e) => {
                      setActiveDatePreset('CUSTOM');
                      setFromDate(e.target.value);
                    }}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                  <span className="text-xs text-stone-400">s/d</span>
                  <input
                    type="date"
                    aria-label="Tanggal akhir laporan"
                    value={toDate}
                    onChange={(e) => {
                      setActiveDatePreset('CUSTOM');
                      setToDate(e.target.value);
                    }}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void loadReports();
                      void loadAnalytics(
                        analyticsFilters,
                        { fromDate, toDate },
                        selectedPaymentMethod
                      );
                    }}
                    disabled={isReportsLoading}
                    className="rounded-xl bg-stone-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-stone-800 transition-all disabled:opacity-50"
                  >
                    {isReportsLoading ? 'Memuat...' : 'Terapkan Filter'}
                  </button>
                </div>
              </div>

              <div className="ml-auto flex shrink-0 items-center">
                <RawExportPanel fromDate={fromDate} toDate={toDate} />
              </div>
            </div>

            {/* Hero Financial Summary Row (Omzet -> Pengeluaran Total -> Hero Net Margin) */}
            {(() => {
              const totalOmzet = summary?.total_omzet || 0;
              const totalCost = summary?.total_cost || 0;
              const grossProfit = summary?.gross_profit || 0;
              const totalExpenses = summary?.total_expenses || 0;
              const totalCombinedOutflow = totalCost + totalExpenses;
              const netMarginValue = summary?.net_margin ?? grossProfit - totalExpenses;
              const grossMarginPct = totalOmzet > 0 ? Math.round((grossProfit / totalOmzet) * 100) : 0;
              const netMarginPct = totalOmzet > 0 ? Math.round((netMarginValue / totalOmzet) * 100) : 0;

              const prev = summary?.previous_period;
              const omzetDelta = formatPeriodDeltaBadge(totalOmzet, prev?.total_omzet);
              const outflowDelta = formatPeriodDeltaBadge(
                totalCombinedOutflow,
                prev ? prev.total_cost + prev.total_expenses : undefined,
                true
              );
              const netMarginDelta = formatPeriodDeltaBadge(netMarginValue, prev?.net_margin);

              const voidCount = summary?.total_void_transactions || 0;
              const voidAmount = summary?.total_void_amount || 0;

              return (
                <div className="space-y-4">
                  {/* Primary 3-Card Bento Row */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
                    {/* 1. Total Omzet Kotor */}
                    <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-stone-600 uppercase tracking-wider">
                          <span>Total Omzet Kotor</span>
                          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-stone-700 text-[10px] font-mono">
                            {summary?.total_transactions || 0} Trx
                          </span>
                        </div>
                        <div className="mt-3 text-2xl font-black text-stone-900 tabular-nums">
                          {formatRupiah(totalOmzet)}
                        </div>
                      </div>
                      {omzetDelta && (
                        <div className="mt-3 flex justify-end">
                          <span
                            data-testid="omzet-period-delta"
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${omzetDelta.className}`}
                          >
                            {omzetDelta.text}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 2. Total Pengeluaran (HPP + Belanja Mendadak) */}
                    <div className="rounded-3xl border border-rose-200/80 bg-white p-5 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-stone-700 uppercase tracking-wider">
                          <span>Total Pengeluaran</span>
                          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 text-[10px] font-mono">
                            HPP + Mendadak
                          </span>
                        </div>
                        <div className="mt-3 text-2xl font-black text-rose-700 tabular-nums">
                          {formatRupiah(totalCombinedOutflow)}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded-lg bg-stone-100 px-2 py-1 font-medium text-stone-700 tabular-nums">
                            Total HPP (Modal): <strong className="font-mono text-stone-900">{formatRupiah(totalCost)}</strong>
                          </span>
                          <span className="rounded-lg bg-amber-50 border border-amber-200/70 px-2 py-1 font-medium text-amber-900 tabular-nums">
                            Belanja Mendadak (Expenses): <strong className="font-mono">{formatRupiah(totalExpenses)}</strong>
                          </span>
                        </div>
                      </div>
                      {outflowDelta && (
                        <div className="mt-3 flex justify-end">
                          <span
                            data-testid="outflow-period-delta"
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${outflowDelta.className}`}
                          >
                            {outflowDelta.text}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 3. HERO CARD: Net Margin (Laba Bersih) */}
                    <div
                      data-testid="hero-net-margin-card"
                      className={`rounded-3xl border-2 p-5 shadow-md flex flex-col justify-between ${
                        netMarginValue >= 0
                          ? 'border-emerald-500 bg-gradient-to-br from-emerald-50 via-emerald-50/60 to-white'
                          : 'border-rose-400 bg-gradient-to-br from-rose-50 via-rose-50/60 to-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-black uppercase tracking-wider">
                          <span className={netMarginValue >= 0 ? 'text-emerald-900' : 'text-rose-900'}>
                            Net Margin (Laba Bersih)
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono font-bold ${
                              netMarginValue >= 0
                                ? 'bg-emerald-600 text-white'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {netMarginPct}% Margin
                          </span>
                        </div>
                        <div
                          className={`mt-3 text-3xl font-black tracking-tight tabular-nums ${
                            netMarginValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatRupiah(netMarginValue)}
                        </div>
                      </div>
                      {netMarginDelta && (
                        <div className="mt-3 flex justify-end">
                          <span
                            data-testid="net-margin-period-delta"
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${netMarginDelta.className}`}
                          >
                            {netMarginDelta.text}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Equation-Driven Profit Waterfall + Compact Void Status */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs text-xs">
                    <div
                      data-testid="profit-waterfall-equation"
                      className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-stone-700 tabular-nums"
                    >
                      <span className="rounded-lg bg-stone-100 px-2.5 py-1">
                        Omzet Kotor <strong className="text-stone-900">{formatRupiah(totalOmzet)}</strong>
                      </span>
                      <span className="font-black text-stone-400">−</span>
                      <span className="rounded-lg bg-stone-100 px-2.5 py-1">
                        HPP <strong className="text-stone-900">{formatRupiah(totalCost)}</strong>
                      </span>
                      <span className="font-black text-stone-400">=</span>
                      <span className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-emerald-900">
                        Laba Kotor (Margin) <strong>{formatRupiah(grossProfit)}</strong> ({grossMarginPct}%)
                      </span>
                      <span className="font-black text-stone-400">−</span>
                      <span className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 text-amber-900">
                        Belanja Mendadak <strong>{formatRupiah(totalExpenses)}</strong>
                      </span>
                      <span className="font-black text-stone-400">=</span>
                      <span
                        className={`rounded-lg px-2.5 py-1 font-bold ${
                          netMarginValue >= 0
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        Net Margin {formatRupiah(netMarginValue)}
                      </span>
                    </div>

                    {/* Compact Void Audit Pill / Alert */}
                    <div
                      data-testid="void-audit-badge"
                      className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-semibold tabular-nums ${
                        voidCount > 0
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : 'border-stone-200 bg-stone-50 text-stone-600'
                      }`}
                    >
                      <span>{voidCount > 0 ? '⚠️' : '✓'}</span>
                      <span>
                        Struk Dibatalkan (Void):{' '}
                        <strong className="font-mono">{voidCount} Struk</strong> • Nilai:{' '}
                        <strong className="font-mono">{formatRupiah(voidAmount)}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Interactive Payment Method Breakdown (Click to Cross-Filter Charts) */}
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
                  Rincian Per Metode Pembayaran
                </h2>
                {selectedPaymentMethod !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod('ALL')}
                    className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    Tampilkan Semua Metode ×
                  </button>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4">
                {(
                  [
                    {
                      method: 'CASH' as const,
                      label: '💵 TUNAI (CASH)',
                      data: summary?.payment_breakdown.CASH,
                    },
                    {
                      method: 'QRIS' as const,
                      label: '📱 QRIS',
                      data: summary?.payment_breakdown.QRIS,
                    },
                    {
                      method: 'TRANSFER' as const,
                      label: '🏦 TRANSFER BANK',
                      data: summary?.payment_breakdown.TRANSFER,
                    },
                    {
                      method: 'TEMPO' as const,
                      label: '🕒 TEMPO (PIUTANG)',
                      data: summary?.payment_breakdown.TEMPO,
                    },
                  ] as const
                ).map((pm) => {
                  const isActive = selectedPaymentMethod === pm.method;
                  const totalMethod = pm.data?.total || 0;
                  const sharePct =
                    summary?.total_omzet && summary.total_omzet > 0
                      ? Math.round((totalMethod / summary.total_omzet) * 100)
                      : 0;

                  return (
                    <button
                      key={pm.method}
                      type="button"
                      data-testid={`payment-filter-${pm.method}`}
                      aria-pressed={isActive}
                      onClick={() => handleTogglePaymentMethodFilter(pm.method)}
                      className={`rounded-2xl border p-4 text-left transition-all ${
                        isActive
                          ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/40 shadow-sm'
                          : 'border-stone-200 bg-stone-50 hover:border-stone-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-stone-700">{pm.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold font-mono ${
                            isActive
                              ? 'bg-amber-600 text-white'
                              : 'bg-stone-200 text-stone-700'
                          }`}
                        >
                          {pm.data?.count || 0} Trx • {sharePct}%
                        </span>
                      </div>
                      <div className="mt-2 text-xl font-black text-stone-900 tabular-nums">
                        {formatRupiah(totalMethod)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unified Visual Analytics (Synced to Global Date Range & Cross-Filters) */}
            <AnalyticsChartsPanel
              analytics={analytics}
              filters={analyticsFilters}
              products={products}
              isLoading={isAnalyticsLoading}
              error={analyticsError}
              onChangeFilters={handleChangeAnalyticsFilters}
              paymentMethod={selectedPaymentMethod}
              onClearPaymentMethod={() => setSelectedPaymentMethod('ALL')}
              dateRangeLabel={`${fromDate} s/d ${toDate}`}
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
                                    ? 'bg-coffee-100 text-coffee-800 border border-coffee-300'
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
                                  {p.stock_qty} {formatStockUnit(p.unit)}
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
                                disabled={Boolean(togglingProductIds[p.id])}
                                onClick={() => void handleToggleAvailability(p)}
                                className={`rounded-full px-3 py-1 text-[11px] font-bold shadow-sm transition-all active:scale-95 disabled:opacity-50 ${
                                  isReady
                                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    : 'bg-rose-600 text-white hover:bg-rose-700'
                                }`}
                              >
                                {togglingProductIds[p.id] ? '...' : isReady ? '✓ Ready' : '✕ Habis'}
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
                <h2 className="text-sm font-black text-stone-900 uppercase tracking-wider">
                  Form Mutasi &amp; Opname
                </h2>

                <form onSubmit={handleInventoryAdjustSubmit} className="mt-5 space-y-4 text-xs">
                  {/* Select Product */}
                  <div>
                    <label htmlFor="adjust-product-select" className="block font-bold text-stone-700 uppercase tracking-wider">
                      Pilih Produk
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
                          {p.name} — Stok: {p.stock_qty} {formatStockUnit(p.unit)}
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
                        RESTOCK
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustChangeType('OPNAME_ADJUST')}
                        className={`rounded-xl p-2.5 font-bold transition-all border ${
                          adjustChangeType === 'OPNAME_ADJUST'
                            ? 'bg-coffee-50 border-coffee-600 text-coffee-900'
                            : 'bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        OPNAME
                      </button>
                    </div>
                  </div>

                  {/* Amount */}
                  <div>
                    <label htmlFor="adjust-amount-input" className="block font-bold text-stone-700 uppercase tracking-wider">
                      {adjustChangeType === 'RESTOCK'
                        ? 'Jumlah Stok Ditambahkan'
                        : 'Hasil Hitung Fisik Terkini'}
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
                    Riwayat Buku Besar Stok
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
                                      ? 'bg-coffee-50 text-coffee-800 border border-coffee-200'
                                      : log.change_type === 'VOID_RETURN'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-stone-100 text-stone-700'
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
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <h2 className="text-base font-black text-stone-900">
                {editingProduct ? 'Edit Detail Produk' : 'Tambah Produk Baru'}
              </h2>
              <button
                type="button"
                disabled={isSavingProduct || isUploadingImage}
                onClick={() => setIsProductModalOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:text-stone-700 disabled:opacity-40"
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
                  disabled={isUploadingImage || isSavingProduct}
                  onChange={handleImageFileChange}
                  className="mt-2 block w-full text-xs text-stone-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-stone-900 file:text-white file:text-xs file:font-bold hover:file:bg-stone-800 disabled:opacity-50"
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
                  disabled={isSavingProduct || isUploadingImage}
                  onClick={() => setIsProductModalOpen(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 font-bold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct || isUploadingImage}
                  className="rounded-xl bg-amber-600 px-5 py-2 font-bold text-white shadow-sm hover:bg-amber-700 transition-all disabled:opacity-50"
                >
                  {isSavingProduct
                    ? 'Menyimpan...'
                    : isUploadingImage
                      ? 'Mengunggah Foto...'
                      : 'Simpan Produk'}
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
