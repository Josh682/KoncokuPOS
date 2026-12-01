import { describe, it, expect } from 'vitest';
import {
  computeReceivableStatus,
  matchesReceivableFilter,
  compareReceivablePriority,
  computeReceivableSummary,
  isValidIsoDateString,
  formatIndonesianDate,
  CreateTransactionSchema,
  RecordReceivablePaymentSchema,
  UpdateDueDateSchema,
  generateUUIDv7,
  type ReceivableListItem,
} from '../src';

describe('Shared Receivables & Due Date Domain Logic', () => {
  it('validates strict calendar ISO date strings', () => {
    expect(isValidIsoDateString('2026-11-30')).toBe(true);
    expect(isValidIsoDateString('2026-02-28')).toBe(true);
    expect(isValidIsoDateString('2026-02-30')).toBe(false);
    expect(isValidIsoDateString('2026-13-01')).toBe(false);
    expect(isValidIsoDateString('30-11-2026')).toBe(false);
  });

  it('formats Indonesian readable dates accurately', () => {
    expect(formatIndonesianDate('2026-11-30')).toBe('30 Nov 2026');
    expect(formatIndonesianDate('2026-12-01')).toBe('1 Des 2026');
    expect(formatIndonesianDate(null)).toBe('-');
  });

  it('computes all 6 automatic status conditions accurately (including PT Maju Bersama scenario)', () => {
    // 1. Belum jatuh tempo
    const notDue = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 0,
      dueDate: '2026-11-30',
      todayWib: '2026-11-25',
    });
    expect(notDue.base_code).toBe('NOT_DUE_YET');
    expect(notDue.is_partially_paid).toBe(false);
    expect(notDue.days_until_due).toBe(5);
    expect(notDue.remaining_amount).toBe(2_000_000);
    expect(notDue.label).toBe('Belum jatuh tempo');

    // 2. Sebagian dibayar — belum jatuh tempo (28 Nov 2026 pay Rp 800.000)
    const partialNotDue = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 800_000,
      dueDate: '2026-11-30',
      todayWib: '2026-11-28',
    });
    expect(partialNotDue.base_code).toBe('NOT_DUE_YET');
    expect(partialNotDue.is_partially_paid).toBe(true);
    expect(partialNotDue.remaining_amount).toBe(1_200_000);
    expect(partialNotDue.label).toBe('Sebagian dibayar — belum jatuh tempo');

    // 3. Jatuh tempo hari ini
    const dueToday = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 0,
      dueDate: '2026-11-30',
      todayWib: '2026-11-30',
    });
    expect(dueToday.base_code).toBe('DUE_TODAY');
    expect(dueToday.days_until_due).toBe(0);
    expect(dueToday.label).toBe('Jatuh tempo hari ini');

    // 4. Terlambat X hari (unpaid) and Sebagian dibayar — terlambat X hari (1 Des 2026)
    const overdueUnpaid = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 0,
      dueDate: '2026-11-30',
      todayWib: '2026-12-01',
    });
    expect(overdueUnpaid.base_code).toBe('OVERDUE');
    expect(overdueUnpaid.days_overdue).toBe(1);
    expect(overdueUnpaid.label).toBe('Terlambat 1 hari');

    const partialOverdue = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 800_000,
      dueDate: '2026-11-30',
      todayWib: '2026-12-03',
    });
    expect(partialOverdue.base_code).toBe('OVERDUE');
    expect(partialOverdue.is_partially_paid).toBe(true);
    expect(partialOverdue.days_overdue).toBe(3);
    expect(partialOverdue.label).toBe('Sebagian dibayar — terlambat 3 hari');

    // 5. Belum ada jatuh tempo
    const noDueDate = computeReceivableStatus({
      totalAmount: 500_000,
      paidAmount: 0,
      dueDate: null,
      todayWib: '2026-11-28',
    });
    expect(noDueDate.base_code).toBe('NO_DUE_DATE');
    expect(noDueDate.label).toBe('Belum ada jatuh tempo');

    const partialNoDue = computeReceivableStatus({
      totalAmount: 500_000,
      paidAmount: 100_000,
      dueDate: null,
      todayWib: '2026-11-28',
    });
    expect(partialNoDue.label).toBe('Sebagian dibayar — belum ada jatuh tempo');

    // 6. Lunas
    const paid = computeReceivableStatus({
      totalAmount: 2_000_000,
      paidAmount: 2_000_000,
      dueDate: '2026-11-30',
      todayWib: '2026-12-05',
    });
    expect(paid.base_code).toBe('PAID');
    expect(paid.remaining_amount).toBe(0);
    expect(paid.label).toBe('Lunas');
  });

  it('sorts by collection priority, filters properly, and computes 3 summary cards', () => {
    const todayWib = '2026-11-28';
    const makeItem = (
      id: string,
      dueDate: string | null,
      total: number,
      paid: number,
      createdAt: number
    ): ReceivableListItem => ({
      transaction_id: id,
      invoice_number: `KCK-${id}`,
      created_at: createdAt,
      due_date: dueDate,
      customer_id: null,
      customer_name: `Cust ${id}`,
      customer_phone: null,
      customer_membership: 'KOMPENI',
      cashier_name: 'Kasir',
      total_amount: total,
      paid_amount: paid,
      remaining_amount: total - paid,
      payment_count: paid > 0 ? 1 : 0,
      last_payment_date: null,
      last_paid_at: null,
      status_info: computeReceivableStatus({
        totalAmount: total,
        paidAmount: paid,
        dueDate,
        todayWib,
      }),
    });

    const overdueOld = makeItem('overdue-5d', '2026-11-23', 1_000_000, 0, 100);
    const overdueNew = makeItem('overdue-1d', '2026-11-27', 500_000, 200_000, 200);
    const dueToday = makeItem('due-today', '2026-11-28', 400_000, 0, 300);
    const dueSoon = makeItem('due-soon', '2026-12-02', 600_000, 100_000, 400);
    const dueLater = makeItem('due-later', '2026-12-15', 700_000, 0, 500);
    const noDue = makeItem('no-due', null, 250_000, 0, 600);
    const lunas = makeItem('lunas', '2026-11-20', 300_000, 300_000, 50);

    const sorted = [dueLater, lunas, noDue, dueToday, overdueNew, dueSoon, overdueOld].sort(
      compareReceivablePriority
    );
    expect(sorted.map((i) => i.transaction_id)).toEqual([
      'overdue-5d',
      'overdue-1d',
      'due-today',
      'due-soon',
      'due-later',
      'no-due',
      'lunas',
    ]);

    expect(matchesReceivableFilter(overdueOld.status_info, 'OVERDUE')).toBe(true);
    expect(matchesReceivableFilter(dueToday.status_info, 'DUE_SOON')).toBe(true);
    expect(matchesReceivableFilter(dueSoon.status_info, 'DUE_SOON')).toBe(true);
    expect(matchesReceivableFilter(dueLater.status_info, 'DUE_SOON')).toBe(false);
    expect(matchesReceivableFilter(dueLater.status_info, 'NOT_DUE_YET')).toBe(true);
    expect(matchesReceivableFilter(lunas.status_info, 'ALL')).toBe(false);
    expect(matchesReceivableFilter(lunas.status_info, 'PAID')).toBe(true);

    const summary = computeReceivableSummary([
      overdueOld,
      overdueNew,
      dueToday,
      dueSoon,
      dueLater,
      noDue,
      lunas,
    ]);
    // unpaid = 1_000_000 + 300_000 + 400_000 + 500_000 + 700_000 + 250_000 = 3_150_000
    expect(summary.total_unpaid).toBe(3_150_000);
    expect(summary.total_unpaid_count).toBe(6);
    // due within 7 days (dueToday + dueSoon) = 400_000 + 500_000 = 900_000
    expect(summary.due_this_week).toBe(900_000);
    expect(summary.due_this_week_count).toBe(2);
    // overdue = 1_000_000 + 300_000 = 1_300_000
    expect(summary.total_overdue).toBe(1_300_000);
    expect(summary.total_overdue_count).toBe(2);
  });

  it('validates TEMPO checkout, receivable payment, and due date update Zod contracts', () => {
    const idemp = generateUUIDv7();
    const prod = generateUUIDv7();

    // Missing due_date fails for TEMPO
    expect(() =>
      CreateTransactionSchema.parse({
        idempotency_key: idemp,
        payment_method: 'TEMPO',
        customer: { name: 'PT Maju Bersama' },
        items: [{ product_id: prod, qty: 1 }],
      })
    ).toThrow(/jatuh tempo/i);

    // Missing customer name fails for TEMPO
    expect(() =>
      CreateTransactionSchema.parse({
        idempotency_key: idemp,
        payment_method: 'TEMPO',
        due_date: '2026-11-30',
        items: [{ product_id: prod, qty: 1 }],
      })
    ).toThrow(/Nama pelanggan/i);

    // Valid TEMPO payload passes
    const validTempo = CreateTransactionSchema.parse({
      idempotency_key: idemp,
      payment_method: 'TEMPO',
      due_date: '2026-11-30',
      customer: { name: 'PT Maju Bersama', membership_type: 'KOMPENI' },
      items: [{ product_id: prod, qty: 2 }],
    });
    expect(validTempo.due_date).toBe('2026-11-30');

    // Receivable payment validation
    const validPay = RecordReceivablePaymentSchema.parse({
      idempotency_key: idemp,
      amount: 800000,
      payment_date: '2026-11-28',
      payment_method: 'TRANSFER',
      notes: 'BCA ref 8812',
    });
    expect(validPay.amount).toBe(800000);

    expect(() =>
      RecordReceivablePaymentSchema.parse({
        idempotency_key: idemp,
        amount: 0,
        payment_date: '2026-11-28',
        payment_method: 'CASH',
      })
    ).toThrow();

    const validQrisPay = RecordReceivablePaymentSchema.parse({
      idempotency_key: idemp,
      amount: 10000,
      payment_date: '2026-11-28',
      payment_method: 'QRIS',
    });
    expect(validQrisPay.payment_method).toBe('QRIS');

    expect(() =>
      RecordReceivablePaymentSchema.parse({
        idempotency_key: idemp,
        amount: 1000.5,
        payment_date: '2026-11-28',
        payment_method: 'CASH',
      })
    ).toThrow();

    expect(() =>
      RecordReceivablePaymentSchema.parse({
        idempotency_key: idemp,
        amount: 10000,
        payment_date: '2026-11-28',
        payment_method: 'TEMPO',
      })
    ).toThrow();

    const validDueUpdate = UpdateDueDateSchema.parse({
      due_date: '2026-12-07',
      reason: 'Konfirmasi perpanjangan dengan owner PT Maju',
    });
    expect(validDueUpdate.due_date).toBe('2026-12-07');
  });
});
