import type {
  ReceivableFilter,
  ReceivableListItem,
  ReceivableStatusBaseCode,
  ReceivableStatusInfo,
  ReceivableSummaryCards,
} from './domain';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Validates strict YYYY-MM-DD calendar date (e.g., rejects 2026-02-30).
 */
export function isValidIsoDateString(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Returns today's YYYY-MM-DD calendar string in Asia/Jakarta (UTC+7 / WIB).
 */
export function getTodayWibDateString(nowMs = Date.now()): string {
  const shifted = new Date(nowMs + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Adds or subtracts whole calendar days from a YYYY-MM-DD string.
 */
export function addDaysToIsoDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y!, m! - 1, d!) + days * DAY_MS;
  const dt = new Date(utc);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Computes exact whole calendar days (toDate - fromDate).
 * Positive => toDate is in the future relative to fromDate.
 * Zero => same day.
 * Negative => toDate is in the past relative to fromDate.
 */
export function diffCalendarDays(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  const fromUtc = Date.UTC(fy!, fm! - 1, fd!);
  const toUtc = Date.UTC(ty!, tm! - 1, td!);
  return Math.round((toUtc - fromUtc) / DAY_MS);
}

/**
 * Formats YYYY-MM-DD into Indonesian readable date, e.g. "30 Nov 2026".
 */
const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export function formatIndonesianDate(dateStr: string | null | undefined): string {
  if (!dateStr || !isValidIsoDateString(dateStr)) return '-';
  const [year, month, day] = dateStr.split('-').map(Number);
  const monthLabel = SHORT_MONTHS_ID[(month ?? 1) - 1] ?? String(month);
  return `${day} ${monthLabel} ${year}`;
}

/**
 * Pure deterministic receivable status computation (never stored statically in DB).
 */
export function computeReceivableStatus(input: {
  totalAmount: number;
  paidAmount: number;
  dueDate: string | null | undefined;
  todayWib?: string;
}): ReceivableStatusInfo {
  const total = Math.max(0, Math.round(input.totalAmount));
  const paid = Math.max(0, Math.round(input.paidAmount));
  const remaining = Math.max(0, total - paid);
  const today = input.todayWib ?? getTodayWibDateString();

  if (remaining === 0) {
    return {
      base_code: 'PAID',
      is_partially_paid: false,
      label: 'Lunas',
      days_overdue: 0,
      days_until_due: null,
      remaining_amount: 0,
    };
  }

  const isPartiallyPaid = paid > 0;
  let baseCode: ReceivableStatusBaseCode;
  let baseLabel: string;
  let daysOverdue = 0;
  let daysUntilDue: number | null = null;

  if (!input.dueDate || !isValidIsoDateString(input.dueDate)) {
    baseCode = 'NO_DUE_DATE';
    baseLabel = 'Belum ada jatuh tempo';
  } else {
    const diff = diffCalendarDays(today, input.dueDate);
    daysUntilDue = diff;

    if (diff > 0) {
      baseCode = 'NOT_DUE_YET';
      baseLabel = 'Belum jatuh tempo';
    } else if (diff === 0) {
      baseCode = 'DUE_TODAY';
      baseLabel = 'Jatuh tempo hari ini';
    } else {
      baseCode = 'OVERDUE';
      daysOverdue = Math.abs(diff);
      baseLabel = `Terlambat ${daysOverdue} hari`;
    }
  }

  const label = isPartiallyPaid
    ? `Sebagian dibayar — ${baseLabel.charAt(0).toLowerCase()}${baseLabel.slice(1)}`
    : baseLabel;

  return {
    base_code: baseCode,
    is_partially_paid: isPartiallyPaid,
    label,
    days_overdue: daysOverdue,
    days_until_due: daysUntilDue,
    remaining_amount: remaining,
  };
}

/**
 * Evaluates whether a receivable matches one of the 5 quick filters.
 */
export function matchesReceivableFilter(
  status: ReceivableStatusInfo,
  filter: ReceivableFilter
): boolean {
  if (filter === 'PAID') {
    return status.remaining_amount === 0;
  }

  // All active filters exclude fully paid invoices
  if (status.remaining_amount <= 0) {
    return false;
  }

  switch (filter) {
    case 'ALL':
      return true;
    case 'NOT_DUE_YET':
      return status.base_code === 'NOT_DUE_YET';
    case 'DUE_SOON':
      return (
        status.days_until_due !== null &&
        status.days_until_due >= 0 &&
        status.days_until_due <= 7
      );
    case 'OVERDUE':
      return status.base_code === 'OVERDUE';
    default:
      return true;
  }
}

/**
 * Collection priority sort order:
 * 1. Overdue invoices first (oldest due_date / largest days_overdue at the top)
 * 2. Closest upcoming due_date (including due today)
 * 3. Invoices without due_date
 * Tie-breaker: created_at ascending.
 */
export function compareReceivablePriority(
  a: Pick<ReceivableListItem, 'due_date' | 'created_at' | 'status_info'>,
  b: Pick<ReceivableListItem, 'due_date' | 'created_at' | 'status_info'>
): number {
  const rank = (s: ReceivableStatusInfo): number => {
    if (s.base_code === 'OVERDUE') return 0;
    if (s.base_code === 'DUE_TODAY') return 1;
    if (s.base_code === 'NOT_DUE_YET') return 2;
    if (s.base_code === 'NO_DUE_DATE') return 3;
    return 4; // PAID
  };

  const rankDiff = rank(a.status_info) - rank(b.status_info);
  if (rankDiff !== 0) return rankDiff;

  // Both have due dates: sort earliest due_date first (longest overdue at very top, nearest due next)
  if (a.due_date && b.due_date && a.due_date !== b.due_date) {
    return a.due_date < b.due_date ? -1 : 1;
  }

  return a.created_at - b.created_at;
}

/**
 * Computes the 3 automatic summary cards from all non-voided receivable items.
 */
export function computeReceivableSummary(
  items: readonly Pick<ReceivableListItem, 'remaining_amount' | 'status_info'>[]
): ReceivableSummaryCards {
  let totalUnpaid = 0;
  let totalUnpaidCount = 0;
  let dueThisWeek = 0;
  let dueThisWeekCount = 0;
  let totalOverdue = 0;
  let totalOverdueCount = 0;

  for (const item of items) {
    const remaining = Math.max(0, Math.round(item.remaining_amount));
    if (remaining <= 0) continue;

    totalUnpaid += remaining;
    totalUnpaidCount += 1;

    const { base_code, days_until_due } = item.status_info;
    if (base_code === 'OVERDUE') {
      totalOverdue += remaining;
      totalOverdueCount += 1;
    }
    if (days_until_due !== null && days_until_due >= 0 && days_until_due <= 7) {
      dueThisWeek += remaining;
      dueThisWeekCount += 1;
    }
  }

  return {
    total_unpaid: totalUnpaid,
    total_unpaid_count: totalUnpaidCount,
    due_this_week: dueThisWeek,
    due_this_week_count: dueThisWeekCount,
    total_overdue: totalOverdue,
    total_overdue_count: totalOverdueCount,
  };
}
