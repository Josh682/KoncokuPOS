import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrderHistoryPage } from '../src/pages/OrderHistoryPage';
import { WaitingVoidApprovalModal } from '../src/components/pos/WaitingVoidApprovalModal';
import { App } from '../src/App';
import { useAuthStore } from '../src/stores/authStore';
import { posRepository } from '../src/services/posRepository';
import { formatOrderDuration, calculateOrderDurationMinutes } from '@koncoku/shared';

describe('OrderHistoryPage (Kitchen Queue & Main Audit Log Tests)', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000002',
        name: 'Kasir Utama',
        role: 'CASHIER',
      },
      token: 'mock-token',
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    posRepository.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000002',
      name: 'Kasir Utama',
      role: 'CASHIER',
    });
  });

  it('renders navbar, active processing queue section, and main completed audit log section', () => {
    const html = renderToStaticMarkup(<OrderHistoryPage />);

    expect(html).toContain('Toko Kopi Koncoku');
    expect(html).toContain('Riwayat &amp; Antrean Pesanan');
    expect(html).not.toContain('ROLE:');
    expect(html).toContain('data-testid="refresh-history-button"');
    expect(html).not.toContain('🔄');
    expect(html).not.toContain('<span>Perbarui</span>');
    expect(html).toContain('data-testid="history-to-receivables-button"');
    expect(html).toContain('data-testid="history-current-button"');
    expect(html).toContain('<span>Piutang</span>');
    expect(html).toContain('<span>Riwayat &amp; Antrean</span>');
    expect(html).toContain('Kembali ke Layar Kasir');
    expect(html).toContain('active-processing-orders-section');
    expect(html).toContain('Antrean Pesanan Sedang Diproses');
    expect(html).toContain('main-completed-audit-log-section');
    expect(html).toContain('Log Riwayat Transaksi Utama (Audit Harian &amp; Bulanan)');
    expect(html).toContain('Durasi Pemenuhan');
    expect(html).toContain('Status Pesanan');
  });

  it('navigates to OrderHistoryPage via /history and /orders routes in App component', () => {
    const historyHtml = renderToStaticMarkup(<App initialPath="/history" />);
    expect(historyHtml).toContain('Riwayat &amp; Antrean Pesanan');

    const ordersHtml = renderToStaticMarkup(<App initialPath="/orders" />);
    expect(ordersHtml).toContain('Riwayat &amp; Antrean Pesanan');
  });

  it('calculates order lead time duration correctly in minutes', () => {
    const now = Date.now();
    const fourMinutesAgo = now - 4 * 60000;
    const thirtySecondsAgo = now - 30000;

    expect(calculateOrderDurationMinutes(fourMinutesAgo, now)).toBe(4);
    expect(formatOrderDuration(fourMinutesAgo, now)).toBe('4 menit');
    expect(formatOrderDuration(thirtySecondsAgo, now)).toBe('< 1 menit');
    expect(formatOrderDuration(now, null)).toBe('Sedang diproses');
  });

  it('renders Kembali ke Halaman Owner button when logged in as OWNER on OrderHistoryPage and PosPage', () => {
    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000001',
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
      name: 'Owner Koncoku',
      role: 'OWNER',
    });

    const historyHtml = renderToStaticMarkup(<OrderHistoryPage />);
    expect(historyHtml).not.toContain('Kembali ke Halaman Owner');
    expect(historyHtml).not.toContain('data-testid="history-back-to-owner-button"');

    const posHtml = renderToStaticMarkup(<App initialPath="/" />);
    expect(posHtml).toContain('Kembali ke Halaman Owner');
    expect(posHtml).toContain('data-testid="back-to-owner-button"');
    expect(posHtml).not.toContain('Mode Owner Aktif:');
    expect(posHtml).not.toContain('data-testid="owner-mode-banner"');
  });

  it('renders customer name only (without KCK invoice code) and enlarged menu names on active order cards', () => {
    const activeTxId = '01931000-0000-7000-8000-000000000099';
    const html = renderToStaticMarkup(
      <OrderHistoryPage
        initialTransactions={[
          {
            id: activeTxId,
            invoice_number: 'KCK-261109-0011',
            created_at: Date.now() - 120000,
            status: 'COMPLETED',
            order_status: 'PROCESSING',
            order_completed_at: null,
            payment_method: 'QRIS',
            total_amount: 84000,
            customer_name_snapshot: 'Nadia Kusuma',
            customer_phone_snapshot: null,
            cashier_name: 'Kasir Utama',
            items_count: 2,
            items_summary: '1.0x Earl Grey Artisan Tea • 2.0x Japanese Iced Drip',
          },
        ]}
      />
    );

    const activeSectionStart = html.indexOf('data-testid="active-processing-orders-section"');
    const mainLogStart = html.indexOf('data-testid="main-completed-audit-log-section"');
    expect(activeSectionStart).toBeGreaterThan(-1);
    expect(mainLogStart).toBeGreaterThan(activeSectionStart);

    const activeQueueHtml = html.slice(activeSectionStart, mainLogStart);

    // Must display customer name prominently and NOT show KCK- invoice code
    expect(activeQueueHtml).toContain('Nadia Kusuma');
    expect(activeQueueHtml).not.toContain('KCK-261109-0011');

    // Must render enlarged bold menu names and normalized 1x / 2x quantities
    expect(activeQueueHtml).toContain('text-base font-bold text-stone-900');
    expect(activeQueueHtml).toContain('1x Earl Grey Artisan Tea');
    expect(activeQueueHtml).toContain('2x Japanese Iced Drip');
    expect(activeQueueHtml).not.toContain('1.0x ');
    expect(activeQueueHtml).not.toContain('2.0x ');
  });

  it('renders VOID_PENDING status badge and OTP action without allowing duplicate Void clicks', () => {
    const pendingId = '01931000-0000-7000-8000-000000000188';
    const html = renderToStaticMarkup(
      <OrderHistoryPage
        initialTransactions={[
          {
            id: pendingId,
            invoice_number: 'KCK-261109-0088',
            created_at: Date.now() - 60_000,
            status: 'VOID_PENDING',
            order_status: 'COMPLETED',
            order_completed_at: Date.now() - 30_000,
            payment_method: 'QRIS',
            total_amount: 45000,
            cashier_name: 'Kasir Utama',
            items_count: 1,
            items_summary: '1.0x Cafe Latte',
            active_void_request_id: '01931000-0000-7000-8000-000000000999',
            void_expires_at: Date.now() + 240_000,
          },
        ]}
      />
    );

    expect(html).toContain(`data-testid="status-badge-void-pending-${pendingId}"`);
    expect(html).toContain('Menunggu Void');
    expect(html).toContain('data-testid="check-pending-void-btn-KCK-261109-0088"');
    expect(html).toContain('Cek / OTP');
    expect(html).not.toContain('>Void</button>');
  });

  it('reverts expired VOID_PENDING row back to normal status and Void button, and shows Ajukan Void Ulang in WaitingVoidApprovalModal', () => {
    const expiredTxId = '01931000-0000-7000-8000-000000000098';
    const html = renderToStaticMarkup(
      <OrderHistoryPage
        initialTransactions={[
          {
            id: expiredTxId,
            invoice_number: 'KCK-261109-0089',
            created_at: Date.now() - 400_000,
            status: 'VOID_PENDING',
            order_status: 'COMPLETED',
            order_completed_at: Date.now() - 360_000,
            payment_method: 'CASH',
            total_amount: 30000,
            cashier_name: 'Kasir Utama',
            items_count: 1,
            items_summary: '1.0x Americano',
            active_void_request_id: '01931000-0000-7000-8000-000000000998',
            void_expires_at: Date.now() - 10_000,
          },
        ]}
      />
    );

    expect(html).toContain(`data-testid="status-badge-completed-${expiredTxId}"`);
    expect(html).not.toContain(`data-testid="status-badge-void-pending-${expiredTxId}"`);
    expect(html).not.toContain('data-testid="check-pending-void-btn-KCK-261109-0089"');
    expect(html).toContain('>Void</button>');

    const modalHtml = renderToStaticMarkup(
      <WaitingVoidApprovalModal
        voidRequestId="01931000-0000-7000-8000-000000000998"
        invoiceNumber="KCK-261109-0089"
        expiresAt={Date.now() - 10_000}
        onClose={() => {}}
        onVoidCompleted={() => {}}
        onRetryVoid={() => {}}
      />
    );
    expect(modalHtml).toContain('data-testid="cashier-void-expired-alert"');
    expect(modalHtml).toContain('data-testid="retry-void-button"');
    expect(modalHtml).toContain('Ajukan Void Ulang');
  });

  it('does not render Dine In or Takeaway badge for KOMPENI transactions in OrderHistoryPage', () => {
    const kompeniTxId = '01931000-0000-7000-8000-000000000097';
    const html = renderToStaticMarkup(
      <OrderHistoryPage
        initialTransactions={[
          {
            id: kompeniTxId,
            invoice_number: 'KCK-261201-0007',
            created_at: Date.now() - 60_000,
            status: 'COMPLETED',
            order_status: 'PROCESSING',
            order_type: 'DINE_IN',
            payment_method: 'CASH',
            total_amount: 50000,
            customer_name_snapshot: 'kopian',
            customer_membership_snapshot: 'KOMPENI',
            cashier_name: 'Owner Koncoku',
            items_count: 1,
            items_summary: '1.0x Roasted Beans',
          },
        ]}
      />
    );

    expect(html).toContain('kopian');
    expect(html).toContain('KOMPENI');
    expect(html).not.toContain('Dine In');
    expect(html).not.toContain('Takeaway');
  });
});
