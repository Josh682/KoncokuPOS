import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  AdminAnalyticsResponse,
  AttendanceLogEntity,
  CustomerEntity,
  DiscountEntity,
  ProductEntity,
  PublicUser,
} from '@koncoku/shared';
import { useAuthStore } from '../src/stores/authStore';
import { OwnerDashboardPage } from '../src/pages/OwnerDashboardPage';
import {
  AnalyticsChartsPanel,
  computeNiceAxisScale,
  formatCompactIdr,
} from '../src/components/owner/AnalyticsChartsPanel';
import { CatalogImportModal } from '../src/components/owner/CatalogImportModal';
import { DiscountsTab, DiscountModal } from '../src/components/owner/DiscountsTab';
import { CustomersTab } from '../src/components/owner/CustomersTab';
import {
  CashiersAttendanceTab,
  CashierModal,
} from '../src/components/owner/CashiersAttendanceTab';
import { OwnerProfileTab } from '../src/components/owner/OwnerProfileTab';
import { OwnerPasswordOtpModal } from '../src/components/owner/OwnerPasswordOtpModal';
import { InventoryExpensesSection } from '../src/components/owner/InventoryExpensesSection';
import { RawExportPanel } from '../src/components/owner/RawExportPanel';
import { App } from '../src/App';
import { posRepository } from '../src/services/posRepository';

describe('Stage 5 — Owner Dashboard & Back-Office Page Component Tests', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
    });
    posRepository.setCurrentUser(null);
    posRepository.setAuthToken(null);
  });

  it('renders unified LoginModal when unauthenticated and role guard when logged in as CASHIER', () => {
    const html = renderToStaticMarkup(<OwnerDashboardPage />);

    expect(html).toContain('data-testid="login-modal"');
    expect(html).toContain('data-testid="login-username-input"');
    expect(html).toContain('data-testid="login-password-input"');
    expect(html).toContain('Toko Kopi Koncoku');
    expect(html).not.toContain('Username Owner');
    expect(html).not.toContain('Password Owner');
    expect(html).not.toContain('Buka Dashboard Owner');

    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000002',
        username: 'kasir',
        name: 'Kasir Utama',
        role: 'CASHIER',
      },
      token: 'mock-cashier-token',
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    posRepository.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000002',
      username: 'kasir',
      name: 'Kasir Utama',
      role: 'CASHIER',
    });
    const cashierHtml = renderToStaticMarkup(<OwnerDashboardPage />);
    expect(cashierHtml).toContain('Akses Khusus Owner');
    expect(cashierHtml).toContain('Kembali ke Layar Kasir');
    expect(cashierHtml).not.toContain('data-testid="hero-net-margin-card"');
  });

  it('renders Owner Dashboard with tabs and reports summary when authenticated as OWNER', () => {
    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000001',
        username: 'owner',
        name: 'Owner Koncoku',
        role: 'OWNER',
      },
      token: 'mock-owner-token',
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    posRepository.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000001',
      username: 'owner',
      name: 'Owner Koncoku',
      role: 'OWNER',
    });

    const html = renderToStaticMarkup(<OwnerDashboardPage initialIsOwner={true} />);

    // Header & Tabs (iconless tabs & logo typography without ROLE: prefix)
    expect(html).toContain('Toko Kopi Koncoku');
    expect(html).toContain('Back-Office');
    expect(html).not.toContain('KONCOKU BACK-OFFICE');
    expect(html).toContain('Ringkasan');
    expect(html).toContain('Katalog');
    expect(html).toContain('Restock');
    expect(html).toContain('owner');
    expect(html).toContain('OWNER');
    expect(html).not.toContain('ROLE: OWNER');

    // Tab 1 Default View: Metric cards
    expect(html).toContain('Total Omzet Kotor');
    expect(html).toContain('Total HPP (Modal)');
    expect(html).toContain('Laba Kotor (Margin)');
    expect(html).toContain('Struk Dibatalkan (Void)');

    // Payment methods
    expect(html).toContain('TUNAI (CASH)');
    expect(html).toContain('QRIS');
    expect(html).toContain('TRANSFER BANK');
  });

  it('App component routes /owner and /admin to OwnerDashboardPage (unified login when unauthenticated)', () => {
    const htmlOwner = renderToStaticMarkup(<App initialPath="/owner" />);
    expect(htmlOwner).toContain('data-testid="login-modal"');

    const htmlAdmin = renderToStaticMarkup(<App initialPath="/admin" />);
    expect(htmlAdmin).toContain('data-testid="login-modal"');
  });

  it('Stage 10 — renders all 6 accessible tabs, Stage 8 net metrics, RawExportPanel & AnalyticsChartsPanel on OwnerDashboardPage', () => {
    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000001',
        name: 'Owner Koncoku',
        username: 'owner',
        role: 'OWNER',
        is_active: 1,
        created_at: 1700000000000,
      },
      isAuthenticated: true,
    });

    const html = renderToStaticMarkup(<OwnerDashboardPage initialIsOwner={true} />);

    expect(html).toContain('role="tablist"');
    expect(html).toContain('data-testid="tab-reports-button"');
    expect(html).toContain('data-testid="tab-catalog-button"');
    expect(html).toContain('data-testid="tab-discounts-button"');
    expect(html).toContain('data-testid="tab-customers-button"');
    expect(html).toContain('data-testid="tab-inventory-button"');
    expect(html).toContain('data-testid="tab-cashiers-button"');
    expect(html).toContain('aria-selected="true"');

    expect(html).toContain('Belanja Mendadak (Expenses)');
    expect(html).toContain('Net Margin (Laba Bersih)');
    expect(html).toContain('data-testid="hero-net-margin-card"');
    expect(html).toContain('data-testid="profit-waterfall-equation"');
    expect(html).toContain('data-testid="void-audit-badge"');
    expect(html).toContain('data-testid="global-preset-WEEKLY"');
    expect(html).toContain('data-testid="payment-filter-QRIS"');
    expect(html).toContain('data-testid="export-raw-excel-button"');
    expect(html).toContain('data-testid="analytics-charts-section"');
  });

  it('Stage 10 — AnalyticsChartsPanel renders Mingguan default, Category/Item filters, Top-5+Lainnya Donut, and clean Y-axis scale', () => {
    const sampleProducts: ProductEntity[] = [
      {
        id: 'prod-1',
        sku: 'COF-LAT-01',
        name: 'Cafe Latte',
        category: 'COFFEE',
        inventory_type: 'AVAILABILITY_ONLY',
        sell_price: 25000,
        cost_price: 9000,
        stock_qty: 0,
        unit: 'cup',
        is_available: 1,
        image_url: null,
        version: 1,
        updated_at: 1700000000000,
      },
    ];
    const sampleAnalytics: AdminAnalyticsResponse = {
      filters: { period: 'WEEKLY', category: 'ALL', product_id: 'ALL' },
      axes: { x_unit: 'DAY', y_unit: 'IDR' },
      period_range: { from: 1762819200000, to: 1763423999999 },
      pie_chart: [
        {
          key: 'prod-1',
          product_id: 'prod-1',
          sku: 'COF-LAT-01',
          item_name: 'Cafe Latte',
          category: 'COFFEE',
          total_qty: 10,
          sales_amount: 250000,
          percentage: 100,
        },
      ],
      expenses_pie_chart: [
        {
          key: 'SUPPLIES:es batu kristal',
          description: 'Es Batu Kristal',
          category: 'SUPPLIES',
          count: 2,
          total_amount: 20000,
          percentage: 100,
        },
      ],
      line_chart: [
        {
          bucket_key: '2026-11-14',
          label: '14 Nov',
          start_at: 1763078400000,
          end_at: 1763164799999,
          omzet: 250000,
          expenses: 110000,
          net_margin: 140000,
        },
      ],
      totals: {
        omzet: 250000,
        cogs: 90000,
        operational_expenses: 20000,
        expenses: 110000,
        net_margin: 140000,
      },
    };

    const html = renderToStaticMarkup(
      <AnalyticsChartsPanel
        analytics={sampleAnalytics}
        filters={{ period: 'WEEKLY', category: 'ALL', product_id: 'ALL' }}
        products={sampleProducts}
        isLoading={false}
        error={null}
        onChangeFilters={() => undefined}
      />
    );

    expect(html).toContain('data-testid="analytics-period-WEEKLY"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Mingguan');
    expect(html).toContain('data-testid="analytics-category-select"');
    expect(html).toContain('data-testid="analytics-item-select"');
    expect(html).toContain('data-testid="analytics-pie-card"');
    expect(html).toContain('Komposisi Penjualan per Item');
    expect(html).toContain('data-testid="analytics-expense-pie-card"');
    expect(html).toContain('Komposisi Pengeluaran Belanja Dadakan');
    expect(html).toContain('data-testid="analytics-expense-search-input"');
    expect(html).toContain('data-testid="analytics-expense-category-select"');
    expect(html).toContain('Operasional Toko');
    expect(html).toContain('Bahan Baku &amp; Stok');
    expect(html).toContain('Keperluan Lainnya');
    expect(html).toContain('Es Batu Kristal');
    expect(html).toContain('20.000');
    expect(html).toContain('data-testid="analytics-line-card"');
    expect(html).toContain('Tren Omzet, Pengeluaran &amp; Laba Bersih');
    expect(html).toContain('Omzet');
    expect(html).toContain('Pengeluaran');
    expect(html).toContain('Net Margin');
    expect(html).toContain('250.000');
    expect(html).not.toContain('Omzet Periode');
    expect(html).not.toContain('Net Margin Periode');
  });

  it('Back-Office UX — groups >5 donut items into Top 5 + Lainnya with expand toggle and computes clean human-readable Y-axis ticks', () => {
    const sevenItems = Array.from({ length: 7 }, (_, i) => ({
      key: `prod-${i + 1}`,
      product_id: `prod-${i + 1}`,
      sku: `SKU-0${i + 1}`,
      item_name: `Menu Kopi ${i + 1}`,
      category: 'COFFEE',
      total_qty: 10 - i,
      sales_amount: (10 - i) * 25000,
      percentage: i === 0 ? 25 : 12.5,
    }));

    const analyticsWithManyItems: AdminAnalyticsResponse = {
      filters: { period: 'WEEKLY', category: 'ALL', product_id: 'ALL' },
      axes: { x_unit: 'DAY', y_unit: 'IDR' },
      period_range: { from: 1762819200000, to: 1763423999999 },
      pie_chart: sevenItems,
      expenses_pie_chart: [],
      line_chart: [
        {
          bucket_key: '2026-11-18',
          label: '18 Nov',
          start_at: 1763424000000,
          end_at: 1763510399999,
          omzet: 1_899_000,
          expenses: 650_000,
          net_margin: 1_249_000,
        },
      ],
      totals: {
        omzet: 1_899_000,
        cogs: 550_000,
        operational_expenses: 100_000,
        expenses: 650_000,
        net_margin: 1_249_000,
      },
    };

    const html = renderToStaticMarkup(
      <AnalyticsChartsPanel
        analytics={analyticsWithManyItems}
        filters={{ period: 'WEEKLY', category: 'ALL', product_id: 'ALL' }}
        products={[]}
        isLoading={false}
        error={null}
        onChangeFilters={() => undefined}
        paymentMethod="QRIS"
        dateRangeLabel="2026-11-13 s/d 2026-11-19"
      />
    );

    expect(html).toContain('Lainnya');
    expect(html).toContain('Lihat semua 7 item');
    expect(html).toContain('data-testid="analytics-pie-card-expand-toggle"');
    expect(html).toContain('Metode: QRIS');
    expect(html).not.toContain('Mengikuti periode aktif');

    // Clean Y-axis scale: 1.899.000 -> [2 jt, 1,5 jt, 1 jt, 500 rb, 0]
    const scale = computeNiceAxisScale(0, 1_899_000);
    expect(scale.tickValues).toEqual([2_000_000, 1_500_000, 1_000_000, 500_000, 0]);
    expect(scale.tickValues.map(formatCompactIdr)).toEqual([
      'Rp 2 jt',
      'Rp 1,5 jt',
      'Rp 1 jt',
      'Rp 500 rb',
      'Rp 0',
    ]);
  });

  it('Stage 10 — CatalogImportModal documents 6 mandatory columns including Tipe Inventory & Harga Jual', () => {
    const html = renderToStaticMarkup(
      <CatalogImportModal isOpen={true} onClose={() => undefined} onImported={() => undefined} />
    );

    expect(html).toContain('data-testid="catalog-import-dialog"');
    expect(html).toContain('6 Kolom Wajib File Excel');
    expect(html).toContain('Tipe Inventory');
    expect(html).toContain('Harga Jual');
    expect(html).toContain('Nama File Foto');
    expect(html).toContain('data-testid="menu-photos-file-input"');
    expect(html).toContain('multiple=""');
    expect(html).toContain('data-testid="download-menu-template-button"');
  });

  it('Stage 10 — DiscountsTab renders Per Menu / Per Keranjang & Rupiah / Persen badges', () => {
    const products: ProductEntity[] = [
      {
        id: 'prod-1',
        sku: 'COF-LAT-01',
        name: 'Cafe Latte',
        category: 'COFFEE',
        inventory_type: 'AVAILABILITY_ONLY',
        sell_price: 25000,
        cost_price: 9000,
        stock_qty: 0,
        unit: 'cup',
        is_available: 1,
        image_url: null,
        version: 1,
        updated_at: 1700000000000,
      },
    ];
    const discounts: DiscountEntity[] = [
      {
        id: 'disc-1',
        name: 'Promo Pagi Latte',
        scope: 'PRODUCT',
        product_id: 'prod-1',
        discount_type: 'PERCENTAGE',
        discount_value: 20,
        start_at: 1700000000000,
        end_at: 1900000000000,
        is_active: 1,
        created_at: 1700000000000,
        updated_at: 1700000000000,
      },
      {
        id: 'disc-2',
        name: 'Potongan Keranjang',
        scope: 'CART',
        product_id: null,
        discount_type: 'FIXED',
        discount_value: 5000,
        start_at: 1700000000000,
        end_at: 1900000000000,
        is_active: 1,
        created_at: 1700000000000,
        updated_at: 1700000000000,
      },
    ];

    const html = renderToStaticMarkup(
      <DiscountsTab
        discounts={discounts}
        products={products}
        isLoading={false}
        onRefresh={() => undefined}
      />
    );

    expect(html).toContain('data-testid="owner-discounts-section"');
    expect(html).toContain('data-testid="add-discount-button"');
    expect(html).toContain('PER MENU');
    expect(html).toContain('PER KERANJANG');
    expect(html).toContain('Promo Pagi Latte');
    expect(html).toContain('20%');
    expect(html).toContain('5.000');

    const modalHtml = renderToStaticMarkup(
      <DiscountModal
        isOpen={true}
        editingDiscount={null}
        products={products}
        onClose={() => undefined}
        onSaved={() => undefined}
        repository={posRepository}
      />
    );
    expect(modalHtml).toContain('data-testid="discount-form-dialog"');
    expect(modalHtml).toContain('bg-[#0d4715]');
    expect(modalHtml).toContain('Per Menu');
    expect(modalHtml).toContain('Per Keranjang');
    expect(modalHtml).toContain('Persen');
    expect(modalHtml).toContain('Rupiah');
    expect(modalHtml).not.toContain('(Harga Coret)');
    expect(modalHtml).not.toContain('(Checkout)');
    expect(modalHtml).not.toContain('(WIB)');
    expect(modalHtml).not.toContain('Bilangan bulat');
  });

  it('Stage 10 — CustomersTab renders 2 membership tables (Konco & Kompeni) sorted total_spent DESC with aria-sort', () => {
    const konco: CustomerEntity[] = [
      {
        id: 'cust-konco-1',
        name: 'Budi Konco',
        phone: '6281234567890',
        membership_type: 'KONCO',
        visit_count: 5,
        total_spent: 150000,
        last_visit_at: 1700000000000,
        created_at: 1700000000000,
      },
      {
        id: 'cust-konco-2',
        name: 'Ani Konco',
        phone: '6281111111111',
        membership_type: 'KONCO',
        visit_count: 9,
        total_spent: 450000,
        last_visit_at: 1700000005000,
        created_at: 1700000000000,
      },
    ];
    const kompeni: CustomerEntity[] = [
      {
        id: 'cust-komp-1',
        name: 'Roastery Mitra',
        phone: '6289876543210',
        membership_type: 'KOMPENI',
        visit_count: 3,
        total_spent: 2500000,
        last_visit_at: 1700000000000,
        created_at: 1700000000000,
      },
    ];

    const html = renderToStaticMarkup(
      <CustomersTab konco={konco} kompeni={kompeni} isLoading={false} onRefresh={() => undefined} />
    );

    expect(html).toContain('Tabel Membership Konco');
    expect(html).toContain('Tabel Membership Kompeni');
    expect(html).toContain('bg-[#ed7a32]');
    expect(html).toContain('bg-[#5C3D28]');
    expect(html).not.toContain('(diurutkan');
    expect(html).not.toContain('(urutan');
    expect(html).not.toContain('>KONCO<');
    expect(html).not.toContain('>KOMPENI<');
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('Budi Konco');
    expect(html).toContain('Ani Konco');
    expect(html.indexOf('Ani Konco')).toBeLessThan(html.indexOf('Budi Konco'));
    expect(html).toContain('Roastery Mitra');
    expect(html).toContain('2.500.000');
  });

  it('Stage 10 — CashiersAttendanceTab & CashierModal use password/text + inputMode=numeric PIN field and render attendance logs', () => {
    const users: PublicUser[] = [
      {
        id: 'kasir-1',
        username: 'kasir_pagi',
        name: 'Sari Kasir',
        role: 'CASHIER',
        is_active: 1,
        created_at: 1700000000000,
        last_login_at: 1763100000000,
      },
    ];
    const logs: AttendanceLogEntity[] = [
      {
        id: 'att-1',
        user_id: 'kasir-1',
        username_snapshot: 'kasir_pagi',
        name_snapshot: 'Sari Kasir',
        login_at: 1763100000000,
        logout_at: 1763114400000,
      },
      {
        id: 'att-2',
        user_id: 'kasir-1',
        username_snapshot: 'kasir_pagi',
        name_snapshot: 'Sari Kasir',
        login_at: 1763180000000,
        logout_at: null,
      },
    ];

    const html = renderToStaticMarkup(
      <CashiersAttendanceTab
        users={users}
        attendanceLogs={logs}
        isLoading={false}
        onRefreshUsers={() => undefined}
        onFilterAttendance={() => undefined}
      />
    );

    expect(html).toContain('data-testid="owner-cashiers-section"');
    expect(html).toContain('data-testid="add-cashier-button"');
    expect(html).toContain('Waktu Login (WIB)');
    expect(html).toContain('Waktu Logout (WIB)');
    expect(html).toContain('Belum Logout');
    expect(html).toContain('Sari Kasir');
    expect(html).toContain('kasir_pagi');

    const modalHtml = renderToStaticMarkup(
      <CashierModal
        isOpen={true}
        editingUser={null}
        onClose={() => undefined}
        onSaved={() => undefined}
        repository={posRepository}
      />
    );
    expect(modalHtml).toContain('data-testid="cashier-form-dialog"');
    expect(modalHtml).toContain('data-testid="cashier-password-input"');
    expect(modalHtml).toContain('type="password"');
    expect(modalHtml).toContain('inputMode="numeric"');
    expect(modalHtml).toContain('maxLength="4"');
    expect(modalHtml).toContain('aria-pressed="false"');
  });

  it('Stage 10 — InventoryExpensesSection & RawExportPanel render cleanly for Inventory sub-panel and Reports export', () => {
    const expensesHtml = renderToStaticMarkup(<InventoryExpensesSection />);
    expect(expensesHtml).toContain('data-testid="owner-inventory-expenses-subpanel"');
    expect(expensesHtml).toContain('data-testid="owner-expense-description-input"');
    expect(expensesHtml).toContain('data-testid="owner-expense-amount-input"');
    expect(expensesHtml).toContain('data-testid="owner-submit-expense-button"');

    const exportHtml = renderToStaticMarkup(
      <RawExportPanel fromDate="2026-11-01" toDate="2026-11-15" />
    );
    expect(exportHtml).toContain('data-testid="export-raw-excel-button"');
  });

  it('renders Profil Owner tab and OwnerProfileTab read & update self-profile form', () => {
    posRepository.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000001',
      name: 'Owner Koncoku',
      username: 'owner',
      role: 'OWNER',
    });
    const dashboardHtml = renderToStaticMarkup(<OwnerDashboardPage initialIsOwner={true} />);
    expect(dashboardHtml).toContain('data-testid="tab-profile-button"');
    expect(dashboardHtml).toContain('Profil Owner');

    const profileHtml = renderToStaticMarkup(
      <OwnerProfileTab
        initialProfile={{
          id: '01931000-0000-7000-8000-000000000001',
          username: 'owner',
          name: 'Owner Koncoku',
          role: 'OWNER',
          is_active: 1,
          created_at: 1700000000000,
        }}
      />
    );
    expect(profileHtml).toContain('data-testid="owner-profile-section"');
    expect(profileHtml).toContain('data-testid="owner-profile-name-input"');
    expect(profileHtml).toContain('data-testid="owner-profile-username-input"');
    expect(profileHtml).toContain('data-testid="owner-profile-password-input"');
    expect(profileHtml).toContain('data-testid="owner-profile-save-button"');
    expect(profileHtml).toContain('Telegram Owner');
    expect(profileHtml).not.toContain('data-testid="add-owner-button"');

    const otpModalHtml = renderToStaticMarkup(
      <OwnerPasswordOtpModal
        isOpen={true}
        otpRequestId="otp-req-1"
        expiresAt={Date.now() + 290_000}
        isSubmitting={false}
        isResending={false}
        error={null}
        onClose={() => undefined}
        onResendOtp={() => undefined}
        onVerifyAndSave={() => undefined}
      />
    );
    expect(otpModalHtml).toContain('data-testid="owner-password-otp-modal"');
    expect(otpModalHtml).toContain('data-testid="owner-password-otp-countdown"');
    expect(otpModalHtml).toContain('data-testid="owner-password-otp-input"');
    expect(otpModalHtml).toContain('maxLength="6"');
    expect(otpModalHtml).toContain('data-testid="owner-password-verify-otp-button"');
    expect(otpModalHtml).toContain('data-testid="owner-password-resend-otp-button"');

    const expiredModalHtml = renderToStaticMarkup(
      <OwnerPasswordOtpModal
        isOpen={true}
        otpRequestId="otp-req-expired"
        expiresAt={Date.now() - 1000}
        isSubmitting={false}
        isResending={false}
        error="Kode OTP kedaluwarsa"
        onClose={() => undefined}
        onResendOtp={() => undefined}
        onVerifyAndSave={() => undefined}
      />
    );
    expect(expiredModalHtml).toContain('data-testid="owner-password-otp-expired-alert"');
    expect(expiredModalHtml).toContain('data-testid="owner-password-otp-error"');
  });
});
