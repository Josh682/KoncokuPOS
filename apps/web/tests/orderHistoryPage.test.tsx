import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrderHistoryPage } from '../src/pages/OrderHistoryPage';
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

    expect(html).toContain('RIWAYAT &amp; ANTREAN PESANAN');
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
    expect(historyHtml).toContain('RIWAYAT &amp; ANTREAN PESANAN');

    const ordersHtml = renderToStaticMarkup(<App initialPath="/orders" />);
    expect(ordersHtml).toContain('RIWAYAT &amp; ANTREAN PESANAN');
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
    expect(historyHtml).toContain('Kembali ke Halaman Owner');
    expect(historyHtml).toContain('data-testid="history-back-to-owner-button"');

    const posHtml = renderToStaticMarkup(<App initialPath="/" />);
    expect(posHtml).toContain('Kembali ke Halaman Owner');
    expect(posHtml).toContain('data-testid="back-to-owner-button"');
    expect(posHtml).toContain('Mode Owner Aktif:');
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
});
