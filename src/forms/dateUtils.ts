/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Date/time parsing, validation, and display formatting for `datetime` form fields.
 */

import type { DateTimeFormat } from './types';

interface ParsedDateParts {
  year?: number;
  month?: number;
  day?: number;
  hour: number;
  minute: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseTimePart(timeStr: string): { hour: number; minute: number } | null {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (!m) return null;
  const hour = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function parseDateParts(raw: string, mode: DateTimeFormat, preferredFormat?: string): ParsedDateParts | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (mode === 'time') {
    const t = parseTimePart(trimmed);
    if (t) return { hour: t.hour, minute: t.minute };
    // Allow ISO datetime strings passed to a time field by extracting time component
    const isoTime = trimmed.match(/[T ](\d{1,2}:\d{2}(?::\d{2})?)$/);
    if (isoTime) {
      const tp = parseTimePart(isoTime[1]);
      if (tp) return { hour: tp.hour, minute: tp.minute };
    }
    return null;
  }

  // Split optional time component (T14:39 or 14:39)
  let datePart = trimmed;
  let hour = 0;
  let minute = 0;
  const dtMatch = trimmed.match(/^(.+?)[T ](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)$/);
  if (dtMatch) {
    datePart = dtMatch[1].trim();
    const timeOnly = dtMatch[2].replace(/(?:Z|[+-]\d{2}:?\d{2})$/, '');
    const t = parseTimePart(timeOnly);
    if (!t) return null;
    hour = t.hour;
    minute = t.minute;
  }

  // 1. ISO date: YYYY-MM-DD
  const isoMatch = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
    return { year, month, day, hour, minute };
  }

  // 2. Slash or dash separated DD/MM/YYYY or MM/DD/YYYY
  const dmyMatch = datePart.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const a = parseInt(dmyMatch[1], 10);
    const b = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    const preferMdy = Boolean(preferredFormat && /^M{1,2}[/-]D{1,2}/i.test(preferredFormat.trim()));

    let day: number;
    let month: number;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      month = a;
      day = b;
    } else if (preferMdy) {
      month = a;
      day = b;
    } else {
      // Default to DD/MM/YYYY for ambiguous dates like 05/12/2026
      day = a;
      month = b;
    }

    if (!isValidCalendarDate(year, month, day)) return null;
    return { year, month, day, hour, minute };
  }

  return null;
}

/**
 * Parses and normalizes host/user input into the canonical HTML input value format:
 * - `'date'`: `YYYY-MM-DD`
 * - `'time'`: `HH:mm`
 * - `'datetime'`: `YYYY-MM-DDTHH:mm`
 * Returns `''` for empty inputs, or `null` when the input cannot be parsed as a valid date/time.
 */
export function normalizeDateTimeValue(
  value: unknown,
  mode: DateTimeFormat = 'datetime',
  preferredFormat?: string
): string | null {
  if (value === undefined || value === null || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const yyyy = value.getFullYear();
    const mm = pad2(value.getMonth() + 1);
    const dd = pad2(value.getDate());
    const hh = pad2(value.getHours());
    const min = pad2(value.getMinutes());
    if (mode === 'date') return `${yyyy}-${mm}-${dd}`;
    if (mode === 'time') return `${hh}:${min}`;
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }
  if (typeof value !== 'string') return null;
  if (value.trim() === '') return '';

  const parsed = parseDateParts(value, mode, preferredFormat);
  if (!parsed) return null;

  if (mode === 'time') {
    return `${pad2(parsed.hour)}:${pad2(parsed.minute)}`;
  }

  const yyyy = String(parsed.year!).padStart(4, '0');
  const mm = pad2(parsed.month!);
  const dd = pad2(parsed.day!);
  if (mode === 'date') {
    return `${yyyy}-${mm}-${dd}`;
  }
  return `${yyyy}-${mm}-${dd}T${pad2(parsed.hour)}:${pad2(parsed.minute)}`;
}

/**
 * Formats a canonical (or parseable) date/time value for UI display and PDF export.
 * Supports tokens `YYYY`, `DD`, `MMM`, `MM`, `HH`, `mm` (e.g. `'DD/MM/YYYY'`, `'MM/DD/YYYY'`, `'DD MMM YYYY'`).
 */
export function formatDateTimeDisplay(
  value: unknown,
  mode: DateTimeFormat = 'datetime',
  displayFormat?: string
): string {
  if (value === undefined || value === null || value === '') return '';
  const canonical = normalizeDateTimeValue(value, mode, displayFormat);
  if (!canonical) return '';

  if (mode === 'time') {
    return canonical;
  }

  const parsed = parseDateParts(canonical, mode, displayFormat);
  if (!parsed || parsed.year === undefined || parsed.month === undefined || parsed.day === undefined) {
    return canonical;
  }

  if (!displayFormat) {
    return canonical;
  }

  const YYYY = String(parsed.year).padStart(4, '0');
  const DD = pad2(parsed.day);
  const MM = pad2(parsed.month);
  const MMM = MONTH_NAMES[parsed.month - 1] ?? MM;
  const HH = pad2(parsed.hour);
  const mm = pad2(parsed.minute);

  const hasTimeToken = /HH|mm/.test(displayFormat);
  let formatted = displayFormat
    .replace(/YYYY/g, YYYY)
    .replace(/MMM/g, MMM)
    .replace(/MM/g, MM)
    .replace(/DD/g, DD)
    .replace(/HH/g, HH)
    .replace(/mm/g, mm);

  if (mode === 'datetime' && !hasTimeToken) {
    formatted = `${formatted} ${HH}:${mm}`;
  }
  return formatted;
}
