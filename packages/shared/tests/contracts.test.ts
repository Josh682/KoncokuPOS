import { describe, it, expect } from 'vitest';
import {
  RupiahCurrencySchema,
  IndonesianPhoneSchema,
  CheckoutRequestSchema,
  CreateTransactionSchema,
  LocalProductSchema,
  PublicReceiptSchema,
  CreateVoidRequestSchema,
  VerifyVoidOtpSchema,
  buildCustomerWhatsAppUrl,
  UsernameSchema,
  CashierPasswordSchema,
  LoginRequestSchema,
  AdminCreateUserSchema,
  AdminUpdateUserSchema,
  AdminUpdateOwnerProfileSchema,
  OwnerPasswordOtpResponseSchema,
  QrisReferenceSchema,
  CustomCartItemInputSchema,
  AdminDiscountSchema,
  CreateExpenseSchema,
  AdminBulkImportProductItemSchema,
  AnalyticsFilterQuerySchema,
} from '../src/contracts';
import { generateUUIDv7 } from '../src/uuidv7';

describe('Shared Zod Contracts & Invariants', () => {
  describe('Hukum 4: Integer Currency Only (Rupiah)', () => {
    it('accepts integer currency amounts', () => {
      expect(RupiahCurrencySchema.parse(25000)).toBe(25000);
      expect(RupiahCurrencySchema.parse(0)).toBe(0);
      expect(RupiahCurrencySchema.parse(1000000)).toBe(1000000);
    });

    it('rejects floating-point and decimal amounts', () => {
      expect(() => RupiahCurrencySchema.parse(25000.5)).toThrow();
      expect(() => RupiahCurrencySchema.parse(10.99)).toThrow();
      expect(() => RupiahCurrencySchema.parse(0.01)).toThrow();
    });

    it('rejects negative amounts', () => {
      expect(() => RupiahCurrencySchema.parse(-1000)).toThrow();
    });
  });

  describe('Normalisasi Nomor WhatsApp Indonesia', () => {
    it('converts 08xx to 628xx format accurately', () => {
      expect(IndonesianPhoneSchema.parse('081234567890')).toBe('6281234567890');
      expect(IndonesianPhoneSchema.parse('085712345678')).toBe('6285712345678');
    });

    it('converts 8xx to 628xx format accurately', () => {
      expect(IndonesianPhoneSchema.parse('81234567890')).toBe('6281234567890');
    });

    it('accepts already standard 628xx format', () => {
      expect(IndonesianPhoneSchema.parse('6281234567890')).toBe('6281234567890');
    });

    it('strips dashes and whitespaces correctly', () => {
      expect(IndonesianPhoneSchema.parse(' 0812-3456-7890 ')).toBe('6281234567890');
      expect(IndonesianPhoneSchema.parse('+62 812 3456 7890')).toBe('6281234567890');
    });

    it('rejects invalid or non-Indonesian mobile formats', () => {
      expect(() => IndonesianPhoneSchema.parse('07123456')).toThrow();
      expect(() => IndonesianPhoneSchema.parse('12345')).toThrow();
      expect(() => IndonesianPhoneSchema.parse('not-a-number')).toThrow();
      expect(() => IndonesianPhoneSchema.parse('6281')).toThrow(); // too short
    });
  });

  describe('Hukum 6: Idempotent Mutations & CheckoutRequestSchema', () => {
    const validUUIDv7 = generateUUIDv7();
    const productId1 = generateUUIDv7();
    const productId2 = generateUUIDv7();

    it('accepts valid checkout request with UUIDv7 idempotency_key', () => {
      const payload = {
        idempotency_key: validUUIDv7,
        payment_method: 'CASH',
        cash_received: 50000,
        customer: {
          phone: '081234567890',
          name: 'Pelanggan Setia',
        },
        items: [
          { product_id: productId1, qty: 2 },
          { product_id: productId2, qty: 15.5 }, // gramasi desimal diizinkan
        ],
      };

      const parsed = CheckoutRequestSchema.parse(payload);
      expect(parsed.idempotency_key).toBe(validUUIDv7);
      expect(parsed.customer?.phone).toBe('6281234567890');
      expect(parsed.items[1]?.qty).toBe(15.5);
    });

    it('accepts customer with mandatory name and optional omitted/empty/null phone', () => {
      const payload = {
        idempotency_key: validUUIDv7,
        payment_method: 'QRIS',
        payment_reference: '1234',
        customer: {
          name: 'Dina Walk-in',
        },
        items: [{ product_id: productId1, qty: 1 }],
      };

      const parsed = CheckoutRequestSchema.parse(payload);
      expect(parsed.customer?.name).toBe('Dina Walk-in');
      expect(parsed.customer?.phone).toBeUndefined();

      const withEmptyPhone = CheckoutRequestSchema.parse({
        ...payload,
        customer: { name: 'Jojo', phone: '' },
      });
      expect(withEmptyPhone.customer?.name).toBe('Jojo');
      expect(withEmptyPhone.customer?.phone).toBeUndefined();

      const withNullPhone = CheckoutRequestSchema.parse({
        ...payload,
        customer: { name: 'Jojo', phone: null },
      });
      expect(withNullPhone.customer?.name).toBe('Jojo');
      expect(withNullPhone.customer?.phone).toBeUndefined();
    });

    it('CreateTransactionSchema and CheckoutRequestSchema are interchangeable', () => {
      expect(CreateTransactionSchema).toBe(CheckoutRequestSchema);
    });

    it('rejects invalid or non-UUIDv7 idempotency_key (e.g. UUIDv4)', () => {
      const v4Id = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
      const payload = {
        idempotency_key: v4Id,
        payment_method: 'QRIS',
        payment_reference: '1234',
        items: [{ product_id: productId1, qty: 1 }],
      };

      expect(() => CheckoutRequestSchema.parse(payload)).toThrow(/UUIDv7/);
    });

    it('rejects empty items list', () => {
      const payload = {
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '1234',
        items: [],
      };

      expect(() => CheckoutRequestSchema.parse(payload)).toThrow();
    });

    it('rejects non-positive qty (0 or negative)', () => {
      const payload = {
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '1234',
        items: [{ product_id: productId1, qty: 0 }],
      };

      expect(() => CheckoutRequestSchema.parse(payload)).toThrow();
    });

    it('requires exact 4-digit payment_reference when payment_method is QRIS', () => {
      expect(() =>
        CheckoutRequestSchema.parse({
          idempotency_key: generateUUIDv7(),
          payment_method: 'QRIS',
          items: [{ product_id: productId1, qty: 1 }],
        })
      ).toThrow(/4 digit/);

      expect(() =>
        CheckoutRequestSchema.parse({
          idempotency_key: generateUUIDv7(),
          payment_method: 'QRIS',
          payment_reference: '12AB',
          items: [{ product_id: productId1, qty: 1 }],
        })
      ).toThrow(/4 digit/);

      const ok = CheckoutRequestSchema.parse({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '9876',
        items: [
          {
            is_custom_item: true,
            custom_name: 'Kopi Spesial Request',
            custom_price: 35000,
            qty: 1,
          },
        ],
      });
      expect(ok.payment_reference).toBe('9876');
      expect(ok.items).toHaveLength(1);
    });

    it('rejects decimal cash_received for CASH payment', () => {
      const payload = {
        idempotency_key: generateUUIDv7(),
        payment_method: 'CASH',
        cash_received: 50000.5,
        items: [{ product_id: productId1, qty: 1 }],
      };

      expect(() => CheckoutRequestSchema.parse(payload)).toThrow();
    });

    it('requires cash_received when payment_method is CASH', () => {
      const payload = {
        idempotency_key: generateUUIDv7(),
        payment_method: 'CASH',
        items: [{ product_id: productId1, qty: 1 }],
      };

      expect(() => CheckoutRequestSchema.parse(payload)).toThrow();
    });
  });

  describe('Zero-Trust / No HPP Leak (LocalProduct & PublicReceipt)', () => {
    it('LocalProductSchema validates cashier products and rejects decimal price', () => {
      const product = {
        id: generateUUIDv7(),
        sku: 'COF-LAT-01',
        name: 'Caffe Latte',
        category: 'COFFEE',
        inventory_type: 'AVAILABILITY_ONLY',
        sell_price: 28000,
        stock_qty: 0,
        unit: 'cup',
        is_available: 1,
        image_url: null,
        version: 1,
      };

      const parsed = LocalProductSchema.parse(product);
      expect(parsed.sell_price).toBe(28000);
      // cost_price is not in LocalProductSchema
      expect('cost_price' in parsed).toBe(false);

      // Decimal price rejected
      expect(() =>
        LocalProductSchema.parse({
          ...product,
          sell_price: 28000.75,
        })
      ).toThrow();
    });

    it('PublicReceiptSchema validates receipt data without leaking HPP', () => {
      const receipt = {
        invoice_number: 'KCK-261109-0001',
        created_at: 1731110400000,
        status: 'COMPLETED',
        payment_method: 'QRIS',
        total_amount: 56000,
        cash_received: null,
        change_amount: null,
        customer_name_snapshot: 'Budi',
        customer_phone_snapshot: '6281234567890',
        items: [
          {
            product_id: generateUUIDv7(),
            product_name_snapshot: 'Caffe Latte',
            category_snapshot: 'COFFEE',
            qty: 2,
            sell_price_snapshot: 28000,
            subtotal: 56000,
          },
        ],
      };

      const parsed = PublicReceiptSchema.parse(receipt);
      expect(parsed.total_amount).toBe(56000);
      expect('total_cost_amount' in parsed).toBe(false);
      expect('cost_price_snapshot' in parsed.items[0]!).toBe(false);
    });
  });

  describe('Void Request Schemas', () => {
    it('CreateVoidRequestSchema validates reason length (min 5 chars)', () => {
      const valid = {
        transaction_id: generateUUIDv7(),
        reason: 'Salah pesanan kopi pelanggan',
      };
      expect(CreateVoidRequestSchema.parse(valid).reason).toBe('Salah pesanan kopi pelanggan');

      const tooShort = {
        transaction_id: generateUUIDv7(),
        reason: 'Bad',
      };
      expect(() => CreateVoidRequestSchema.parse(tooShort)).toThrow();
    });

    it('VerifyVoidOtpSchema requires 6-digit numeric OTP', () => {
      const valid = {
        void_request_id: generateUUIDv7(),
        otp_code: '123456',
      };
      expect(VerifyVoidOtpSchema.parse(valid).otp_code).toBe('123456');

      expect(() =>
        VerifyVoidOtpSchema.parse({
          void_request_id: generateUUIDv7(),
          otp_code: '12345', // 5 digits
        })
      ).toThrow();

      expect(() =>
        VerifyVoidOtpSchema.parse({
          void_request_id: generateUUIDv7(),
          otp_code: 'abcdef', // letters
        })
      ).toThrow();
    });

    it('buildCustomerWhatsAppUrl formats template message and wa.me deep-link properly', () => {
      const url = buildCustomerWhatsAppUrl({
        phone: '081234567890',
        customerName: 'Budi Hartono',
        invoiceNumber: 'KCK-261109-0001',
        totalAmount: 45000,
      });

      expect(url).toContain('https://wa.me/6281234567890?text=');
      expect(url).toContain(encodeURIComponent('Budi Hartono'));
      expect(url).toContain(encodeURIComponent('KCK-261109-0001'));
      expect(url).toContain(encodeURIComponent('Rp 45.000'));
      expect(url).toContain(encodeURIComponent('https://pos.koncoku.com/r/KCK-261109-0001'));
    });
  });

  describe('Stage 7 — v2 Contracts (Username/Password, Cashier 4-Digit, Membership, Discounts, Expenses, Analytics)', () => {
    it('validates UsernameSchema normalization and rejects invalid characters', () => {
      expect(UsernameSchema.parse('  Kasir.Budi_01  ')).toBe('kasir.budi_01');
      expect(() => UsernameSchema.parse('ab')).toThrow(); // < 3 chars
      expect(() => UsernameSchema.parse('kasir budi')).toThrow(); // space not allowed
    });

    it('enforces 4-digit numeric password for cashier CRUD and accepts login payloads', () => {
      expect(CashierPasswordSchema.parse('1234')).toBe('1234');
      expect(() => CashierPasswordSchema.parse('123')).toThrow();
      expect(() => CashierPasswordSchema.parse('12345')).toThrow();
      expect(() => CashierPasswordSchema.parse('abcd')).toThrow();

      expect(LoginRequestSchema.parse({ username: 'Kasir', password: '1234' })).toEqual({
        username: 'kasir',
        password: '1234',
      });
      expect(() => LoginRequestSchema.parse({ username: 'kasir', password: '12' })).toThrow();

      expect(
        AdminCreateUserSchema.parse({ username: 'budi.kasir', password: '4321', name: 'Budi' })
      ).toEqual({
        username: 'budi.kasir',
        password: '4321',
        name: 'Budi',
      });
      expect(() =>
        AdminCreateUserSchema.parse({ username: 'budi', password: 'password123', name: 'Budi' })
      ).toThrow();
      expect(() => AdminUpdateUserSchema.parse({})).toThrow();
    });

    it('validates QrisReferenceSchema and CustomCartItemInputSchema', () => {
      expect(QrisReferenceSchema.parse('4829')).toBe('4829');
      expect(() => QrisReferenceSchema.parse('482')).toThrow();
      expect(() => QrisReferenceSchema.parse('48a9')).toThrow();

      expect(
        CustomCartItemInputSchema.parse({
          is_custom_item: true,
          custom_name: 'Kue Ulang Tahun Custom',
          custom_price: 150000,
          qty: 1,
        }).custom_price
      ).toBe(150000);
      expect(() =>
        CustomCartItemInputSchema.parse({
          is_custom_item: true,
          custom_name: 'Gratis',
          custom_price: 0,
          qty: 1,
        })
      ).toThrow();
    });

    it('enforces cross-field rules on AdminDiscountSchema', () => {
      const now = 1731600000000;
      expect(
        AdminDiscountSchema.parse({
          name: 'Diskon Latte',
          scope: 'PRODUCT',
          product_id: generateUUIDv7(),
          discount_type: 'PERCENTAGE',
          discount_value: 20,
          start_at: now,
          end_at: now + 86400000,
        }).is_active
      ).toBe(1);

      // PRODUCT without product_id
      expect(() =>
        AdminDiscountSchema.parse({
          name: 'Bad Product Discount',
          scope: 'PRODUCT',
          discount_type: 'FIXED',
          discount_value: 5000,
          start_at: now,
          end_at: now + 1000,
        })
      ).toThrow();

      // CART with product_id
      expect(() =>
        AdminDiscountSchema.parse({
          name: 'Bad Cart Discount',
          scope: 'CART',
          product_id: generateUUIDv7(),
          discount_type: 'FIXED',
          discount_value: 5000,
          start_at: now,
          end_at: now + 1000,
        })
      ).toThrow();

      // PERCENTAGE > 100
      expect(() =>
        AdminDiscountSchema.parse({
          name: 'Over 100',
          scope: 'CART',
          discount_type: 'PERCENTAGE',
          discount_value: 150,
          start_at: now,
          end_at: now + 1000,
        })
      ).toThrow();

      // end_at <= start_at
      expect(() =>
        AdminDiscountSchema.parse({
          name: 'Invalid Period',
          scope: 'CART',
          discount_type: 'FIXED',
          discount_value: 5000,
          start_at: now,
          end_at: now,
        })
      ).toThrow();
    });

    it('validates CreateExpenseSchema, AdminBulkImportProductItemSchema, and AnalyticsFilterQuerySchema defaults', () => {
      const exp = CreateExpenseSchema.parse({
        idempotency_key: generateUUIDv7(),
        description: 'Beli es batu kristal 2 karung',
        amount: 30000,
      });
      expect(exp.category).toBe('OPERATIONAL');
      expect(exp.payment_method).toBe('CASH');

      const imported = AdminBulkImportProductItemSchema.parse({
        sku: 'RBN-001',
        name: 'Arabica Kerinci 1kg',
        category: 'ROASTED_BEANS',
        inventory_type: 'TRACKED_STOCK',
        cost_price: 160000,
        sell_price: 240000,
      });
      expect(imported.sell_price).toBe(240000);
      expect(imported.image_url).toBeUndefined();

      const importedWithImage = AdminBulkImportProductItemSchema.parse({
        sku: 'RBN-003',
        name: 'Arabica Gayo With Photo',
        category: 'ROASTED_BEANS',
        inventory_type: 'TRACKED_STOCK',
        cost_price: 150000,
        sell_price: 230000,
        image_url: '/api/admin/images/products/01931000-test.webp',
      });
      expect(importedWithImage.image_url).toBe('/api/admin/images/products/01931000-test.webp');

      expect(() =>
        AdminBulkImportProductItemSchema.parse({
          sku: 'RBN-004',
          name: 'Empty Image String',
          category: 'ROASTED_BEANS',
          inventory_type: 'TRACKED_STOCK',
          cost_price: 150000,
          sell_price: 230000,
          image_url: '   ',
        })
      ).toThrow();

      expect(() =>
        AdminBulkImportProductItemSchema.parse({
          sku: 'RBN-002',
          name: 'Tanpa Harga Jual',
          category: 'ROASTED_BEANS',
          inventory_type: 'TRACKED_STOCK',
          cost_price: 160000,
        })
      ).toThrow();

      expect(AnalyticsFilterQuerySchema.parse({})).toEqual({
        period: 'WEEKLY',
        category: 'ALL',
        product_id: 'ALL',
        payment_method: 'ALL',
      });
    });

    it('applies defaults for order_type and customer.membership_type on CreateTransactionSchema', () => {
      const parsed = CheckoutRequestSchema.parse({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '4321',
        customer: { name: 'Toko Kopi Sebelah', phone: '081234567890' },
        items: [{ product_id: generateUUIDv7(), qty: 1 }],
      });
      expect(parsed.order_type).toBe('DINE_IN');
      expect(parsed.customer?.membership_type).toBe('KONCO');
    });

    it('requires 4-digit QRIS reference on TEMPO with non-zero QRIS DP but skips when DP is 0', () => {
      expect(() =>
        CheckoutRequestSchema.parse({
          idempotency_key: generateUUIDv7(),
          payment_method: 'QRIS',
          is_tempo: true,
          due_date: '2026-12-31',
          down_payment_amount: 10000,
          customer: { name: 'Kompeni Mitra', membership_type: 'KOMPENI' },
          items: [{ product_id: generateUUIDv7(), qty: 1 }],
        })
      ).toThrow(/4 digit/i);

      const withRef = CheckoutRequestSchema.parse({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        payment_reference: '0987',
        is_tempo: true,
        due_date: '2026-12-31',
        down_payment_amount: 10000,
        customer: { name: 'Kompeni Mitra', membership_type: 'KOMPENI' },
        items: [{ product_id: generateUUIDv7(), qty: 1 }],
      });
      expect(withRef.payment_reference).toBe('0987');

      const zeroDp = CheckoutRequestSchema.parse({
        idempotency_key: generateUUIDv7(),
        payment_method: 'QRIS',
        is_tempo: true,
        due_date: '2026-12-31',
        down_payment_amount: 0,
        customer: { name: 'Kompeni Mitra', membership_type: 'KOMPENI' },
        items: [{ product_id: generateUUIDv7(), qty: 1 }],
      });
      expect(zeroDp.down_payment_amount).toBe(0);
    });
  });

  describe('Owner Profile & 6-Digit Telegram OTP Update Contract', () => {
    it('allows updating name/username without OTP while strictly requiring 6-digit OTP when changing password', () => {
      const metadataOnly = AdminUpdateOwnerProfileSchema.parse({
        username: 'owner.baru',
        name: 'Owner Baru',
      });
      expect(metadataOnly.username).toBe('owner.baru');
      expect(metadataOnly.password).toBeUndefined();

      expect(() =>
        AdminUpdateOwnerProfileSchema.parse({
          password: 'newpassword123',
        })
      ).toThrow(/OTP/i);

      expect(() =>
        AdminUpdateOwnerProfileSchema.parse({
          password: 'newpassword123',
          otp_request_id: generateUUIDv7(),
          otp_code: '12AB56',
        })
      ).toThrow(/6 digit/i);

      const withValidOtp = AdminUpdateOwnerProfileSchema.parse({
        username: 'owner.baru',
        password: 'newpassword123',
        otp_request_id: generateUUIDv7(),
        otp_code: '482910',
      });
      expect(withValidOtp.otp_code).toBe('482910');

      const otpResp = OwnerPasswordOtpResponseSchema.parse({
        otpRequestId: generateUUIDv7(),
        expiresAt: Date.now() + 300_000,
      });
      expect(otpResp.otpRequestId).toBeTruthy();
    });
  });
});
