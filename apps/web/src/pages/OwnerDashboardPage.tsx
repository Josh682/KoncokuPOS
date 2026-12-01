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
import {
  ArrowLeftIcon,
  ChartBarIcon,
  ClockIcon,
  CubeIcon,
  GridIcon,
  LogoutIcon,
  MenuIcon,
  ReceiptIcon,
  StorefrontIcon,
  TagIcon,
  UserCircleIcon,
  UsersIcon,
  XIcon,
} from '../components/common/Icons';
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

type NavGroup = 'Keuangan' | 'Operasional' | 'Tim & Akun';

const OWNER_TABS: ReadonlyArray<{
  id: AdminTab;
  testId: string;
  label: string;
  subtitle: string;
  group: NavGroup;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'REPORTS',
    testId: 'tab-reports-button',
    label: 'Ringkasan Laba & HPP',
    subtitle: 'Omzet, HPP, pengeluaran mendadak, dan grafik tren keuangan',
    group: 'Keuangan',
    Icon: ChartBarIcon,
  },
  {
    id: 'RECEIVABLES',
    testId: 'tab-receivables-button',
    label: 'Piutang',
    subtitle: 'Pemantauan nota penjualan tempo dan pencatatan cicilan',
    group: 'Keuangan',
    Icon: ReceiptIcon,
  },
  {
    id: 'CATALOG',
    testId: 'tab-catalog-button',
    label: 'Katalog & Ketersediaan Cepat',
    subtitle: 'Kelola daftar menu, harga jual, HPP, dan status Ready/Habis',
    group: 'Operasional',
    Icon: GridIcon,
  },
  {
    id: 'DISCOUNTS',
    testId: 'tab-discounts-button',
    label: 'Diskon & Promosi',
    subtitle: 'Aturan potongan per menu dan per keranjang belanja',
    group: 'Operasional',
    Icon: TagIcon,
  },
  {
    id: 'CUSTOMERS',
    testId: 'tab-customers-button',
    label: 'Database Customer',
    subtitle: 'Riwayat belanja pelanggan Konco dan mitra B2B Kompeni',
    group: 'Operasional',
    Icon: UsersIcon,
  },
  {
    id: 'INVENTORY',
    testId: 'tab-inventory-button',
    label: 'Restock & Stok Opname',
    subtitle: 'Mutasi stok barang terhitung dan catatan belanja operasional',
    group: 'Operasional',
    Icon: CubeIcon,
  },
  {
    id: 'CASHIERS',
    testId: 'tab-cashiers-button',
    label: 'Kasir & Absensi',
    subtitle: 'Manajemen akun kasir dan rekap jam masuk serta keluar shift',
    group: 'Tim & Akun',
    Icon: ClockIcon,
  },
  {
    id: 'PROFILE',
    testId: 'tab-profile-button',
    label: 'Profil Owner',
    subtitle: 'Pengaturan identitas dan keamanan akun pemilik toko',
    group: 'Tim & Akun',
    Icon: UserCircleIcon,
  },
];

const NAV_GROUPS: readonly NavGroup[] = ['Keuangan', 'Operasional', 'Tim & Akun'];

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
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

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
    setIsMobileNavOpen(false);
    const btn = tabButtonRefs.current[tabId];
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const currentIndex = OWNER_TABS.findIndex((t) => t.id === activeTab);
    if (currentIndex === -1) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % OWNER_TABS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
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
      setUploadStatus(`Foto berhasil diunggah (${(compressedBlob.size / 1024).toFixed(1)} KB)`);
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
        `Stok diperbarui. Stok akhir: ${res.stock_after} (Perubahan: ${res.qty_delta > 0 ? '+' : ''}${res.qty_delta})`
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
        <div className="min-h-[100dvh] w-full bg-[#F7F4EE]">
          <LoginModal initialIsAuthenticated={false} />
        </div>
      );
    }

    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center bg-[#F7F4EE] p-6 font-sans text-stone-900">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-[#FDFBF7] p-8 shadow-card text-center">
          <BrandLogo className="mx-auto h-11 w-auto object-contain" />
          <h1 className="mt-5 text-base font-semibold text-stone-900">
            Akses Khusus Owner
          </h1>
          <p className="mt-1.5 text-sm text-stone-600">
            Akun kasir tidak memiliki akses ke halaman Back-Office.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0d4715] px-4 text-sm font-medium text-white hover:bg-[#0a3810] active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
            >
              <ArrowLeftIcon className="h-4 w-4 shrink-0" />
              <span>Kembali ke Layar Kasir</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex h-10 items-center rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 hover:bg-stone-100 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
            >
              Ganti Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeTabMeta = OWNER_TABS.find((t) => t.id === activeTab) ?? OWNER_TABS[0]!;

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#F7F4EE] font-sans text-stone-900">
      <a href="#owner-main-content" className="skip-link">
        Lewati ke konten utama
      </a>

      {/* Mobile Sidebar Backdrop */}
      {isMobileNavOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsMobileNavOpen(false)}
          className="fixed inset-0 z-30 bg-stone-950/35 lg:hidden"
        />
      )}

      {/* Left Sidebar Navigation (240px fixed desktop, slide-over on < 1024px) */}
      <aside
        aria-label="Navigasi Back-Office"
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-stone-200 bg-[#FDFBF7] transition-transform duration-200 ease-unslop lg:static lg:translate-x-0 ${
          isMobileNavOpen ? 'translate-x-0 shadow-float' : '-translate-x-full'
        }`}
      >
        {/* Brand Header (56px) */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-stone-200 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="h-8 w-auto object-contain shrink-0" />
            <div className="border-l border-stone-200 pl-2.5">
              <div className="text-xs font-medium text-stone-600 leading-none">
                Back-Office
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsMobileNavOpen(false)}
            aria-label="Tutup menu navigasi"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 lg:hidden"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Grouped Vertical Tablist */}
        <nav
          role="tablist"
          aria-label="Menu Back-Office Owner"
          aria-orientation="vertical"
          onKeyDown={handleTabListKeyDown}
          className="flex-1 overflow-y-auto px-3 py-4"
        >
          {NAV_GROUPS.map((groupName, groupIdx) => {
            const groupTabs = OWNER_TABS.filter((tab) => tab.group === groupName);
            return (
              <div key={groupName} className={groupIdx === 0 ? '' : 'mt-6'}>
                <div className="mb-2 px-2.5 text-xs font-medium text-stone-500">
                  {groupName}
                </div>
                <div className="space-y-1">
                  {groupTabs.map((tab) => {
                    const selected = activeTab === tab.id;
                    const TabIcon = tab.Icon;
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
                        className={`relative flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-[background-color,color] duration-150 ease-unslop ${
                          selected
                            ? 'bg-[#EFE9DF] font-medium text-stone-900 before:content-[""] before:absolute before:left-0 before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-[#0d4715]'
                            : 'font-normal text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                        }`}
                      >
                        <TabIcon
                          className={`h-4 w-4 shrink-0 ${
                            selected ? 'text-[#0d4715]' : 'text-stone-500'
                          }`}
                        />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer: Account & Logout */}
        <div className="shrink-0 border-t border-stone-200 p-3">
          <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5">
            <button
              type="button"
              onClick={() => selectAdminTab('PROFILE')}
              title="Buka Profil Owner"
              className="min-w-0 flex-1 text-left hover:opacity-80 transition-opacity duration-150"
            >
              <div className="truncate text-[13px] font-medium text-stone-900">
                {user?.username || user?.name || 'owner'}
              </div>
              <div className="font-mono text-[11px] text-stone-500">
                {user?.role || 'OWNER'}
              </div>
            </button>

            <button
              type="button"
              onClick={logout}
              title="Keluar"
              aria-label="Keluar"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 hover:text-stone-900 active:scale-[0.98] transition-[background-color,color,transform] duration-150 ease-unslop"
            >
              <LogoutIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column: Calm Top Bar + Fluid Content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-stone-200 bg-[#FDFBF7] px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 lg:hidden"
            >
              <MenuIcon className="h-4 w-4" />
            </button>

            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-stone-900 leading-tight">
                {activeTabMeta.label}
              </h1>
              <p className="hidden truncate text-xs text-stone-500 sm:block">
                {activeTabMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              title="Buka Layar Kasir"
              aria-label="Buka Layar Kasir"
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-3.5 text-[13px] font-medium text-stone-800 shadow-xs hover:bg-stone-100 active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop"
            >
              <StorefrontIcon className="h-4 w-4 shrink-0 text-stone-600" />
              <span>Layar Kasir</span>
            </button>
          </div>
        </header>

        {/* Main Content Area */}
        <main
          id="owner-main-content"
          className="flex-1 min-h-0 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
        >
          <div className="mx-auto w-full max-w-[1440px]">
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
          </div>
        </main>
      </div>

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
