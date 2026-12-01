import { z } from 'zod';
import { isValidUUIDv7 } from './uuidv7';
import { formatIndonesianDate, isValidIsoDateString } from './receivables';

// 1. Enums
export const ProductCategorySchema = z.enum([
  'COFFEE',
  'NON_COFFEE',
  'MANUAL_BREW',
  'SNACK',
  'ROASTED_BEANS',
  'RAW_MATERIAL',
  'TOOLS',
]);

export const InventoryTypeSchema = z.enum(['TRACKED_STOCK', 'AVAILABILITY_ONLY']);
export const PaymentMethodSchema = z.enum(['QRIS', 'CASH', 'TRANSFER', 'TEMPO']);
export const OperationalPaymentMethodSchema = z.enum(['CASH', 'QRIS', 'TRANSFER']);
export const ReceivablePaymentMethodSchema = OperationalPaymentMethodSchema;
export const ReceivableFilterSchema = z.enum([
  'ALL',
  'NOT_DUE_YET',
  'DUE_SOON',
  'OVERDUE',
  'PAID',
]);
export const UserRoleSchema = z.enum(['OWNER', 'CASHIER']);
export const TransactionStatusSchema = z.enum(['COMPLETED', 'VOID_PENDING', 'VOIDED']);
export const OrderStatusSchema = z.enum(['PROCESSING', 'COMPLETED']);
export const VoidRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'EXPIRED', 'REJECTED']);
export const VoidApprovalTypeSchema = z.enum(['OTP_ENTRY', 'ONE_CLICK_LINK']);
export const InventoryChangeTypeSchema = z.enum(['SALE', 'VOID_RETURN', 'RESTOCK', 'OPNAME_ADJUST']);

export const BeverageTemperatureSchema = z.enum(['HOT', 'ICE']);
export const SugarLevelSchema = z.enum(['NO', 'LOW', 'NORMAL']);
export const IceLevelSchema = z.enum(['NO', 'LOW', 'NORMAL']);

export const MembershipTypeSchema = z.enum(['KONCO', 'KOMPENI']);
export const OrderTypeSchema = z.enum(['DINE_IN', 'TAKEAWAY']);
export const DiscountScopeSchema = z.enum(['PRODUCT', 'CART']);
export const DiscountTypeSchema = z.enum(['FIXED', 'PERCENTAGE']);
export const AnalyticsPeriodSchema = z.enum(['WEEKLY', 'MONTHLY', 'YEARLY']);
export const ExpenseCategorySchema = z.enum(['OPERATIONAL', 'SUPPLIES', 'OTHER']);

export const ItemCustomizationSchema = z.object({
  temperature: BeverageTemperatureSchema.optional(),
  sugar_level: SugarLevelSchema.optional(),
  ice_level: IceLevelSchema.optional(),
  notes: z.string().max(255).optional(),
});

// 2. Base Validators
// UUIDv7 validator
export const UUIDv7Schema = z.string().refine((val) => isValidUUIDv7(val), {
  message: 'Format ID harus merupakan UUIDv7 yang valid',
});

// Strict calendar date string (YYYY-MM-DD, e.g. 2026-11-30)
export const IsoDateStringSchema = z
  .string({ required_error: 'Tanggal wajib diisi' })
  .trim()
  .refine((val) => isValidIsoDateString(val), {
    message: 'Format tanggal tidak valid (gunakan YYYY-MM-DD)',
  });

// Currency (Rupiah) validator: Strictly INTEGER only (no float/decimal)
export const RupiahCurrencySchema = z
  .number({
    required_error: 'Nominal Rupiah wajib diisi',
    invalid_type_error: 'Nominal Rupiah harus berupa angka',
  })
  .int('Nominal Rupiah harus bilangan bulat (integer), tidak boleh desimal')
  .nonnegative('Nominal Rupiah tidak boleh bernilai negatif');

// Normalizer & Validator Nomor WhatsApp Indonesia (628xxxxxxxxxx)
export function normalizeIndonesianPhone(val: string): string {
  const digits = val.replace(/\D/g, '');
  if (digits.startsWith('08')) return '628' + digits.slice(2);
  if (digits.startsWith('8')) return '628' + digits.slice(1);
  return digits;
}

export function formatRupiah(amount: number): string {
  return 'Rp ' + Math.round(amount).toLocaleString('id-ID');
}

export const IndonesianPhoneSchema = z
  .string({
    required_error: 'Nomor WhatsApp wajib diisi',
  })
  .trim()
  .transform((val) => normalizeIndonesianPhone(val))
  .refine((val) => /^628\d{7,12}$/.test(val), {
    message: 'Nomor WhatsApp harus valid (format 08xx atau 628xx)',
  });

// 3. Auth & Cashier Management Schemas
export const UsernameSchema = z
  .string({ required_error: 'Username wajib diisi' })
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9._]{3,50}$/,
    'Username harus 3–50 karakter berupa huruf kecil, angka, titik, atau underscore'
  );

export const CashierPasswordSchema = z
  .string({ required_error: 'Password kasir wajib diisi' })
  .regex(/^\d{4}$/, 'Password kasir wajib berupa 4 digit angka');

export const LoginPasswordSchema = z
  .string({ required_error: 'Password wajib diisi' })
  .min(4, 'Password minimal 4 karakter')
  .max(128, 'Password maksimal 128 karakter');

export const LoginRequestSchema = z.object({
  username: UsernameSchema,
  password: LoginPasswordSchema,
});

export const LoginResponseSchema = z.object({
  token: z.string(),
  user: z.object({
    id: z.string(),
    username: z.string(),
    name: z.string(),
    role: UserRoleSchema,
  }),
});

export const AdminCreateUserSchema = z.object({
  username: UsernameSchema,
  password: CashierPasswordSchema,
  name: z.string().trim().min(1, 'Nama kasir wajib diisi').max(100),
});

export const AdminUpdateUserSchema = z
  .object({
    username: UsernameSchema.optional(),
    password: CashierPasswordSchema.optional(),
    name: z.string().trim().min(1, 'Nama kasir wajib diisi').max(100).optional(),
    is_active: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    { message: 'Minimal satu field wajib diisi untuk pembaruan akun kasir' }
  );

export const OwnerPasswordOtpResponseSchema = z.object({
  otpRequestId: z.string(),
  expiresAt: z.number().int(),
});

export const AdminUpdateOwnerProfileSchema = z
  .object({
    username: UsernameSchema.optional(),
    password: LoginPasswordSchema.optional(),
    name: z.string().trim().min(1, 'Nama owner wajib diisi').max(100).optional(),
    otp_request_id: z.string().trim().min(1, 'ID permohonan OTP wajib diisi').optional(),
    otp_code: z.string().trim().regex(/^\d{6}$/, 'Kode OTP harus 6 digit angka').optional(),
  })
  .superRefine((data, ctx) => {
    const hasProfileField =
      data.username !== undefined || data.password !== undefined || data.name !== undefined;
    if (!hasProfileField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Minimal satu field wajib diisi untuk pembaruan profil owner',
      });
    }
    if (data.password !== undefined) {
      if (!data.otp_request_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Permohonan OTP Telegram wajib dilakukan untuk mengganti password owner',
          path: ['otp_request_id'],
        });
      }
      if (!data.otp_code) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Kode OTP 6 digit dari Telegram wajib diisi untuk mengganti password owner',
          path: ['otp_code'],
        });
      }
    }
  });

export const AttendanceQuerySchema = z.object({
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  user_id: z.string().optional(),
});

// 4. Catalog Sync Schemas
export const CatalogSyncQuerySchema = z.object({
  version: z.coerce.number().int().nonnegative().default(0),
});

export const LocalProductSchema = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  category: ProductCategorySchema,
  inventory_type: InventoryTypeSchema,
  sell_price: RupiahCurrencySchema,
  stock_qty: z.number(), // allows decimal (e.g. grams)
  unit: z.string().default('pcs'),
  is_available: z.union([z.literal(0), z.literal(1)]),
  image_url: z.string().nullable().optional(),
  version: z.number().int().nonnegative(),
});

export const LocalCustomerSchema = z.object({
  id: z.string(),
  phone: z.string().regex(/^628\d{7,12}$/),
  name: z.string(),
  membership_type: MembershipTypeSchema.optional(),
  visit_count: z.number().int().nonnegative(),
  last_visit_at: z.number().int(),
});

export const LocalDiscountSchema = z.object({
  id: z.string(),
  name: z.string(),
  scope: DiscountScopeSchema,
  product_id: z.string().nullable(),
  discount_type: DiscountTypeSchema,
  discount_value: RupiahCurrencySchema.refine((v) => v > 0, {
    message: 'Nilai diskon harus lebih besar dari 0',
  }),
  start_at: z.number().int(),
  end_at: z.number().int(),
  is_active: z.union([z.literal(0), z.literal(1)]),
});

export const CatalogSyncResponseSchema = z.object({
  version: z.number().int().nonnegative(),
  products: z.array(LocalProductSchema),
  customers: z.array(LocalCustomerSchema),
  discounts: z.array(LocalDiscountSchema).optional(),
});

// 5. Transaction & Checkout Schemas
export const QrisReferenceSchema = z
  .string({ required_error: '4 digit terakhir kode referensi QRIS wajib diisi' })
  .trim()
  .regex(/^\d{4}$/, 'Wajib mengisi tepat 4 digit angka terakhir kode referensi QRIS');

export const CartItemInputSchema = z.object({
  product_id: z.string().min(1, 'Product ID wajib diisi'),
  qty: z.number().positive('Jumlah pembelian (qty) harus lebih besar dari 0'),
  notes: z.string().max(255).optional(),
});

export const CustomCartItemInputSchema = z.object({
  is_custom_item: z.literal(true),
  custom_name: z.string().trim().min(1, 'Nama menu custom wajib diisi').max(100),
  custom_price: RupiahCurrencySchema.refine((v) => v > 0, {
    message: 'Harga menu custom harus lebih besar dari 0',
  }),
  qty: z.number().positive('Jumlah pembelian (qty) harus lebih besar dari 0'),
  notes: z.string().max(255).optional(),
});

export const CheckoutCartItemInputSchema = z.union([
  CustomCartItemInputSchema,
  CartItemInputSchema,
]);

export const CustomerInputSchema = z.object({
  phone: IndonesianPhoneSchema.optional()
    .or(z.literal(''))
    .nullable()
    .transform((val) => (val ? val : undefined)),
  name: z.string().trim().min(1, 'Nama pelanggan wajib diisi').max(100),
  membership_type: MembershipTypeSchema.default('KONCO'),
});

export const CreateTransactionSchema = z
  .object({
    idempotency_key: UUIDv7Schema,
    order_type: OrderTypeSchema.default('DINE_IN'),
    payment_method: PaymentMethodSchema,
    payment_reference: z.string().trim().max(100).optional(),
    is_tempo: z.boolean().optional(),
    down_payment_amount: RupiahCurrencySchema.optional(),
    due_date: IsoDateStringSchema.nullable().optional(),
    cash_received: RupiahCurrencySchema.optional(),
    discount_id: z.string().nullable().optional(),
    customer: CustomerInputSchema.optional(),
    items: z.array(CheckoutCartItemInputSchema).min(1, 'Keranjang tidak boleh kosong'),
  })
  .superRefine((data, ctx) => {
    const isTempo = data.is_tempo === true || data.payment_method === 'TEMPO';

    if (isTempo) {
      if (!data.due_date) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Tanggal jatuh tempo wajib diisi untuk penjualan tempo',
          path: ['due_date'],
        });
      }
      if (!data.customer?.name?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Nama pelanggan wajib diisi untuk penjualan tempo',
          path: ['customer', 'name'],
        });
      }
      if (data.customer?.membership_type === 'KONCO') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Penjualan tempo hanya tersedia untuk pelanggan Kompeni',
          path: ['customer', 'membership_type'],
        });
      }
    }

    const dpAmount = isTempo ? Math.round(data.down_payment_amount ?? 0) : 0;
    const requiresCashValidation = !isTempo;
    const requiresQrisRefValidation =
      data.payment_method === 'QRIS' && (!isTempo || dpAmount > 0);

    if (requiresCashValidation && data.payment_method === 'CASH' && data.cash_received === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Uang tunai diterima (cash_received) wajib diisi untuk metode CASH',
        path: ['cash_received'],
      });
    }
    if (requiresQrisRefValidation) {
      const refCheck = QrisReferenceSchema.safeParse(data.payment_reference);
      if (!refCheck.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            refCheck.error.errors[0]?.message ||
            'Wajib mengisi tepat 4 digit angka terakhir kode referensi QRIS',
          path: ['payment_reference'],
        });
      }
    }
  });

// Alias required by spec
export const CheckoutRequestSchema = CreateTransactionSchema;

// 6. Public Receipt Schemas (Strictly NO HPP / cost_price)
export const PublicReceiptItemSchema = z.object({
  product_id: z.string().nullable(),
  sku_snapshot: z.string().optional(),
  is_custom_item: z.union([z.literal(0), z.literal(1)]).optional(),
  product_name_snapshot: z.string(),
  category_snapshot: z.string(),
  qty: z.number().positive(),
  base_price_snapshot: RupiahCurrencySchema.optional(),
  discount_amount_snapshot: RupiahCurrencySchema.optional(),
  sell_price_snapshot: RupiahCurrencySchema,
  subtotal: RupiahCurrencySchema,
  notes: z.string().optional(),
});

export const PublicReceiptSchema = z.object({
  invoice_number: z.string(),
  created_at: z.number().int(),
  status: TransactionStatusSchema,
  order_type: OrderTypeSchema.optional(),
  payment_method: PaymentMethodSchema,
  payment_reference: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  paid_amount: RupiahCurrencySchema.optional(),
  remaining_amount: RupiahCurrencySchema.optional(),
  subtotal_before_discount: RupiahCurrencySchema.nullable().optional(),
  discount_amount: RupiahCurrencySchema.optional(),
  discount_id: z.string().nullable().optional(),
  total_amount: RupiahCurrencySchema,
  cash_received: RupiahCurrencySchema.nullable().optional(),
  change_amount: RupiahCurrencySchema.nullable().optional(),
  customer_name_snapshot: z.string().nullable().optional(),
  customer_phone_snapshot: z.string().nullable().optional(),
  customer_membership_snapshot: MembershipTypeSchema.nullable().optional(),
  cashier_name: z.string().optional(),
  items: z.array(PublicReceiptItemSchema).min(1),
});

// 7. Void Request & Approval Schemas
export const CreateVoidRequestSchema = z.object({
  transaction_id: z.string().min(1, 'Transaction ID wajib diisi'),
  reason: z.string().trim().min(5, 'Alasan pembatalan wajib diisi minimal 5 karakter').max(255),
});

export const VoidRequestResponseSchema = z.object({
  voidRequestId: z.string(),
  expiresAt: z.number().int(),
});

export const VerifyVoidOtpSchema = z.object({
  void_request_id: z.string().min(1, 'Void Request ID wajib diisi'),
  otp_code: z.string().regex(/^\d{6}$/, 'Kode OTP harus 6 digit angka'),
});

export const ApproveOneClickVoidSchema = z.object({
  token: z.string().min(32).max(128),
});

export const VoidStatusResponseSchema = z.object({
  status: VoidRequestStatusSchema,
  invoiceNumber: z.string().optional(),
});

export const VoidApproveInfoResponseSchema = z.object({
  invoice_number: z.string(),
  cashier_name: z.string(),
  payment_method: PaymentMethodSchema,
  total_amount: RupiahCurrencySchema,
  items: z.array(
    z.object({
      name: z.string(),
      qty: z.number(),
      subtotal: RupiahCurrencySchema,
    })
  ),
  reason: z.string(),
  expires_at: z.number().int(),
  is_expired: z.boolean(),
  status: VoidRequestStatusSchema,
});

export const TransactionListItemSchema = z.object({
  id: z.string(),
  invoice_number: z.string(),
  created_at: z.number().int(),
  status: TransactionStatusSchema,
  order_type: OrderTypeSchema.optional().default('DINE_IN'),
  payment_method: PaymentMethodSchema,
  due_date: z.string().nullable().optional(),
  paid_amount: RupiahCurrencySchema.optional(),
  remaining_amount: RupiahCurrencySchema.optional(),
  total_amount: RupiahCurrencySchema,
  cash_received: RupiahCurrencySchema.nullable().optional(),
  change_amount: RupiahCurrencySchema.nullable().optional(),
  cashier_name: z.string(),
  customer_name_snapshot: z.string().nullable().optional(),
  customer_phone_snapshot: z.string().nullable().optional(),
  customer_membership_snapshot: MembershipTypeSchema.nullable().optional(),
  items_count: z.number().int(),
  order_status: OrderStatusSchema.optional().default('PROCESSING'),
  order_completed_at: z.number().int().nullable().optional(),
  items_summary: z.string().nullable().optional(),
  voided_at: z.number().int().nullable().optional(),
  void_reason: z.string().nullable().optional(),
  void_approved_by: VoidApprovalTypeSchema.nullable().optional(),
  active_void_request_id: z.string().nullable().optional(),
  void_expires_at: z.number().int().nullable().optional(),
});

// Helper: WhatsApp Deep-Link Builder
export function buildCustomerWhatsAppUrl(params: {
  phone?: string | null;
  customerName?: string | null;
  invoiceNumber: string;
  totalAmount: number;
  paymentMethod?: string | null;
  dueDate?: string | null;
  remainingAmount?: number | null;
  baseUrl?: string;
}): string {
  const name = params.customerName?.trim() || 'Sahabat Konco';
  const totalFormatted = Math.round(params.totalAmount).toLocaleString('id-ID');
  const origin =
    params.baseUrl?.replace(/\/$/, '') ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://pos.koncoku.com');
  let extraTempo = '';
  if (params.paymentMethod === 'TEMPO' || (params.remainingAmount ?? 0) > 0) {
    const dueLabel = params.dueDate ? formatIndonesianDate(params.dueDate) : 'Belum ditentukan';
    const remFormatted = Math.round(
      params.remainingAmount ?? params.totalAmount
    ).toLocaleString('id-ID');
    extraTempo = ` (Tempo - Jatuh Tempo: ${dueLabel}, Sisa Tagihan: Rp ${remFormatted})`;
  }
  const message = `Halo Kak ${name}, terima kasih sudah mampir ke *Koncoku Cafe & Roastery*! Berikut rincian pesanan Kakak (${params.invoiceNumber}) senilai *Rp ${totalFormatted}*${extraTempo}: ${origin}/r/${params.invoiceNumber}`;
  const encodedText = encodeURIComponent(message);

  if (params.phone) {
    const norm = normalizeIndonesianPhone(params.phone);
    return `https://wa.me/${norm}?text=${encodedText}`;
  }
  return `https://wa.me/?text=${encodedText}`;
}

// 7b. Receivables / Piutang Schemas
export const RecordReceivablePaymentSchema = z.object({
  idempotency_key: UUIDv7Schema,
  amount: RupiahCurrencySchema.refine((v) => v > 0, {
    message: 'Jumlah pembayaran harus lebih besar dari Rp 0',
  }),
  payment_date: IsoDateStringSchema,
  payment_method: ReceivablePaymentMethodSchema,
  notes: z.string().trim().max(255).optional(),
});

export const UpdateDueDateSchema = z.object({
  due_date: IsoDateStringSchema,
  reason: z.string().trim().max(255).optional(),
});

// 8. Admin Schemas (Owner Only)
export const AdminCreateProductSchema = z.object({
  sku: z.string().trim().min(1, 'SKU wajib diisi').max(50),
  name: z.string().trim().min(1, 'Nama produk wajib diisi').max(100),
  category: ProductCategorySchema,
  inventory_type: InventoryTypeSchema,
  sell_price: RupiahCurrencySchema,
  cost_price: RupiahCurrencySchema,
  unit: z.string().trim().min(1, 'Satuan unit wajib diisi').default('pcs'),
  stock_qty: z.number().nonnegative('Stok awal tidak boleh negatif').default(0),
  is_available: z.union([z.literal(0), z.literal(1)]).default(1),
  image_url: z.string().nullable().optional(),
});

export const AdminUpdateProductSchema = z.object({
  sku: z.string().trim().min(1, 'SKU wajib diisi').max(50).optional(),
  name: z.string().trim().min(1, 'Nama produk wajib diisi').max(100).optional(),
  category: ProductCategorySchema.optional(),
  inventory_type: InventoryTypeSchema.optional(),
  sell_price: RupiahCurrencySchema.optional(),
  cost_price: RupiahCurrencySchema.optional(),
  unit: z.string().trim().min(1, 'Satuan unit wajib diisi').optional(),
  stock_qty: z.number().nonnegative().optional(),
  is_available: z.union([z.literal(0), z.literal(1)]).optional(),
  image_url: z.string().nullable().optional(),
});

export const AdminInventoryAdjustSchema = z.object({
  product_id: z.string().min(1, 'Product ID wajib diisi'),
  change_type: z.enum(['RESTOCK', 'OPNAME_ADJUST']),
  amount: z.number({ required_error: 'Jumlah perubahan atau stok fisik wajib diisi' }),
  notes: z.string().trim().max(255).optional(),
});

export const AdminReportSummaryQuerySchema = z.object({
  from: z.union([z.string(), z.number()]).optional(),
  to: z.union([z.string(), z.number()]).optional(),
});

// 8b. Shift Menu Availability Schema (Cashier & Owner)
export const ShiftAvailabilityUpdateSchema = z.object({
  is_available: z.union([z.literal(0), z.literal(1)]),
  stock_qty: z.number().nonnegative('Stok tidak boleh negatif').optional(),
  notes: z.string().trim().max(255).optional(),
});

// 8c. v2 Feature Schemas (Discounts, Expenses, Bulk Import, Analytics & Raw Export)
export const AdminDiscountSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama diskon wajib diisi').max(100),
    scope: DiscountScopeSchema,
    product_id: z.string().nullable().optional(),
    discount_type: DiscountTypeSchema,
    discount_value: RupiahCurrencySchema.refine((v) => v > 0, {
      message: 'Nilai diskon harus lebih besar dari 0',
    }),
    start_at: z.number().int(),
    end_at: z.number().int(),
    is_active: z.union([z.literal(0), z.literal(1)]).default(1),
  })
  .superRefine((data, ctx) => {
    if (data.scope === 'PRODUCT' && !data.product_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Product ID wajib diisi untuk diskon per menu',
        path: ['product_id'],
      });
    }
    if (data.scope === 'CART' && data.product_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Product ID harus kosong untuk diskon per keranjang',
        path: ['product_id'],
      });
    }
    if (data.discount_type === 'PERCENTAGE' && data.discount_value > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Persentase diskon maksimal 100%',
        path: ['discount_value'],
      });
    }
    if (data.end_at <= data.start_at) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Waktu berakhir diskon harus setelah waktu mulai',
        path: ['end_at'],
      });
    }
  });

export const AdminUpdateDiscountSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama diskon wajib diisi').max(100).optional(),
    scope: DiscountScopeSchema.optional(),
    product_id: z.string().nullable().optional(),
    discount_type: DiscountTypeSchema.optional(),
    discount_value: RupiahCurrencySchema.refine((v) => v > 0, {
      message: 'Nilai diskon harus lebih besar dari 0',
    }).optional(),
    start_at: z.number().int().optional(),
    end_at: z.number().int().optional(),
    is_active: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'Minimal satu field wajib diisi untuk memperbarui diskon',
  });

export const CreateExpenseSchema = z.object({
  idempotency_key: UUIDv7Schema,
  description: z.string().trim().min(3, 'Keterangan belanja minimal 3 karakter').max(255),
  category: ExpenseCategorySchema.default('OPERATIONAL'),
  amount: RupiahCurrencySchema.refine((v) => v > 0, {
    message: 'Nominal pengeluaran harus lebih besar dari 0',
  }),
  payment_method: OperationalPaymentMethodSchema.default('CASH'),
});

export const AdminBulkImportProductItemSchema = z.object({
  sku: z.string().trim().min(1, 'SKU wajib diisi').max(50),
  name: z.string().trim().min(1, 'Nama item wajib diisi').max(100),
  category: ProductCategorySchema,
  inventory_type: InventoryTypeSchema,
  cost_price: RupiahCurrencySchema,
  sell_price: RupiahCurrencySchema,
  image_url: z.string().trim().min(1).max(500).nullable().optional(),
});

export const AdminBulkImportProductsSchema = z.object({
  items: z.array(AdminBulkImportProductItemSchema).min(1, 'Minimal 1 baris menu untuk diimpor'),
});

export const AnalyticsFilterQuerySchema = z.object({
  period: AnalyticsPeriodSchema.default('WEEKLY'),
  category: z.union([ProductCategorySchema, z.literal('ALL')]).default('ALL'),
  product_id: z.string().default('ALL'),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  payment_method: z.union([PaymentMethodSchema, z.literal('ALL')]).default('ALL'),
});

export const RawExportRowSchema = z.object({
  transaction_datetime: z.string(),
  sku: z.string(),
  item_name: z.string(),
  qty: z.number().positive(),
  sales_amount: RupiahCurrencySchema,
  hpp_amount: RupiahCurrencySchema,
  net_margin: z.number().int(),
  customer_name: z.string(),
  membership_type: z.string(),
  transaction_id: z.string(),
});

// 9. API Standard Error Schema
export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.unknown()).optional(),
  }),
});

// Inferred Types
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type LoginResponse = z.infer<typeof LoginResponseSchema>;
export type AdminCreateUserInput = z.infer<typeof AdminCreateUserSchema>;
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserSchema>;
export type AdminUpdateOwnerProfileInput = z.infer<typeof AdminUpdateOwnerProfileSchema>;
export type OwnerPasswordOtpResponse = z.infer<typeof OwnerPasswordOtpResponseSchema>;
export type AttendanceQuery = z.infer<typeof AttendanceQuerySchema>;
export type CatalogSyncQuery = z.infer<typeof CatalogSyncQuerySchema>;
export type CatalogSyncResponse = z.infer<typeof CatalogSyncResponseSchema>;
export type CartItemInput = z.infer<typeof CartItemInputSchema>;
export type CustomCartItemInput = z.infer<typeof CustomCartItemInputSchema>;
export type CheckoutCartItemInput = z.infer<typeof CheckoutCartItemInputSchema>;
export type CustomerInput = z.input<typeof CustomerInputSchema>;
export type CreateTransactionInput = z.input<typeof CreateTransactionSchema>;
export type CheckoutRequestInput = z.input<typeof CheckoutRequestSchema>;
export type PublicReceiptItemData = z.infer<typeof PublicReceiptItemSchema>;
export type PublicReceiptData = z.infer<typeof PublicReceiptSchema>;
export type CreateVoidRequestInput = z.infer<typeof CreateVoidRequestSchema>;
export type VoidRequestResponse = z.infer<typeof VoidRequestResponseSchema>;
export type VerifyVoidOtpInput = z.infer<typeof VerifyVoidOtpSchema>;
export type ApproveOneClickVoidInput = z.infer<typeof ApproveOneClickVoidSchema>;
export type VoidStatusResponse = z.infer<typeof VoidStatusResponseSchema>;
export type VoidApproveInfoResponse = z.infer<typeof VoidApproveInfoResponseSchema>;
export type TransactionListItem = z.input<typeof TransactionListItemSchema>;

export function isCustomCartItem(item: CheckoutCartItemInput): item is CustomCartItemInput {
  return 'is_custom_item' in item && item.is_custom_item === true;
}
export type AdminCreateProductInput = z.infer<typeof AdminCreateProductSchema>;
export type AdminUpdateProductInput = z.infer<typeof AdminUpdateProductSchema>;
export type AdminInventoryAdjustInput = z.infer<typeof AdminInventoryAdjustSchema>;
export type AdminReportSummaryQuery = z.infer<typeof AdminReportSummaryQuerySchema>;
export type ShiftAvailabilityUpdateInput = z.infer<typeof ShiftAvailabilityUpdateSchema>;
export type AdminDiscountInput = z.infer<typeof AdminDiscountSchema>;
export type AdminUpdateDiscountInput = z.infer<typeof AdminUpdateDiscountSchema>;
export type CreateExpenseInput = z.input<typeof CreateExpenseSchema>;
export type AdminBulkImportProductItem = z.infer<typeof AdminBulkImportProductItemSchema>;
export type AdminBulkImportProductsInput = z.infer<typeof AdminBulkImportProductsSchema>;
export type AnalyticsFilterQuery = z.input<typeof AnalyticsFilterQuerySchema>;
export type RawExportRow = z.infer<typeof RawExportRowSchema>;
export type RecordReceivablePaymentInput = z.infer<typeof RecordReceivablePaymentSchema>;
export type UpdateDueDateInput = z.infer<typeof UpdateDueDateSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
