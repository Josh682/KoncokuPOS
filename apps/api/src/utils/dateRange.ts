export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface WibParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number;
  minute: number;
  second: number;
}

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getWibParts(timestampMs: number): WibParts {
  const shifted = new Date(timestampMs + WIB_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

export function formatWibDateTime(timestampMs: number): string {
  const p = getWibParts(timestampMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
}

export function formatWibDateKey(timestampMs: number): string {
  const p = getWibParts(timestampMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function formatWibMonthKey(timestampMs: number): string {
  const p = getWibParts(timestampMs);
  return `${p.year}-${pad2(p.month)}`;
}

export function formatShortWibDate(timestampMs: number): string {
  const p = getWibParts(timestampMs);
  return `${p.day} ${SHORT_MONTHS_ID[p.month - 1] || p.month}`;
}

export function formatShortWibMonth(year: number, month1To12: number): string {
  return `${SHORT_MONTHS_ID[month1To12 - 1] || month1To12} ${String(year).slice(-2)}`;
}

/**
 * Returns Unix ms for the start (00:00:00.000) of the WIB day containing `timestampMs`.
 */
export function startOfWibDay(timestampMs: number): number {
  const p = getWibParts(timestampMs);
  return Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0) - WIB_OFFSET_MS;
}

/**
 * Parses `from` & `to` query strings supporting Unix ms timestamps or YYYY-MM-DD / ISO strings.
 */
export function parseDateRangeParams(
  fromQuery?: string,
  toQuery?: string,
  defaultFrom = 0,
  defaultTo = Date.now()
): { from: number; to: number } {
  let from = defaultFrom;
  let to = defaultTo;

  if (fromQuery) {
    const parsedFrom = Number(fromQuery);
    if (!Number.isNaN(parsedFrom)) {
      from = parsedFrom;
    } else {
      const dateParsed = new Date(fromQuery).getTime();
      if (!Number.isNaN(dateParsed)) from = dateParsed;
    }
  }

  if (toQuery) {
    const parsedTo = Number(toQuery);
    if (!Number.isNaN(parsedTo)) {
      to = parsedTo;
    } else {
      const dateParsed = new Date(toQuery).getTime();
      if (!Number.isNaN(dateParsed)) {
        to = dateParsed + (toQuery.length === 10 ? 86_399_999 : 0);
      }
    }
  }

  return { from, to };
}

export interface TimeBucket {
  bucket_key: string;
  label: string;
  start_at: number;
  end_at: number;
}

/**
 * Builds deterministic WIB time buckets matching the selected period filter:
 * - WEEKLY: 7 daily buckets (1 point = 1 day)
 * - MONTHLY: 4 weekly buckets (1 point = 1 week = 7 days)
 * - YEARLY: 12 monthly buckets (1 point = 1 month)
 */
export function buildAnalyticsTimeBuckets(
  period: 'WEEKLY' | 'MONTHLY' | 'YEARLY',
  nowMs: number = Date.now()
): {
  x_unit: 'DAY' | 'WEEK' | 'MONTH';
  from: number;
  to: number;
  buckets: TimeBucket[];
} {
  const todayStart = startOfWibDay(nowMs);
  const todayEnd = todayStart + DAY_MS - 1;

  if (period === 'WEEKLY') {
    const buckets: TimeBucket[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const start = todayStart - offset * DAY_MS;
      const end = start + DAY_MS - 1;
      buckets.push({
        bucket_key: formatWibDateKey(start),
        label: formatShortWibDate(start),
        start_at: start,
        end_at: end,
      });
    }
    return {
      x_unit: 'DAY',
      from: buckets[0]!.start_at,
      to: todayEnd,
      buckets,
    };
  }

  if (period === 'MONTHLY') {
    const buckets: TimeBucket[] = [];
    // 4 consecutive 7-day weeks ending today WIB
    for (let weekIdx = 0; weekIdx < 4; weekIdx += 1) {
      const daysBackStart = (3 - weekIdx) * 7 + 6;
      const start = todayStart - daysBackStart * DAY_MS;
      const end = start + 7 * DAY_MS - 1;
      const lastDayInWeek = end - 1000;
      buckets.push({
        bucket_key: `W${weekIdx + 1}`,
        label: `${formatShortWibDate(start)} - ${formatShortWibDate(lastDayInWeek)}`,
        start_at: start,
        end_at: end,
      });
    }
    return {
      x_unit: 'WEEK',
      from: buckets[0]!.start_at,
      to: todayEnd,
      buckets,
    };
  }

  // YEARLY: 12 calendar months ending with the current WIB month
  const nowParts = getWibParts(nowMs);
  const buckets: TimeBucket[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const totalMonths = nowParts.year * 12 + (nowParts.month - 1) - offset;
    const year = Math.floor(totalMonths / 12);
    const monthIndex = totalMonths % 12; // 0-11
    const start = Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
    const nextMonthStart = Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
    const end = nextMonthStart - 1;
    const month1To12 = monthIndex + 1;

    buckets.push({
      bucket_key: `${year}-${pad2(month1To12)}`,
      label: formatShortWibMonth(year, month1To12),
      start_at: start,
      end_at: end,
    });
  }

  return {
    x_unit: 'MONTH',
    from: buckets[0]!.start_at,
    to: buckets[buckets.length - 1]!.end_at,
    buckets,
  };
}

/**
 * Builds WIB time buckets for an explicit [fromMs, toMs] date range using the chosen granularity:
 * - WEEKLY: 1 bucket per WIB day
 * - MONTHLY: 1 bucket per 7-day week
 * - YEARLY: 1 bucket per calendar month
 */
export function buildAnalyticsTimeBucketsForRange(
  period: 'WEEKLY' | 'MONTHLY' | 'YEARLY',
  fromMs: number,
  toMs: number
): {
  x_unit: 'DAY' | 'WEEK' | 'MONTH';
  from: number;
  to: number;
  buckets: TimeBucket[];
} {
  const safeFrom = Math.min(fromMs, toMs);
  const safeTo = Math.max(fromMs, toMs);
  const rangeStartDay = startOfWibDay(safeFrom);
  const rangeEndDay = startOfWibDay(safeTo);

  if (period === 'WEEKLY') {
    const buckets: TimeBucket[] = [];
    const maxDays = 90;
    let cursor = rangeStartDay;
    let count = 0;
    while (cursor <= rangeEndDay && count < maxDays) {
      const end = cursor + DAY_MS - 1;
      buckets.push({
        bucket_key: formatWibDateKey(cursor),
        label: formatShortWibDate(cursor),
        start_at: Math.max(safeFrom, cursor),
        end_at: Math.min(safeTo, end),
      });
      cursor += DAY_MS;
      count += 1;
    }
    return {
      x_unit: 'DAY',
      from: safeFrom,
      to: safeTo,
      buckets,
    };
  }

  if (period === 'MONTHLY') {
    const buckets: TimeBucket[] = [];
    let cursor = rangeStartDay;
    let weekIdx = 1;
    const maxWeeks = 54;
    while (cursor <= rangeEndDay && weekIdx <= maxWeeks) {
      const chunkEnd = Math.min(rangeEndDay + DAY_MS - 1, cursor + 7 * DAY_MS - 1);
      const bucketStart = Math.max(safeFrom, cursor);
      const bucketEnd = Math.min(safeTo, chunkEnd);
      buckets.push({
        bucket_key: `W${weekIdx}`,
        label: `${formatShortWibDate(cursor)} - ${formatShortWibDate(chunkEnd - 1000)}`,
        start_at: bucketStart,
        end_at: bucketEnd,
      });
      cursor += 7 * DAY_MS;
      weekIdx += 1;
    }
    return {
      x_unit: 'WEEK',
      from: safeFrom,
      to: safeTo,
      buckets,
    };
  }

  // YEARLY: 1 bucket per WIB calendar month overlapping [safeFrom, safeTo]
  const fromParts = getWibParts(safeFrom);
  const toParts = getWibParts(safeTo);
  const startMonthTotal = fromParts.year * 12 + (fromParts.month - 1);
  const endMonthTotal = toParts.year * 12 + (toParts.month - 1);
  const buckets: TimeBucket[] = [];
  const maxMonths = 36;

  for (
    let m = startMonthTotal, count = 0;
    m <= endMonthTotal && count < maxMonths;
    m += 1, count += 1
  ) {
    const year = Math.floor(m / 12);
    const monthIndex = m % 12;
    const monthStart = Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
    const nextMonthStart = Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
    const monthEnd = nextMonthStart - 1;
    const month1To12 = monthIndex + 1;

    buckets.push({
      bucket_key: `${year}-${pad2(month1To12)}`,
      label: formatShortWibMonth(year, month1To12),
      start_at: Math.max(safeFrom, monthStart),
      end_at: Math.min(safeTo, monthEnd),
    });
  }

  return {
    x_unit: 'MONTH',
    from: safeFrom,
    to: safeTo,
    buckets,
  };
}
