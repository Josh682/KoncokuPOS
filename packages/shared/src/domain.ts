/**
 * Core domain types and enums for Koncoku POS
 */

export const PRODUCT_CATEGORIES = [
  'COFFEE',
  'NON_COFFEE',
  'MANUAL_BREW',
  'SNACK',
  'ROASTED_BEANS',
  'RAW_MATERIAL',
  'TOOLS',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
export type ProductCategoryFilter = ProductCategory | 'ALL';

export const INVENTORY_TYPES = ['TRACKED_STOCK', 'AVAILABILITY_ONLY'] as const;
export type InventoryType = (typeof INVENTORY_TYPES)[number];

export const PAYMENT_METHODS = ['QRIS', 'CASH', 'TRANSFER', 'TEMPO'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const OPERATIONAL_PAYMENT_METHODS = ['CASH', 'QRIS', 'TRANSFER'] as const;
export type OperationalPaymentMethod = (typeof OPERATIONAL_PAYMENT_METHODS)[number];

export const RECEIVABLE_PAYMENT_METHODS = ['CASH', 'QRIS', 'TRANSFER'] as const;
export type ReceivablePaymentMethod = (typeof RECEIVABLE_PAYMENT_METHODS)[number];

export const RECEIVABLE_FILTERS = ['ALL', 'NOT_DUE_YET', 'DUE_SOON', 'OVERDUE', 'PAID'] as const;
export type ReceivableFilter = (typeof RECEIVABLE_FILTERS)[number];

export type ReceivableStatusBaseCode =
  | 'PAID'
  | 'NOT_DUE_YET'
  | 'DUE_TODAY'
  | 'OVERDUE'
  | 'NO_DUE_DATE';

export interface ReceivableStatusInfo {
  base_code: ReceivableStatusBaseCode;
  is_partially_paid: boolean;
  label: string;
  days_overdue: number;
  days_until_due: number | null;
  remaining_amount: number;
}

export const USER_ROLES = ['OWNER', 'CASHIER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const TRANSACTION_STATUSES = ['COMPLETED', 'VOID_PENDING', 'VOIDED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const ORDER_STATUSES = ['PROCESSING', 'COMPLETED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const VOID_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'EXPIRED', 'REJECTED'] as const;
export type VoidRequestStatus = (typeof VOID_REQUEST_STATUSES)[number];

export const VOID_APPROVAL_TYPES = ['OTP_ENTRY', 'ONE_CLICK_LINK'] as const;
export type VoidApprovalType = (typeof VOID_APPROVAL_TYPES)[number];

export const INVENTORY_CHANGE_TYPES = ['SALE', 'VOID_RETURN', 'RESTOCK', 'OPNAME_ADJUST'] as const;
export type InventoryChangeType = (typeof INVENTORY_CHANGE_TYPES)[number];

export const MEMBERSHIP_TYPES = ['KONCO', 'KOMPENI'] as const;
export type MembershipType = (typeof MEMBERSHIP_TYPES)[number];

export const ORDER_TYPES = ['DINE_IN', 'TAKEAWAY'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const DISCOUNT_SCOPES = ['PRODUCT', 'CART'] as const;
export type DiscountScope = (typeof DISCOUNT_SCOPES)[number];

export const DISCOUNT_TYPES = ['FIXED', 'PERCENTAGE'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const ANALYTICS_PERIODS = ['WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

export const EXPENSE_CATEGORIES = ['OPERATIONAL', 'SUPPLIES', 'OTHER'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

// Drink Customization Enums
export const BEVERAGE_TEMPERATURES = ['HOT', 'ICE'] as const;
export type BeverageTemperature = (typeof BEVERAGE_TEMPERATURES)[number];

export const SUGAR_LEVELS = ['NO', 'LOW', 'NORMAL'] as const;
export type SugarLevel = (typeof SUGAR_LEVELS)[number];

export const ICE_LEVELS = ['NO', 'LOW', 'NORMAL'] as const;
export type IceLevel = (typeof ICE_LEVELS)[number];

export interface ItemCustomization {
  temperature?: BeverageTemperature;
  sugar_level?: SugarLevel;
  ice_level?: IceLevel;
  notes?: string;
}

export function formatCustomizationNotes(
  customization?: ItemCustomization,
  rawNotes?: string
): string {
  const parts: string[] = [];

  if (customization) {
    if (customization.temperature) {
      parts.push(customization.temperature === 'ICE' ? 'Ice' : 'Hot');
    }
    if (customization.sugar_level) {
      const sugarMap: Record<SugarLevel, string> = {
        NO: 'No Sugar',
        LOW: 'Low Sugar',
        NORMAL: 'Normal Sugar',
      };
      parts.push(sugarMap[customization.sugar_level] || `${customization.sugar_level} Sugar`);
    }
    if (customization.temperature === 'ICE' && customization.ice_level) {
      const iceMap: Record<IceLevel, string> = {
        NO: 'No Ice',
        LOW: 'Low Ice',
        NORMAL: 'Normal Ice',
      };
      parts.push(iceMap[customization.ice_level] || `${customization.ice_level} Ice`);
    }
    if (customization.notes && customization.notes.trim()) {
      parts.push(customization.notes.trim());
    }
  }

  if (rawNotes && rawNotes.trim()) {
    const trimmed = rawNotes.trim();
    if (!parts.includes(trimmed)) {
      parts.push(trimmed);
    }
  }

  return parts.join(', ');
}

// Database entities (Cloudflare D1 / SQLite)
export interface UserEntity {
  id: string; // UUIDv7
  username: string;
  name: string;
  role: UserRole;
  password_hash: string;
  pin_hash: string; // legacy column, empty string for new users
  is_active: 0 | 1;
  created_at: number; // Unix ms
}

export type PublicUser = Omit<UserEntity, 'password_hash' | 'pin_hash'> & {
  last_login_at?: number | null;
};

export interface AttendanceLogEntity {
  id: string; // UUIDv7
  user_id: string;
  username_snapshot: string;
  name_snapshot: string;
  login_at: number; // Unix ms
  logout_at?: number | null; // Unix ms (null jika belum logout)
}

export interface DiscountEntity {
  id: string; // UUIDv7
  name: string;
  scope: DiscountScope;
  product_id: string | null;
  discount_type: DiscountType;
  discount_value: number; // Integer (Rupiah or 1-100%)
  start_at: number; // Unix ms
  end_at: number; // Unix ms
  is_active: 0 | 1;
  created_at: number;
  updated_at: number;
}

export interface ExpenseEntity {
  id: string; // UUIDv7
  idempotency_key: string;
  description: string;
  category: ExpenseCategory;
  amount: number; // Integer (Rupiah)
  payment_method: OperationalPaymentMethod;
  status?: 'ACTIVE' | 'VOIDED';
  created_by: string;
  created_by_name_snapshot: string;
  created_at: number;
  voided_at?: number | null;
  voided_by?: string | null;
  voided_by_name_snapshot?: string | null;
}

export interface ProductEntity {
  id: string; // UUIDv7
  sku: string;
  name: string;
  category: ProductCategory;
  inventory_type: InventoryType;
  sell_price: number; // Integer (Rupiah)
  cost_price: number; // Integer (HPP - Owner Only)
  stock_qty: number; // Float for raw materials, int for units
  unit: string;
  is_available: 0 | 1;
  image_url: string | null;
  version: number;
  updated_at: number;
}

export interface SystemMetaEntity {
  meta_key: string;
  meta_value: string;
  updated_at: number;
}

export interface CustomerEntity {
  id: string; // UUIDv7
  phone: string; // 628xxxxxxxxxx
  name: string;
  membership_type?: MembershipType;
  visit_count: number;
  total_spent: number; // Integer (Rupiah)
  last_visit_at: number;
  created_at: number;
}

export interface TransactionEntity {
  id: string; // UUIDv7
  idempotency_key: string;
  invoice_number: string;
  cashier_id: string;
  customer_id: string | null;
  customer_name_snapshot: string | null;
  customer_phone_snapshot: string | null;
  customer_membership_snapshot?: MembershipType | null;
  order_type?: OrderType;
  payment_method: PaymentMethod;
  payment_reference: string | null;
  due_date?: string | null; // YYYY-MM-DD (WIB)
  subtotal_before_discount?: number | null;
  discount_amount?: number;
  discount_id?: string | null;
  total_amount: number; // Integer
  total_cost_amount: number; // Integer (HPP)
  cash_received: number | null; // Integer
  change_amount: number | null; // Integer
  status: TransactionStatus;
  order_status?: OrderStatus;
  order_completed_at?: number | null;
  voided_at: number | null;
  void_reason: string | null;
  void_approved_by: VoidApprovalType | null;
  created_at: number;
}

export interface TransactionItemEntity {
  id: string; // UUIDv7
  transaction_id: string;
  product_id: string | null;
  sku_snapshot?: string;
  is_custom_item?: 0 | 1;
  product_name_snapshot: string;
  category_snapshot: string;
  qty: number;
  base_price_snapshot?: number; // Integer
  discount_amount_snapshot?: number; // Integer
  sell_price_snapshot: number; // Integer
  cost_price_snapshot: number; // Integer (HPP)
  subtotal: number; // Integer
}

export interface VoidRequestEntity {
  id: string; // UUIDv7
  transaction_id: string;
  requested_by: string;
  reason: string;
  otp_hash: string;
  token_hash: string;
  status: VoidRequestStatus;
  expires_at: number;
  resolved_at: number | null;
  created_at: number;
}

export interface OwnerPasswordOtpRequestEntity {
  id: string; // UUIDv7
  user_id: string;
  otp_hash: string;
  otp_attempts: number;
  status: VoidRequestStatus;
  expires_at: number;
  resolved_at: number | null;
  created_at: number;
}

export interface InventoryLogEntity {
  id: string; // UUIDv7
  product_id: string;
  transaction_id: string | null;
  change_type: InventoryChangeType;
  qty_delta: number;
  stock_after: number;
  notes: string | null;
  created_by: string;
  created_at: number;
}

// Client-Safe Types (Dexie.js and Public responses without HPP)
export interface LocalProduct {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  inventory_type: InventoryType;
  sell_price: number;
  stock_qty: number;
  unit: string;
  is_available: 0 | 1;
  image_url: string | null;
  version: number;
}

export interface LocalCustomer {
  id: string;
  phone: string;
  name: string;
  membership_type?: MembershipType;
  visit_count: number;
  last_visit_at: number;
}

export type LocalDiscount = Omit<DiscountEntity, 'created_at' | 'updated_at'>;

export interface SyncMeta {
  key: string;
  value: string;
  updated_at: number;
}

export type OfflineTxQueueStatus = 'PENDING' | 'PENDING_SYNC' | 'SYNCING' | 'FAILED_CONFLICT' | 'SYNCED';

export interface OfflineTxQueueItem {
  idempotency_key: string;
  payload: unknown;
  created_at: number;
  status: OfflineTxQueueStatus;
  error_message?: string;
}

export interface AdminProductEntity extends ProductEntity {}

export interface InventoryLogWithDetails {
  id: string;
  product_id: string;
  product_name: string;
  change_type: InventoryChangeType;
  qty_delta: number;
  stock_after: number;
  notes: string | null;
  created_by: string;
  created_by_name: string;
  created_at: number;
}

export interface ReportPeriodComparison {
  from: number;
  to: number;
  total_transactions: number;
  total_omzet: number;
  total_cost: number;
  gross_profit: number;
  total_expenses: number;
  net_margin: number;
}

export interface AdminReportSummary {
  period: {
    from: number;
    to: number;
  };
  total_transactions: number;
  total_omzet: number;
  total_cost: number;
  gross_profit: number;
  total_expenses?: number;
  net_margin?: number;
  previous_period?: ReportPeriodComparison;
  payment_breakdown: {
    CASH: { count: number; total: number };
    QRIS: { count: number; total: number };
    TRANSFER: { count: number; total: number };
    TEMPO?: { count: number; total: number };
  };
  total_void_transactions: number;
  total_void_amount: number;
  recent_inventory_logs: InventoryLogWithDetails[];
}

export interface AdminCustomersByMembershipResponse {
  konco: CustomerEntity[];
  kompeni: CustomerEntity[];
}

export interface AnalyticsPieSlice {
  key: string;
  product_id: string | null;
  sku: string;
  item_name: string;
  category: string;
  total_qty: number;
  sales_amount: number;
  percentage: number;
}

export interface AnalyticsExpensePieSlice {
  key: string;
  description: string;
  category: ExpenseCategory;
  count: number;
  total_amount: number;
  percentage: number;
}

export interface AnalyticsLinePoint {
  bucket_key: string;
  label: string;
  start_at: number;
  end_at: number;
  omzet: number;
  expenses: number;
  net_margin: number;
}

export interface AdminAnalyticsResponse {
  filters: {
    period: AnalyticsPeriod;
    category: ProductCategoryFilter;
    product_id: string;
  };
  axes: {
    x_unit: 'DAY' | 'WEEK' | 'MONTH';
    y_unit: 'IDR';
  };
  period_range: {
    from: number;
    to: number;
  };
  pie_chart: AnalyticsPieSlice[];
  expenses_pie_chart?: AnalyticsExpensePieSlice[];
  line_chart: AnalyticsLinePoint[];
  totals: {
    omzet: number;
    cogs: number;
    operational_expenses: number;
    expenses: number;
    net_margin: number;
  };
}

export interface PublicReceiptItem {
  product_id: string | null;
  sku_snapshot?: string;
  is_custom_item?: 0 | 1;
  product_name_snapshot: string;
  category_snapshot: string;
  qty: number;
  base_price_snapshot?: number;
  discount_amount_snapshot?: number;
  sell_price_snapshot: number;
  subtotal: number;
  notes?: string;
}

export interface PublicReceipt {
  invoice_number: string;
  created_at: number;
  status: TransactionStatus;
  order_type?: OrderType;
  payment_method: PaymentMethod;
  payment_reference?: string | null;
  due_date?: string | null; // YYYY-MM-DD (WIB)
  paid_amount?: number;
  remaining_amount?: number;
  subtotal_before_discount?: number | null;
  discount_amount?: number;
  discount_id?: string | null;
  total_amount: number;
  cash_received?: number | null;
  change_amount?: number | null;
  customer_name_snapshot?: string | null;
  customer_phone_snapshot?: string | null;
  customer_membership_snapshot?: MembershipType | null;
  cashier_name?: string;
  items: PublicReceiptItem[];
}

export interface ReceivablePaymentEntity {
  id: string; // UUIDv7
  transaction_id: string;
  idempotency_key: string;
  amount: number; // Integer (Rupiah)
  payment_date: string; // YYYY-MM-DD (WIB)
  payment_method: ReceivablePaymentMethod;
  notes: string | null;
  created_by: string;
  created_by_name_snapshot: string;
  created_at: number; // Unix ms
}

export interface DueDateLogEntity {
  id: string; // UUIDv7
  transaction_id: string;
  old_due_date: string | null;
  new_due_date: string;
  reason: string | null;
  changed_by: string;
  changed_by_name_snapshot: string;
  changed_at: number; // Unix ms
}

export interface ReceivableListItem {
  transaction_id: string;
  invoice_number: string;
  created_at: number;
  due_date: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_membership: MembershipType | null;
  cashier_name: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  payment_count: number;
  last_payment_date: string | null;
  last_paid_at: number | null;
  status_info: ReceivableStatusInfo;
}

export interface ReceivableSummaryCards {
  total_unpaid: number;
  total_unpaid_count: number;
  due_this_week: number;
  due_this_week_count: number;
  total_overdue: number;
  total_overdue_count: number;
}

export interface ReceivablesListResponse {
  today_wib: string;
  summary: ReceivableSummaryCards;
  items: ReceivableListItem[];
}

export interface ReceivableDetailResponse {
  today_wib: string;
  receivable: ReceivableListItem;
  order_type: OrderType;
  tx_status: TransactionStatus;
  subtotal_before_discount: number | null;
  discount_amount: number;
  items: PublicReceiptItem[];
  payments: ReceivablePaymentEntity[];
  due_date_logs: DueDateLogEntity[];
}

export interface RecordReceivablePaymentResponse {
  payment: ReceivablePaymentEntity;
  paid_amount: number;
  remaining_amount: number;
  status_info: ReceivableStatusInfo;
}

export interface UpdateDueDateResponse {
  due_date: string;
  status_info: ReceivableStatusInfo;
  log: DueDateLogEntity;
}

export function calculateOrderDurationMinutes(
  createdAt: number,
  completedAt?: number | null
): number {
  if (!completedAt || completedAt < createdAt) return 0;
  return Math.max(1, Math.round((completedAt - createdAt) / 60000));
}

export function formatOrderDuration(
  createdAt: number,
  completedAt?: number | null
): string {
  if (!completedAt || completedAt < createdAt) return 'Sedang diproses';
  const diffMs = completedAt - createdAt;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return '< 1 menit';
  return `${minutes} menit`;
}
