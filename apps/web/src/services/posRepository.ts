/**
 * Frontend Repository Port & Implementation
 * References:
 * - docs/ARCHITECTURE.md (Section 3.1)
 * - docs/specs/01-schema-and-dexie.md
 * - docs/specs/02-catalog-and-checkout.md
 */

import {
  type ProductCategory,
  type LocalProduct,
  type LocalCustomer,
  type LocalDiscount,
  type CreateTransactionInput,
  type CreateExpenseInput,
  type ExpenseEntity,
  type PublicReceiptData,
  type PublicReceiptItemData,
  type CreateVoidRequestInput,
  type VoidRequestStatus,
  type CatalogSyncResponse,
  type LoginResponse,
  type VoidApproveInfoResponse,
  type TransactionListItem,
  type ProductEntity,
  type AdminCreateProductInput,
  type AdminUpdateProductInput,
  type AdminInventoryAdjustInput,
  type AdminReportSummary,
  type ShiftAvailabilityUpdateInput,
  type DiscountEntity,
  type AdminDiscountInput,
  type AdminUpdateDiscountInput,
  type PublicUser,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AttendanceLogEntity,
  type AdminBulkImportProductItem,
  type AdminCustomersByMembershipResponse,
  type AdminAnalyticsResponse,
  type AnalyticsFilterQuery,
  type RawExportRow,
  normalizeIndonesianPhone,
  generateUUIDv7,
  isCustomCartItem,
  isDiscountActiveAt,
  resolveBestProductDiscount,
  resolveBestCartDiscount,
} from '@koncoku/shared';
import { KoncokuLocalDB, localDb } from '../db/localDb';

export type ProductFilterCategory = ProductCategory | 'ALL';

export interface ExpensesListResponse {
  period: { from: number; to: number };
  total_amount: number;
  expenses: ExpenseEntity[];
}

export interface BulkImportProductsResult {
  imported_count: number;
  created_count: number;
  updated_count: number;
}

export interface DeleteDiscountResult {
  success: boolean;
  mode: 'SOFT_DEACTIVATED' | 'HARD_DELETED';
  id: string;
}

export interface DeleteUserResult {
  deleted: boolean;
  deactivated: boolean;
  id?: string;
  user?: PublicUser;
}

export interface RawExportResponse {
  period: { from: number; to: number };
  rows: RawExportRow[];
}

export interface SyncCatalogResult {
  updated: boolean;
  version: number;
}

export interface VoidRequestResult {
  voidRequestId: string;
  expiresAt: number;
}

export interface AuthUserInfo {
  id: string;
  username?: string;
  name: string;
  role: 'OWNER' | 'CASHIER';
}

export interface IPosRepository {
  // Katalog & Sinkronisasi Lokal (<10ms read dari Dexie.js)
  syncCatalogIfNeeded(): Promise<SyncCatalogResult>;
  syncCatalog(): Promise<SyncCatalogResult>;
  searchProductsLocal(query: string, category: ProductFilterCategory): Promise<LocalProduct[]>;
  getActiveDiscountsLocal(nowMs?: number): Promise<LocalDiscount[]>;

  // CRM Lokal & Auto-complete Pelanggan
  searchCustomersByPhonePrefix(partialPhone: string): Promise<LocalCustomer[]>;

  // Transaksi, Pengeluaran Mendadak, & Checkout
  submitTransaction(payload: CreateTransactionInput): Promise<PublicReceiptData>;
  submitCheckout(payload: CreateTransactionInput): Promise<PublicReceiptData>;
  createExpense(input: CreateExpenseInput): Promise<ExpenseEntity>;
  getExpenses(from?: number, to?: number): Promise<ExpensesListResponse>;
  getTransactions(limit?: number): Promise<TransactionListItem[]>;
  completeOrder(transactionId: string): Promise<{
    success: boolean;
    id: string;
    invoice_number: string;
    order_status: 'COMPLETED';
    order_completed_at: number;
    duration_minutes: number;
  }>;
  getPublicReceipt(invoice: string): Promise<PublicReceiptData>;

  // Antrean Offline (Offline Resilience)
  flushOfflineQueue(): Promise<{ syncedCount: number; failedCount: number; errors: string[] }>;
  getOfflineQueueCount(): Promise<number>;

  // Alur Pembatalan (Void)
  requestVoid(payload: CreateVoidRequestInput): Promise<VoidRequestResult>;
  verifyVoidOtp(voidRequestId: string, otpCode: string): Promise<{ status: 'VOIDED' }>;
  pollVoidStatus(voidRequestId: string): Promise<{ status: VoidRequestStatus; invoiceNumber?: string }>;
  getVoidApproveInfo(token: string): Promise<VoidApproveInfoResponse>;
  approveVoidOneClick(token: string): Promise<{ status: 'VOIDED'; message: string }>;

  // Owner Back-Office APIs
  getAdminProducts(): Promise<ProductEntity[]>;
  createProduct(input: AdminCreateProductInput): Promise<ProductEntity>;
  updateProduct(id: string, input: AdminUpdateProductInput): Promise<ProductEntity>;
  adjustInventory(input: AdminInventoryAdjustInput): Promise<{
    success: boolean;
    product_id: string;
    change_type: string;
    qty_delta: number;
    stock_after: number;
    notes?: string | null;
  }>;
  uploadImage(file: Blob | File): Promise<{ url: string; key: string }>;
  getAdminReportSummary(from?: number, to?: number): Promise<AdminReportSummary>;
  bulkImportProducts(items: AdminBulkImportProductItem[]): Promise<BulkImportProductsResult>;
  getAdminDiscounts(): Promise<DiscountEntity[]>;
  createDiscount(input: AdminDiscountInput): Promise<DiscountEntity>;
  updateDiscount(id: string, input: AdminUpdateDiscountInput): Promise<DiscountEntity>;
  deleteDiscount(id: string): Promise<DeleteDiscountResult>;
  getAdminUsers(): Promise<PublicUser[]>;
  createCashierUser(input: AdminCreateUserInput): Promise<PublicUser>;
  updateCashierUser(id: string, input: AdminUpdateUserInput): Promise<PublicUser>;
  deleteCashierUser(id: string): Promise<DeleteUserResult>;
  getAttendanceLogs(params?: {
    from?: number;
    to?: number;
    user_id?: string;
  }): Promise<AttendanceLogEntity[]>;
  getAdminCustomers(): Promise<AdminCustomersByMembershipResponse>;
  getAdminAnalytics(filters?: Partial<AnalyticsFilterQuery>): Promise<AdminAnalyticsResponse>;
  getRawReportExport(from?: number, to?: number): Promise<RawExportResponse>;

  // Autentikasi Kasir/Owner & Sesi
  login(username: string, password: string): Promise<{ token: string; user: AuthUserInfo }>;
  getAuthToken(): string | null;
  setAuthToken(token: string | null): void;
  getCurrentUser(): AuthUserInfo | null;
  setCurrentUser(user: AuthUserInfo | null): void;
  logout(): void;
}

const STORAGE_KEY_TOKEN = 'koncoku_auth_token';
const STORAGE_KEY_USER = 'koncoku_auth_user';

/**
 * PosRepository Implementation
 * Mengabstraksikan penyimpanan Dexie.js dan komunikasi REST ke Cloudflare Workers
 */
export class PosRepository implements IPosRepository {
  public readonly db: KoncokuLocalDB;
  public readonly apiBaseUrl: string;
  private authToken: string | null = null;
  private currentUser: AuthUserInfo | null = null;

  constructor(db: KoncokuLocalDB = localDb, apiBaseUrl = '/api') {
    this.db = db;
    this.apiBaseUrl = apiBaseUrl;
    this.loadPersistedAuth();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        this.flushOfflineQueue().catch(() => {});
      });
    }
  }

  private isNetworkError(err: unknown): boolean {
    if (typeof window !== 'undefined' && typeof window.navigator !== 'undefined' && window.navigator.onLine === false) {
      return true;
    }
    if (err instanceof TypeError) {
      return true;
    }
    if (err && typeof err === 'object') {
      const errObj = err as { name?: string; message?: string };
      if (errObj.name === 'TypeError') return true;
      const msg = String(errObj.message || '').toLowerCase();
      if (
        msg.includes('failed to fetch') ||
        msg.includes('network') ||
        msg.includes('offline') ||
        msg.includes('fetch failed')
      ) {
        return true;
      }
    }
    return false;
  }

  private loadPersistedAuth(): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const savedToken = window.localStorage.getItem(STORAGE_KEY_TOKEN);
        const savedUser = window.localStorage.getItem(STORAGE_KEY_USER);
        if (savedToken) {
          this.authToken = savedToken;
        }
        if (savedUser) {
          this.currentUser = JSON.parse(savedUser) as AuthUserInfo;
        }
      } catch {
        // Safe fallback in restricted environments
      }
    }
  }

  public getAuthToken(): string | null {
    return this.authToken;
  }

  public setAuthToken(token: string | null): void {
    this.authToken = token;
    if (typeof window !== 'undefined' && window.localStorage) {
      if (token) {
        window.localStorage.setItem(STORAGE_KEY_TOKEN, token);
      } else {
        window.localStorage.removeItem(STORAGE_KEY_TOKEN);
      }
    }
  }

  public getCurrentUser(): AuthUserInfo | null {
    return this.currentUser;
  }

  public setCurrentUser(user: AuthUserInfo | null): void {
    this.currentUser = user;
    if (typeof window !== 'undefined' && window.localStorage) {
      if (user) {
        window.localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
      } else {
        window.localStorage.removeItem(STORAGE_KEY_USER);
      }
    }
  }

  public logout(): void {
    this.setAuthToken(null);
    this.setCurrentUser(null);
  }

  private getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  /**
   * Username & password login for Cashier & Owner
   */
  async login(username: string, password: string): Promise<{ token: string; user: AuthUserInfo }> {
    const response = await fetch(`${this.apiBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      let message = 'Login gagal';
      try {
        const errJson = await response.json();
        message = errJson?.error?.message || message;
      } catch {
        // use default message
      }
      throw new Error(message);
    }

    const data = (await response.json()) as LoginResponse;
    const authData = {
      token: data.token,
      user: {
        id: data.user.id,
        username: data.user.username,
        name: data.user.name,
        role: data.user.role as 'OWNER' | 'CASHIER',
      },
    };

    this.setAuthToken(authData.token);
    this.setCurrentUser(authData.user);
    return authData;
  }

  /**
   * Zero-Read Catalog Sync
   * Mengirim catalog_version lokal ke GET /api/catalog/sync?version=X.
   * Jika 304 Not Modified, jangan ubah Dexie.js.
   * Jika 200 OK, perbarui tabel products, customers, dan sync_meta di Dexie.js secara atomik.
   */
  async syncCatalogIfNeeded(): Promise<SyncCatalogResult> {
    const currentMeta = await this.db.sync_meta.get('catalog_version');
    const localVersion = currentMeta ? parseInt(currentMeta.value, 10) : 0;

    try {
      const response = await fetch(
        `${this.apiBaseUrl}/catalog/sync?version=${encodeURIComponent(localVersion)}`,
        {
          headers: this.getAuthHeaders(),
        }
      );

      // 1. Zero-Read 304 Not Modified
      if (response.status === 304) {
        return { updated: false, version: localVersion };
      }

      if (!response.ok) {
        throw new Error(`Catalog sync failed with HTTP status ${response.status}`);
      }

      // 2. 200 OK — Atomic bulk update to Dexie.js
      const data = (await response.json()) as CatalogSyncResponse;

      await this.db.transaction(
        'rw',
        [this.db.products, this.db.discounts, this.db.customers, this.db.sync_meta],
        async () => {
          if (data.products && Array.isArray(data.products)) {
            await this.db.products.clear();
            if (data.products.length > 0) {
              const sanitizedProducts: LocalProduct[] = data.products.map((p) => ({
                ...p,
                image_url: p.image_url ?? null,
              }));
              await this.db.products.bulkPut(sanitizedProducts);
            }
          }

          if (data.discounts && Array.isArray(data.discounts)) {
            await this.db.discounts.clear();
            if (data.discounts.length > 0) {
              await this.db.discounts.bulkPut(data.discounts);
            }
          }

          if (data.customers && Array.isArray(data.customers) && data.customers.length > 0) {
            await this.db.customers.bulkPut(data.customers);
          }

          await this.db.sync_meta.put({
            key: 'catalog_version',
            value: String(data.version),
            updated_at: Date.now(),
          });
        }
      );

      return { updated: true, version: data.version };
    } catch (err) {
      // Offline fallback: don't crash UI, keep working with local Dexie
      console.warn('Sync catalog notice (offline or unreachable):', err);
      return { updated: false, version: localVersion };
    }
  }

  async syncCatalog(): Promise<SyncCatalogResult> {
    return this.syncCatalogIfNeeded();
  }

  /**
   * Zero-Latency Local Product Search (<10ms)
   * 0 HTTP calls — strictly from Dexie.js in IndexedDB
   */
  async searchProductsLocal(query: string, category: ProductFilterCategory): Promise<LocalProduct[]> {
    const trimmed = query.trim().toLowerCase();

    return this.db.products
      .filter((product) => {
        const matchesCategory = category === 'ALL' || product.category === category;
        const matchesQuery =
          !trimmed ||
          product.name.toLowerCase().includes(trimmed) ||
          product.sku.toLowerCase().includes(trimmed);
        return Boolean(matchesCategory && matchesQuery);
      })
      .toArray();
  }

  /**
   * Zero-Latency Local Active Discounts Read (<10ms)
   * 0 HTTP calls — strictly from Dexie.js discounts cache
   */
  async getActiveDiscountsLocal(nowMs: number = Date.now()): Promise<LocalDiscount[]> {
    const allDiscounts = await this.db.discounts.toArray();
    return allDiscounts.filter((d) => isDiscountActiveAt(d, nowMs));
  }

  /**
   * Local CRM Auto-Complete (<10ms)
   * 0 HTTP calls — strictly from Dexie.js customers cache
   */
  async searchCustomersByPhonePrefix(partialPhone: string): Promise<LocalCustomer[]> {
    const trimmed = partialPhone.trim();
    if (!trimmed) return [];

    const cleanDigits = trimmed.replace(/\D/g, '');
    const normalizedDigits = normalizeIndonesianPhone(trimmed);

    return this.db.customers
      .filter((customer) => {
        const matchesPhone =
          (cleanDigits.length > 0 && customer.phone.includes(cleanDigits)) ||
          (normalizedDigits.length > 0 && customer.phone.includes(normalizedDigits));
        const matchesName = customer.name.toLowerCase().includes(trimmed.toLowerCase());
        return Boolean(matchesPhone || matchesName);
      })
      .limit(10)
      .toArray();
  }

  /**
   * Optimistically update Dexie.js local database
   */
  async applyOptimisticLocalUpdates(payload: CreateTransactionInput): Promise<void> {
    try {
      await this.db.transaction('rw', [this.db.products, this.db.customers], async () => {
        // Optimistic stock reduction for TRACKED_STOCK (skip 1-cart custom items)
        for (const item of payload.items) {
          if (isCustomCartItem(item)) {
            continue;
          }
          const product = await this.db.products.get(item.product_id);
          if (product && product.inventory_type === 'TRACKED_STOCK') {
            const nextStock = Math.max(0, product.stock_qty - item.qty);
            await this.db.products.update(product.id, {
              stock_qty: nextStock,
            });
          }
        }

        // Customer cache upsert (only when WhatsApp phone is provided)
        if (payload.customer?.phone) {
          const normPhone = normalizeIndonesianPhone(payload.customer.phone);
          const existing = await this.db.customers.where('phone').equals(normPhone).first();
          if (existing) {
            await this.db.customers.update(existing.id, {
              name: payload.customer.name,
              membership_type: payload.customer.membership_type ?? existing.membership_type ?? 'KONCO',
              visit_count: existing.visit_count + 1,
              last_visit_at: Date.now(),
            });
          } else {
            await this.db.customers.put({
              id: generateUUIDv7(),
              phone: normPhone,
              name: payload.customer.name,
              membership_type: payload.customer.membership_type ?? 'KONCO',
              visit_count: 1,
              last_visit_at: Date.now(),
            });
          }
        }
      });
    } catch (localErr) {
      console.warn('Optimistic local update warning:', localErr);
    }
  }

  /**
   * Create offline fallback receipt for cashier screen
   */
  private async createOfflineReceipt(payload: CreateTransactionInput): Promise<PublicReceiptData> {
    const nowMs = Date.now();
    const activeDiscounts = await this.getActiveDiscountsLocal(nowMs);
    let grossSubtotal = 0;
    let itemDiscountsTotal = 0;
    let subtotalAfterItemDiscount = 0;
    const itemsSnapshot: PublicReceiptItemData[] = [];

    for (const item of payload.items) {
      if (isCustomCartItem(item)) {
        const customPrice = Math.round(item.custom_price);
        const subtotal = Math.round(item.qty * customPrice);
        grossSubtotal += subtotal;
        subtotalAfterItemDiscount += subtotal;
        itemsSnapshot.push({
          product_id: null,
          sku_snapshot: 'CUSTOM',
          is_custom_item: 1,
          product_name_snapshot: item.custom_name,
          category_snapshot: 'CUSTOM',
          qty: item.qty,
          base_price_snapshot: customPrice,
          discount_amount_snapshot: 0,
          sell_price_snapshot: customPrice,
          subtotal,
        });
        continue;
      }

      const product = await this.db.products.get(item.product_id);
      const basePrice = Math.round(product?.sell_price || 0);
      const productResolution = resolveBestProductDiscount(item.product_id, basePrice, activeDiscounts, nowMs);
      const sellPrice = productResolution.effectiveSellPrice;
      const lineGross = Math.round(item.qty * basePrice);
      const lineDiscount = Math.round(item.qty * productResolution.unitDiscount);
      const subtotal = Math.round(item.qty * sellPrice);
      grossSubtotal += lineGross;
      itemDiscountsTotal += lineDiscount;
      subtotalAfterItemDiscount += subtotal;

      itemsSnapshot.push({
        product_id: item.product_id,
        product_name_snapshot: product?.name || 'Item Offline',
        category_snapshot: product?.category || 'COFFEE',
        qty: item.qty,
        base_price_snapshot: basePrice,
        discount_amount_snapshot: lineDiscount,
        sell_price_snapshot: sellPrice,
        subtotal,
      });
    }

    const cartResolution = resolveBestCartDiscount(
      subtotalAfterItemDiscount,
      activeDiscounts,
      nowMs,
      payload.discount_id ?? null,
    );
    const discountAmount = itemDiscountsTotal + cartResolution.cartDiscount;
    const calculatedTotal = cartResolution.totalAmount;
    const cashReceived = payload.cash_received !== undefined ? payload.cash_received : calculatedTotal;
    const changeAmount = payload.payment_method === 'CASH' ? Math.max(0, cashReceived - calculatedTotal) : 0;

    return {
      invoice_number: `OFFLINE-${payload.idempotency_key.slice(-8).toUpperCase()}`,
      created_at: nowMs,
      status: 'COMPLETED',
      order_type: payload.order_type ?? 'DINE_IN',
      payment_method: payload.payment_method,
      payment_reference: payload.payment_reference || null,
      subtotal_before_discount: grossSubtotal,
      discount_amount: discountAmount,
      discount_id: cartResolution.discount?.id ?? null,
      total_amount: calculatedTotal,
      cash_received: cashReceived,
      change_amount: changeAmount,
      customer_name_snapshot: payload.customer?.name || null,
      customer_phone_snapshot: payload.customer?.phone || null,
      customer_membership_snapshot: payload.customer?.membership_type ?? 'KONCO',
      cashier_name: this.currentUser?.name || 'Kasir (Offline)',
      items: itemsSnapshot,
    };
  }

  /**
   * Submit Checkout Transaction to Backend API
   * Zero-Trust Pricing is recalculated on server.
   * On network failure:
   * - Saves transaction to Dexie offline_tx_queue with 'PENDING_SYNC'
   * - Optimistically updates Dexie product stock and customer
   * - Returns offline receipt
   */
  async submitTransaction(payload: CreateTransactionInput): Promise<PublicReceiptData> {
    try {
      const response = await fetch(`${this.apiBaseUrl}/transactions`, {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let errorMessage = 'Gagal memproses transaksi';
        try {
          const errJson = await response.json();
          errorMessage = errJson?.error?.message || errorMessage;
        } catch {
          // use default message
        }
        throw new Error(errorMessage);
      }

      const receipt = (await response.json()) as PublicReceiptData;

      // 1. Optimistic local updates in Dexie.js
      await this.applyOptimisticLocalUpdates(payload);

      // 2. Trigger non-blocking background catalog sync to reconcile version
      this.syncCatalogIfNeeded().catch(() => {});

      return receipt;
    } catch (err: unknown) {
      if (this.isNetworkError(err)) {
        // Enqueue to offline_tx_queue in Dexie with status 'PENDING_SYNC'
        await this.db.offline_tx_queue.put({
          idempotency_key: payload.idempotency_key,
          payload,
          created_at: Date.now(),
          status: 'PENDING_SYNC',
        });

        // Apply optimistic local stock reduction and customer upsert
        await this.applyOptimisticLocalUpdates(payload);

        // Generate and return offline receipt
        return await this.createOfflineReceipt(payload);
      }

      // If server error (e.g. 4xx validation or stock conflict), throw directly
      throw err;
    }
  }

  async submitCheckout(payload: CreateTransactionInput): Promise<PublicReceiptData> {
    return this.submitTransaction(payload);
  }

  /**
   * Flush pending offline transactions to server with original idempotency_key
   */
  async flushOfflineQueue(): Promise<{ syncedCount: number; failedCount: number; errors: string[] }> {
    const queueItems = await this.db.offline_tx_queue
      .filter((item) => item.status === 'PENDING_SYNC' || item.status === 'PENDING')
      .toArray();

    let syncedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const item of queueItems) {
      try {
        await this.db.offline_tx_queue.update(item.idempotency_key, {
          status: 'SYNCING',
        });

        const response = await fetch(`${this.apiBaseUrl}/transactions`, {
          method: 'POST',
          headers: this.getAuthHeaders(),
          body: JSON.stringify(item.payload),
        });

        if (response.ok) {
          // Transaction synced (or already processed by idempotency check)
          await this.db.offline_tx_queue.delete(item.idempotency_key);
          syncedCount++;
        } else {
          let errMsg = `Server returned status ${response.status}`;
          try {
            const errData = await response.json();
            errMsg = errData?.error?.message || errMsg;
          } catch {
            // ignore
          }

          if (response.status >= 400 && response.status < 500) {
            await this.db.offline_tx_queue.update(item.idempotency_key, {
              status: 'FAILED_CONFLICT',
              error_message: errMsg,
            });
            failedCount++;
            errors.push(errMsg);
          } else {
            await this.db.offline_tx_queue.update(item.idempotency_key, {
              status: 'PENDING_SYNC',
            });
          }
        }
      } catch {
        await this.db.offline_tx_queue.update(item.idempotency_key, {
          status: 'PENDING_SYNC',
        });
        break; // Stop loop if connection is still unavailable
      }
    }

    if (syncedCount > 0) {
      this.syncCatalogIfNeeded().catch(() => {});
    }

    return { syncedCount, failedCount, errors };
  }

  async getOfflineQueueCount(): Promise<number> {
    return this.db.offline_tx_queue
      .filter((item) => item.status === 'PENDING_SYNC' || item.status === 'PENDING')
      .count();
  }

  /**
   * Void flow methods (Stubs for Stage 4)
   */
  async requestVoid(payload: CreateVoidRequestInput): Promise<VoidRequestResult> {
    const response = await fetch(`${this.apiBaseUrl}/void/request`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      let errorMessage = 'Gagal mengajukan permohonan void';
      try {
        const errJson = await response.json();
        errorMessage = errJson?.error?.message || errorMessage;
      } catch {
        // fallback
      }
      throw new Error(errorMessage);
    }

    return (await response.json()) as VoidRequestResult;
  }

  async verifyVoidOtp(voidRequestId: string, otpCode: string): Promise<{ status: 'VOIDED' }> {
    const response = await fetch(`${this.apiBaseUrl}/void/verify-otp`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ void_request_id: voidRequestId, otp_code: otpCode }),
    });

    if (!response.ok) {
      let errorMessage = 'Kode OTP tidak valid atau kedaluwarsa';
      try {
        const errJson = await response.json();
        errorMessage = errJson?.error?.message || errorMessage;
      } catch {
        // fallback
      }
      throw new Error(errorMessage);
    }

    return (await response.json()) as { status: 'VOIDED' };
  }

  async pollVoidStatus(voidRequestId: string): Promise<{ status: VoidRequestStatus; invoiceNumber?: string }> {
    const response = await fetch(`${this.apiBaseUrl}/void/status/${encodeURIComponent(voidRequestId)}`, {
      headers: this.getAuthHeaders(),
    });

    if (!response.ok) {
      throw new Error('Gagal memeriksa status void');
    }

    return (await response.json()) as { status: VoidRequestStatus; invoiceNumber?: string };
  }

  /**
   * Mengambil riwayat transaksi kasir
   */
  async getTransactions(limit = 50): Promise<TransactionListItem[]> {
    let serverTransactions: TransactionListItem[] = [];
    try {
      const response = await fetch(`${this.apiBaseUrl}/transactions?limit=${limit}`, {
        headers: this.getAuthHeaders(),
      });

      if (response.ok) {
        const data = (await response.json()) as { transactions: TransactionListItem[] };
        serverTransactions = data.transactions || [];
      }
    } catch {
      // offline or unreachable
    }

    // Merge pending offline queue transactions if any exist in Dexie
    try {
      const offlineQueue = await this.db.offline_tx_queue
        .filter((item) => item.status === 'PENDING_SYNC' || item.status === 'PENDING')
        .toArray();

      if (offlineQueue.length > 0) {
        const offlineList: TransactionListItem[] = offlineQueue.map((item) => {
          const payload = item.payload as CreateTransactionInput;
          let calculatedTotal = 0;
          for (const it of payload.items || []) {
            calculatedTotal += it.qty * 10000;
          }
          return {
            id: item.idempotency_key,
            invoice_number: `OFFLINE-${item.idempotency_key.slice(-8).toUpperCase()}`,
            created_at: item.created_at,
            status: 'COMPLETED',
            order_type: payload.order_type ?? 'DINE_IN',
            payment_method: payload.payment_method,
            total_amount: calculatedTotal,
            cash_received: payload.cash_received || calculatedTotal,
            change_amount: 0,
            voided_at: null,
            void_reason: null,
            void_approved_by: null,
            order_status: 'PROCESSING',
            order_completed_at: null,
            cashier_name: this.currentUser?.name || 'Kasir (Offline)',
            customer_name_snapshot: payload.customer?.name || null,
            customer_phone_snapshot: payload.customer?.phone || null,
            customer_membership_snapshot: payload.customer?.membership_type ?? 'KONCO',
            items_count: payload.items?.length || 0,
            items_summary: `${payload.items?.length || 0} item (Menunggu Sinkronisasi)`,
          };
        });

        const serverInvoices = new Set(serverTransactions.map((t) => t.invoice_number));
        const filteredOffline = offlineList.filter((t) => !serverInvoices.has(t.invoice_number));
        return [...filteredOffline, ...serverTransactions];
      }
    } catch {
      // ignore
    }

    return serverTransactions;
  }

  /**
   * Menyelesaikan pesanan yang sedang diproses (Kitchen / Bar Order Fulfillment)
   */
  async completeOrder(transactionId: string): Promise<{
    success: boolean;
    id: string;
    invoice_number: string;
    order_status: 'COMPLETED';
    order_completed_at: number;
    duration_minutes: number;
  }> {
    const response = await fetch(`${this.apiBaseUrl}/transactions/${transactionId}/complete-order`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
    });

    if (!response.ok) {
      let message = 'Gagal menyelesaikan pesanan';
      try {
        const errJson = await response.json();
        message = errJson?.error?.message || message;
      } catch {
        // fallback
      }
      throw new Error(message);
    }

    return response.json();
  }

  /**
   * Mengambil data struk publik (tanpa login dan tanpa HPP)
   */
  async getPublicReceipt(invoice: string): Promise<PublicReceiptData> {
    const response = await fetch(`${this.apiBaseUrl}/receipts/${encodeURIComponent(invoice)}`);

    if (!response.ok) {
      let message = 'Struk tidak ditemukan';
      try {
        const errJson = await response.json();
        message = errJson?.error?.message || message;
      } catch {
        // fallback
      }
      throw new Error(message);
    }

    return (await response.json()) as PublicReceiptData;
  }

  /**
   * Mengambil ringkasan void approval untuk Owner (Anti-Prefetch preview)
   */
  async getVoidApproveInfo(token: string): Promise<VoidApproveInfoResponse> {
    const response = await fetch(`${this.apiBaseUrl}/void/approve-info?token=${encodeURIComponent(token)}`);

    if (!response.ok) {
      let message = 'Tautan persetujuan void tidak valid atau kedaluwarsa';
      try {
        const errJson = await response.json();
        message = errJson?.error?.message || message;
      } catch {
        // fallback
      }
      throw new Error(message);
    }

    return (await response.json()) as VoidApproveInfoResponse;
  }

  /**
   * Mengeksekusi persetujuan void oleh Owner via tombol One-Click
   */
  async approveVoidOneClick(token: string): Promise<{ status: 'VOIDED'; message: string }> {
    const response = await fetch(`${this.apiBaseUrl}/void/approve-one-click`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    if (!response.ok) {
      let message = 'Gagal menyetujui pembatalan transaksi';
      try {
        const errJson = await response.json();
        message = errJson?.error?.message || message;
      } catch {
        // fallback
      }
      throw new Error(message);
    }

    return (await response.json()) as { status: 'VOIDED'; message: string };
  }

  async updateShiftProductAvailability(
    id: string,
    input: ShiftAvailabilityUpdateInput
  ): Promise<LocalProduct> {
    const res = await fetch(
      `${this.apiBaseUrl}/catalog/products/${encodeURIComponent(id)}/availability`,
      {
        method: 'PATCH',
        headers: this.getAuthHeaders(),
        body: JSON.stringify(input),
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        err?.error?.message || `Gagal memperbarui ketersediaan menu (HTTP ${res.status})`
      );
    }

    const data = (await res.json()) as { product: LocalProduct };
    await this.db.products.put(data.product);
    this.syncCatalogIfNeeded().catch(() => {});
    return data.product;
  }

  // --- Owner Back-Office APIs ---

  async getAdminProducts(): Promise<ProductEntity[]> {
    const res = await fetch(`${this.apiBaseUrl}/admin/products`, {
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Gagal memuat katalog produk admin (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { products: ProductEntity[] };
    return data.products || [];
  }

  async createProduct(input: AdminCreateProductInput): Promise<ProductEntity> {
    const res = await fetch(`${this.apiBaseUrl}/admin/products`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal menambah produk (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { product: ProductEntity };
    this.syncCatalogIfNeeded().catch(() => {});
    return data.product;
  }

  async updateProduct(id: string, input: AdminUpdateProductInput): Promise<ProductEntity> {
    const res = await fetch(`${this.apiBaseUrl}/admin/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal memperbarui produk (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { product: ProductEntity };
    this.syncCatalogIfNeeded().catch(() => {});
    return data.product;
  }

  async adjustInventory(input: AdminInventoryAdjustInput): Promise<{
    success: boolean;
    product_id: string;
    change_type: string;
    qty_delta: number;
    stock_after: number;
    notes?: string | null;
  }> {
    const res = await fetch(`${this.apiBaseUrl}/admin/inventory/adjust`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal menyesuaikan stok (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      success: boolean;
      product_id: string;
      change_type: string;
      qty_delta: number;
      stock_after: number;
      notes?: string | null;
    };
    this.syncCatalogIfNeeded().catch(() => {});
    return data;
  }

  async uploadImage(file: Blob | File): Promise<{ url: string; key: string }> {
    const formData = new FormData();
    formData.append('image', file, 'product.webp');
    const headers = this.getAuthHeaders();
    delete headers['Content-Type']; // Let browser set boundary

    const res = await fetch(`${this.apiBaseUrl}/admin/upload-image`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal mengunggah gambar (HTTP ${res.status})`);
    }
    return (await res.json()) as { url: string; key: string };
  }

  async getAdminReportSummary(from?: number, to?: number): Promise<AdminReportSummary> {
    const params = new URLSearchParams();
    if (from !== undefined) params.set('from', String(from));
    if (to !== undefined) params.set('to', String(to));

    const res = await fetch(`${this.apiBaseUrl}/admin/reports/summary?${params.toString()}`, {
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal memuat ringkasan audit laba (HTTP ${res.status})`);
    }
    return (await res.json()) as AdminReportSummary;
  }

  async createExpense(input: CreateExpenseInput): Promise<ExpenseEntity> {
    const res = await fetch(`${this.apiBaseUrl}/expenses`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal mencatat belanja mendadak (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { expense: ExpenseEntity };
    return data.expense;
  }

  async getExpenses(from?: number, to?: number): Promise<ExpensesListResponse> {
    const params = new URLSearchParams();
    if (from !== undefined) params.set('from', String(from));
    if (to !== undefined) params.set('to', String(to));
    const qs = params.toString();

    const res = await fetch(`${this.apiBaseUrl}/expenses${qs ? `?${qs}` : ''}`, {
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Gagal memuat pengeluaran mendadak (HTTP ${res.status})`);
    }
    return (await res.json()) as ExpensesListResponse;
  }

  private async requestAdminJson<T>(
    path: string,
    init: RequestInit | undefined,
    fallbackError: string
  ): Promise<T> {
    const res = await fetch(`${this.apiBaseUrl}${path}`, {
      ...init,
      headers: {
        ...this.getAuthHeaders(),
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error?.message || `${fallbackError} (HTTP ${res.status})`);
    }
    return (await res.json()) as T;
  }

  async bulkImportProducts(items: AdminBulkImportProductItem[]): Promise<BulkImportProductsResult> {
    return this.requestAdminJson<BulkImportProductsResult>(
      '/admin/products/bulk-import',
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      },
      'Gagal mengimpor menu Excel'
    );
  }

  async getAdminDiscounts(): Promise<DiscountEntity[]> {
    const data = await this.requestAdminJson<{ discounts: DiscountEntity[] }>(
      '/admin/discounts',
      undefined,
      'Gagal memuat daftar diskon'
    );
    return data.discounts || [];
  }

  async createDiscount(input: AdminDiscountInput): Promise<DiscountEntity> {
    const data = await this.requestAdminJson<{ discount: DiscountEntity }>(
      '/admin/discounts',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      'Gagal menambahkan diskon baru'
    );
    return data.discount;
  }

  async updateDiscount(id: string, input: AdminUpdateDiscountInput): Promise<DiscountEntity> {
    const data = await this.requestAdminJson<{ discount: DiscountEntity }>(
      `/admin/discounts/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
      'Gagal memperbarui diskon'
    );
    return data.discount;
  }

  async deleteDiscount(id: string): Promise<DeleteDiscountResult> {
    return this.requestAdminJson<DeleteDiscountResult>(
      `/admin/discounts/${id}`,
      { method: 'DELETE' },
      'Gagal menghapus diskon'
    );
  }

  async getAdminUsers(): Promise<PublicUser[]> {
    const data = await this.requestAdminJson<{ users: PublicUser[] }>(
      '/admin/users',
      undefined,
      'Gagal memuat daftar akun kasir'
    );
    return data.users || [];
  }

  async createCashierUser(input: AdminCreateUserInput): Promise<PublicUser> {
    const data = await this.requestAdminJson<{ user: PublicUser }>(
      '/admin/users',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      'Gagal membuat akun kasir'
    );
    return data.user;
  }

  async updateCashierUser(id: string, input: AdminUpdateUserInput): Promise<PublicUser> {
    const data = await this.requestAdminJson<{ user: PublicUser }>(
      `/admin/users/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
      'Gagal memperbarui akun kasir'
    );
    return data.user;
  }

  async deleteCashierUser(id: string): Promise<DeleteUserResult> {
    return this.requestAdminJson<DeleteUserResult>(
      `/admin/users/${id}`,
      { method: 'DELETE' },
      'Gagal menghapus akun kasir'
    );
  }

  async getAttendanceLogs(params?: {
    from?: number;
    to?: number;
    user_id?: string;
  }): Promise<AttendanceLogEntity[]> {
    const qs = new URLSearchParams();
    if (params?.from !== undefined) qs.set('from', String(params.from));
    if (params?.to !== undefined) qs.set('to', String(params.to));
    if (params?.user_id) qs.set('user_id', params.user_id);
    const query = qs.toString();

    const data = await this.requestAdminJson<{ logs: AttendanceLogEntity[] }>(
      `/admin/attendance${query ? `?${query}` : ''}`,
      undefined,
      'Gagal memuat laporan absensi kasir'
    );
    return data.logs || [];
  }

  async getAdminCustomers(): Promise<AdminCustomersByMembershipResponse> {
    return this.requestAdminJson<AdminCustomersByMembershipResponse>(
      '/admin/customers',
      undefined,
      'Gagal memuat database pelanggan'
    );
  }

  async getAdminAnalytics(
    filters?: Partial<AnalyticsFilterQuery>
  ): Promise<AdminAnalyticsResponse> {
    const qs = new URLSearchParams();
    if (filters?.period) qs.set('period', filters.period);
    if (filters?.category) qs.set('category', filters.category);
    if (filters?.product_id) qs.set('product_id', filters.product_id);
    const query = qs.toString();

    return this.requestAdminJson<AdminAnalyticsResponse>(
      `/admin/reports/analytics${query ? `?${query}` : ''}`,
      undefined,
      'Gagal memuat grafik analitik'
    );
  }

  async getRawReportExport(from?: number, to?: number): Promise<RawExportResponse> {
    const qs = new URLSearchParams();
    if (from !== undefined) qs.set('from', String(from));
    if (to !== undefined) qs.set('to', String(to));
    const query = qs.toString();

    return this.requestAdminJson<RawExportResponse>(
      `/admin/reports/raw-export${query ? `?${query}` : ''}`,
      undefined,
      'Gagal memuat laporan penjualan raw'
    );
  }
}

// Singleton repository instance for app-wide use
export const posRepository = new PosRepository();