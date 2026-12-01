import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeReceivableStatus,
  type PublicReceiptData,
  type ReceivableDetailResponse,
  type ReceivableListItem,
  type ReceivablesListResponse,
} from '@koncoku/shared';
import { App } from '../src/App';
import { useCartStore } from '../src/stores/cartStore';
import { useAuthStore } from '../src/stores/authStore';
import { posRepository } from '../src/services/posRepository';
import { ActiveCartPanel } from '../src/components/pos/ActiveCartPanel';
import { SuccessReceiptModal } from '../src/components/pos/SuccessReceiptModal';
import { PublicReceiptPage } from '../src/pages/PublicReceiptPage';
import { ReceivablesView } from '../src/components/receivables/ReceivablesView';
import { RecordPaymentModal } from '../src/components/receivables/RecordPaymentModal';
import { ReceivableDetailModal } from '../src/components/receivables/ReceivableDetailModal';
import { OwnerDashboardPage } from '../src/pages/OwnerDashboardPage';

describe('Penjualan Tempo, Jatuh Tempo, & Daftar Piutang Frontend Tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T03:00:00.000Z'));
    useCartStore.getState().clearCart();
  });

  afterEach(() => {
    vi.useRealTimers();
    posRepository.setCurrentUser(null);
  });

  it('enforces KONCO/KOMPENI rules, separated Tempo toggle, and DP checkout in cartStore', async () => {
    const store = useCartStore.getState();
    store.addCustomItem('Roasted Beans B2B 5kg', 2_000_000, 1);
    store.setCustomerName('PT Maju Bersama');

    // Default membership is KONCO -> cannot enable Tempo
    store.setIsTempo(true);
    expect(useCartStore.getState().isTempo).toBe(false);

    // Switch to KOMPENI -> can enable Tempo & set DP via TRANSFER
    store.setCustomerMembership('KOMPENI');
    store.setIsTempo(true);
    expect(useCartStore.getState().isTempo).toBe(true);
    expect(useCartStore.getState().canCheckout()).toBe(false); // missing dueDate

    store.setDueDate('2026-11-30');
    store.setDownPaymentAmount(500_000);
    store.setPaymentMethod('TRANSFER');
    expect(useCartStore.getState().canCheckout()).toBe(true);

    // Switching back to KONCO automatically resets Tempo & DP
    store.setCustomerMembership('KONCO');
    expect(useCartStore.getState().isTempo).toBe(false);
    expect(useCartStore.getState().downPaymentAmount).toBe(0);
    expect(useCartStore.getState().dueDate).toBe('');

    // Re-enable KOMPENI + Tempo + DP for checkout verification (also resets orderType to DINE_IN)
    store.setOrderType('TAKEAWAY');
    store.setCustomerMembership('KOMPENI');
    expect(useCartStore.getState().orderType).toBe('DINE_IN');
    store.setIsTempo(true);
    store.setDueDate('2026-11-30');
    store.setDownPaymentAmount(500_000);
    store.setPaymentMethod('TRANSFER');

    const submitCheckoutMock = vi.fn().mockResolvedValue({
      invoice_number: 'KCK-261128-0009',
      created_at: Date.now(),
      status: 'COMPLETED',
      payment_method: 'TEMPO',
      payment_reference: null,
      due_date: '2026-11-30',
      paid_amount: 500_000,
      remaining_amount: 1_500_000,
      total_amount: 2_000_000,
      cash_received: 500_000,
      change_amount: 0,
      customer_name_snapshot: 'PT Maju Bersama',
      customer_phone_snapshot: null,
      customer_membership_snapshot: 'KOMPENI',
      items: [
        {
          product_id: null,
          sku_snapshot: 'CUSTOM',
          is_custom_item: 1,
          product_name_snapshot: 'Roasted Beans B2B 5kg',
          category_snapshot: 'CUSTOM',
          qty: 1,
          sell_price_snapshot: 2_000_000,
          subtotal: 2_000_000,
        },
      ],
    } satisfies PublicReceiptData);

    const receipt = await useCartStore.getState().submitCheckout({
      ...posRepository,
      submitCheckout: submitCheckoutMock,
    } as typeof posRepository);

    expect(submitCheckoutMock).toHaveBeenCalledTimes(1);
    expect(submitCheckoutMock.mock.calls[0]?.[0]).toMatchObject({
      is_tempo: true,
      payment_method: 'TRANSFER',
      down_payment_amount: 500_000,
      due_date: '2026-11-30',
      customer: { name: 'PT Maju Bersama', membership_type: 'KOMPENI' },
    });
    expect(receipt.due_date).toBe('2026-11-30');
    expect(useCartStore.getState().dueDate).toBe('');
    expect(useCartStore.getState().isTempo).toBe(false);
    expect(useCartStore.getState().downPaymentAmount).toBe(0);
  });

  it('renders separated Tempo toggle, disabled DineIn/Takeaway for KOMPENI, and active payment methods in ActiveCartPanel', () => {
    const kompeniHtml = renderToStaticMarkup(
      <ActiveCartPanel
        ssrSnapshot={{
          customerMembership: 'KOMPENI',
          isTempo: true,
          downPaymentAmount: 500_000,
          dueDate: '2026-11-30',
          paymentMethod: 'TRANSFER',
        }}
      />
    );

    expect(kompeniHtml).toContain('data-testid="tempo-toggle-button"');
    expect(kompeniHtml).toContain('data-testid="tempo-details-box"');
    expect(kompeniHtml).toContain('data-testid="tempo-due-date-input"');
    expect(kompeniHtml).toContain('data-testid="tempo-down-payment-input"');
    expect(kompeniHtml).toContain('data-testid="payment-method-CASH"');
    expect(kompeniHtml).toContain('data-testid="payment-method-QRIS"');
    expect(kompeniHtml).toContain('data-testid="payment-method-TRANSFER"');
    expect(kompeniHtml).not.toContain('data-testid="transfer-ref-input"');
    expect(kompeniHtml).not.toContain('data-testid="qris-ref-input"');
    expect(kompeniHtml).not.toContain('data-testid="cash-received-input"');
    expect(kompeniHtml).toContain('BUAT NOTA TEMPO');
    expect(kompeniHtml).toMatch(/data-testid="order-type-DINE_IN"[^>]*disabled/);
    expect(kompeniHtml).toMatch(/data-testid="order-type-TAKEAWAY"[^>]*disabled/);

    const koncoHtml = renderToStaticMarkup(
      <ActiveCartPanel
        ssrSnapshot={{
          customerMembership: 'KONCO',
          isTempo: false,
          paymentMethod: 'CASH',
        }}
      />
    );
    expect(koncoHtml).toMatch(/data-testid="tempo-toggle-button"[^>]*disabled/);
  });

  it('renders due date, remaining balance, and automatic status on SuccessReceiptModal and PublicReceiptPage', () => {
    const tempoReceipt: PublicReceiptData = {
      invoice_number: 'KCK-261128-0010',
      created_at: Date.now(),
      status: 'COMPLETED',
      payment_method: 'TEMPO',
      payment_reference: null,
      due_date: '2026-11-30',
      paid_amount: 800_000,
      remaining_amount: 1_200_000,
      total_amount: 2_000_000,
      cash_received: 0,
      change_amount: 0,
      customer_name_snapshot: 'PT Maju Bersama',
      customer_phone_snapshot: '6281234567890',
      customer_membership_snapshot: 'KOMPENI',
      cashier_name: 'Kasir Utama',
      items: [
        {
          product_id: 'prod-1',
          product_name_snapshot: 'House Blend 1kg',
          category_snapshot: 'ROASTED_BEANS',
          qty: 4,
          sell_price_snapshot: 500_000,
          subtotal: 2_000_000,
        },
      ],
    };

    const modalHtml = renderToStaticMarkup(
      <SuccessReceiptModal receipt={tempoReceipt} onClose={() => {}} />
    );
    expect(modalHtml).toContain('data-testid="receipt-tempo-summary"');
    expect(modalHtml).toContain('30 Nov 2026');
    expect(modalHtml).toContain('Rp 1.200.000');
    expect(modalHtml).toContain('Sebagian dibayar — belum jatuh tempo');

    const publicHtml = renderToStaticMarkup(
      <PublicReceiptPage invoice="KCK-261128-0010" initialReceipt={tempoReceipt} />
    );
    expect(publicHtml).toContain('data-testid="public-receipt-tempo-info"');
    expect(publicHtml).toContain('30 Nov 2026');
    expect(publicHtml).toContain('Rp 1.200.000');
    expect(publicHtml).toContain('Sebagian dibayar — belum jatuh tempo');
  });

  it('renders ReceivablesView (summary cards, 5 filters, 8 columns, Pay button), RecordPaymentModal, and ReceivableDetailModal', () => {
    const sampleItem: ReceivableListItem = {
      transaction_id: 'tx-tempo-1',
      invoice_number: 'KCK-261128-0010',
      created_at: Date.now(),
      due_date: '2026-11-26',
      customer_id: 'cust-1',
      customer_name: 'PT Maju Bersama',
      customer_phone: '6281234567890',
      customer_membership: 'KOMPENI',
      cashier_name: 'Kasir Utama',
      total_amount: 2_000_000,
      paid_amount: 800_000,
      remaining_amount: 1_200_000,
      payment_count: 1,
      last_payment_date: '2026-11-27',
      last_paid_at: Date.now() - 86_400_000,
      status_info: computeReceivableStatus({
        totalAmount: 2_000_000,
        paidAmount: 800_000,
        dueDate: '2026-11-26',
        todayWib: '2026-11-28',
      }),
    };

    const initialData: ReceivablesListResponse = {
      today_wib: '2026-11-28',
      summary: {
        total_unpaid: 1_200_000,
        total_unpaid_count: 1,
        due_this_week: 0,
        due_this_week_count: 0,
        total_overdue: 1_200_000,
        total_overdue_count: 1,
      },
      items: [sampleItem],
    };

    const viewHtml = renderToStaticMarkup(<ReceivablesView initialData={initialData} />);
    expect(viewHtml).toContain('Total piutang belum lunas');
    expect(viewHtml).toContain('Jatuh tempo minggu ini');
    expect(viewHtml).toContain('Total terlambat');
    expect(viewHtml).toContain('Belum jatuh tempo');
    expect(viewHtml).toContain('Jatuh tempo ≤ 7 hari');
    expect(viewHtml).toContain('Lunas (riwayat)');
    expect(viewHtml).toContain('PT Maju Bersama');
    expect(viewHtml).toContain('KCK-261128-0010');
    expect(viewHtml).toContain('26 Nov 2026');
    expect(viewHtml).toContain('Rp 2.000.000');
    expect(viewHtml).toContain('Rp 800.000');
    expect(viewHtml).toContain('Rp 1.200.000');
    expect(viewHtml).toContain('Sebagian dibayar — terlambat 2 hari');
    expect(viewHtml).toContain('data-testid="pay-receivable-KCK-261128-0010"');

    const payModalHtml = renderToStaticMarkup(
      <RecordPaymentModal receivable={sampleItem} onClose={() => {}} onSuccess={() => {}} />
    );
    expect(payModalHtml).toContain('data-testid="record-payment-modal"');
    expect(payModalHtml).toContain('data-testid="receivable-pay-amount-input"');
    expect(payModalHtml).toContain('data-testid="receivable-pay-date-input"');
    expect(payModalHtml).toContain('Tunai');
    expect(payModalHtml).toContain('QRIS');
    expect(payModalHtml).toContain('Transfer');

    const detailData: ReceivableDetailResponse = {
      today_wib: '2026-11-28',
      receivable: sampleItem,
      order_type: 'DINE_IN',
      tx_status: 'COMPLETED',
      subtotal_before_discount: 2_000_000,
      discount_amount: 0,
      items: [
        {
          product_id: 'prod-1',
          product_name_snapshot: 'House Blend 1kg',
          category_snapshot: 'ROASTED_BEANS',
          qty: 4,
          sell_price_snapshot: 500_000,
          subtotal: 2_000_000,
        },
      ],
      payments: [
        {
          id: 'rp-1',
          transaction_id: 'tx-tempo-1',
          idempotency_key: 'idemp-1',
          amount: 800_000,
          payment_date: '2026-11-27',
          payment_method: 'TRANSFER',
          notes: 'DP Transfer',
          created_by: 'u2',
          created_by_name_snapshot: 'Kasir Utama',
          created_at: Date.now() - 86_400_000,
        },
      ],
      due_date_logs: [],
    };

    const detailHtml = renderToStaticMarkup(
      <ReceivableDetailModal
        transactionId="tx-tempo-1"
        initialDetail={detailData}
        onClose={() => {}}
        onOpenPayModal={() => {}}
        onUpdated={() => {}}
      />
    );
    expect(detailHtml).toContain('data-testid="receivable-detail-modal"');
    expect(detailHtml).toContain('Riwayat Pembayaran (1)');
    expect(detailHtml).toContain('DP Transfer');
    expect(detailHtml).toContain('Ubah Jatuh Tempo');
  });

  it('mounts /piutang route and Piutang tab in OwnerDashboardPage', () => {
    posRepository.setCurrentUser({
      id: '01931000-0000-7000-8000-000000000001',
      name: 'Owner Koncoku',
      username: 'owner',
      role: 'OWNER',
    });
    useAuthStore.setState({
      user: {
        id: '01931000-0000-7000-8000-000000000001',
        name: 'Owner Koncoku',
        username: 'owner',
        role: 'OWNER',
        is_active: 1,
        created_at: Date.now(),
      },
      isAuthenticated: true,
    });

    const piutangPageHtml = renderToStaticMarkup(<App initialPath="/piutang" />);
    expect(piutangPageHtml).toContain('data-testid="receivables-page"');
    expect(piutangPageHtml).toContain('data-testid="receivables-current-button"');
    expect(piutangPageHtml).toContain('data-testid="receivables-to-history-button"');
    expect(piutangPageHtml).toContain('<span>Piutang</span>');
    expect(piutangPageHtml).toContain('<span>Riwayat &amp; Antrean</span>');
    expect(piutangPageHtml).toContain('Total piutang belum lunas');

    const ownerHtml = renderToStaticMarkup(<OwnerDashboardPage initialIsOwner={true} />);
    expect(ownerHtml).toContain('data-testid="tab-receivables-button"');
    expect(ownerHtml).toContain('data-testid="payment-filter-TEMPO"');
  });

  it('shows 4-digit QRIS reference input on TEMPO only when downPaymentAmount > 0', () => {
    const htmlWithDp = renderToStaticMarkup(
      <ActiveCartPanel
        ssrSnapshot={{
          customerMembership: 'KOMPENI',
          isTempo: true,
          paymentMethod: 'QRIS',
          downPaymentAmount: 50_000,
          dueDate: '2026-12-05',
          items: [
            {
              id: 'custom:1',
              isCustom: true,
              customName: 'Beans',
              customPrice: 200_000,
              qty: 1,
              product: {
                id: 'custom:1',
                sku: 'CUSTOM',
                name: 'Beans',
                category: 'COFFEE',
                inventory_type: 'AVAILABILITY_ONLY',
                sell_price: 200_000,
                cost_price: 0,
                stock_qty: 0,
                unit: 'pcs',
                is_available: 1,
                image_url: null,
                version: 1,
              },
            },
          ],
        }}
      />
    );
    expect(htmlWithDp).toContain('data-testid="qris-ref-input"');

    const htmlZeroDp = renderToStaticMarkup(
      <ActiveCartPanel
        ssrSnapshot={{
          customerMembership: 'KOMPENI',
          isTempo: true,
          paymentMethod: 'QRIS',
          downPaymentAmount: 0,
          dueDate: '2026-12-05',
          items: [
            {
              id: 'custom:1',
              isCustom: true,
              customName: 'Beans',
              customPrice: 200_000,
              qty: 1,
              product: {
                id: 'custom:1',
                sku: 'CUSTOM',
                name: 'Beans',
                category: 'COFFEE',
                inventory_type: 'AVAILABILITY_ONLY',
                sell_price: 200_000,
                cost_price: 0,
                stock_qty: 0,
                unit: 'pcs',
                is_available: 1,
                image_url: null,
                version: 1,
              },
            },
          ],
        }}
      />
    );
    expect(htmlZeroDp).not.toContain('data-testid="qris-ref-input"');
  });
});
