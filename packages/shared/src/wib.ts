/**
 * Shared Asia/Jakarta (WIB, UTC+7) date and time utilities across packages.
 */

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

export function pad2(n: number): string {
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

/** Returns today's YYYY-MM-DD calendar string in Asia/Jakarta (+07:00). */
export function todayWibDateStr(nowMs = Date.now()): string {
  const p = getWibParts(nowMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Returns Unix ms for 00:00:00.000 WIB of the day containing `timestampMs`. */
export function startOfWibDay(timestampMs: number): number {
  const p = getWibParts(timestampMs);
  return Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0) - WIB_OFFSET_MS;
}

/** Returns Unix ms for 00:00:00.000 WIB on the 1st day of the WIB month containing `nowMs`. */
export function getWibMonthStartMs(nowMs = Date.now()): number {
  const p = getWibParts(nowMs);
  return Date.UTC(p.year, p.month - 1, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
}

/** Checks whether two Unix timestamps fall on the same WIB calendar date. */
export function isSameWibDay(timestampMs: number, referenceMs = Date.now()): boolean {
  return todayWibDateStr(timestampMs) === todayWibDateStr(referenceMs);
}

/** Converts YYYY-MM-DD in Asia/Jakarta (+07:00) to Unix ms start of day (00:00:00.000). */
export function dateStrToWibStartMs(dateStr: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return undefined;
  return (
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0) -
    WIB_OFFSET_MS
  );
}

/** Converts YYYY-MM-DD in Asia/Jakarta (+07:00) to Unix ms end of day (23:59:59.999). */
export function dateStrToWibEndMs(dateStr: string): number | undefined {
  const start = dateStrToWibStartMs(dateStr);
  if (start === undefined) return undefined;
  return start + DAY_MS - 1;
}

/** Formats Unix ms as `YYYY-MM-DDTHH:mm` in WIB for HTML `datetime-local` inputs. */
export function toWibDatetimeLocal(ms: number): string {
  const p = getWibParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Parses `YYYY-MM-DDTHH:mm` interpreted as WIB (+07:00) into Unix ms. */
export function fromWibDatetimeLocal(val: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(val.trim());
  if (!match) return Number.NaN;
  return (
    Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      0,
      0
    ) - WIB_OFFSET_MS
  );
}
