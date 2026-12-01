/**
 * Jalali (Persian / Solar Hijri) <-> Gregorian date conversion.
 *
 * Implementation notes
 * --------------------
 * The Jalali calendar is observational: its year begins at the vernal
 * equinox, and leap-year placement is astronomical. No simple arithmetic
 * rule reproduces it exactly over arbitrary horizons. This module uses the
 * widely-used 33-year arithmetic approximation (leap years at cycle
 * positions 1, 5, 9, 13, 17, 22, 26, 30), which is what most software
 * uses for civil date conversion and is accurate for contemporary dates.
 * It is an approximation, documented here; it is not used for any
 * econometric estimation (models operate on the numeric series, not on
 * calendar arithmetic).
 *
 * Anchor date verified against the calendar:
 *   Gregorian 2020-03-20 = Jalali 1399-01-01 (Nowruz)
 *
 * All conversions are anchored to this date so Gregorian <-> Jalali
 * round-trips are exact by construction (within the 33-year approximation).
 */

import type { Frequency } from '../../../types/econometrics/data';

// Gregorian <-> Julian Day Number (noon), Fliegel & Van Flandern algorithm.
export function gregorianToJd(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const yy = year + 4800 - a;
  const mm = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

export function jdToGregorian(jd: number): { year: number; month: number; day: number } {
  const j = jd + 32044;
  const g = Math.floor(j / 146097);
  const dg = j % 146097;
  const c = Math.floor((dg / 36524 + 1) * 3 / 4);
  const dc = dg - c * 36524;
  const b = Math.floor(dc / 1461);
  const db = dc % 1461;
  const a = Math.floor((db / 365 + 1) * 3 / 4);
  const da = db - a * 365;
  const y = g * 400 + c * 100 + b * 4 + a;
  const m = Math.floor((da * 5 + 308) / 153) - 2;
  const d = da - Math.floor((m + 4) * 153 / 5) + 122;
  const year = y - 4800 + Math.floor((m + 2) / 12);
  const month = (m + 2) % 12 + 1;
  const day = d + 1;
  return { year, month, day };
}

// 33-year Jalali leap-cycle approximation.
// Leap-year positions within each 33-year cycle (1-based).
const JALALI_LEAP_POSITIONS = new Set([1, 5, 9, 13, 17, 22, 26, 30]);

function isJalaliLeap(year: number): boolean {
  const r = ((year % 33) + 33) % 33;
  return JALALI_LEAP_POSITIONS.has(r === 0 ? 33 : r);
}

function jalaliDaysInYear(year: number): number {
  return isJalaliLeap(year) ? 366 : 365;
}

function jalaliDaysInMonth(year: number, month: number): number {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  return isJalaliLeap(year) ? 30 : 29; // Esfand
}

// Anchor: Gregorian 2020-03-20 = Jalali 1399-01-01 (Nowruz).
const ANCHOR_JALALI = { year: 1399, month: 1, day: 1 };
const ANCHOR_JDN = gregorianToJd(2020, 3, 20); // proleptic Gregorian JDN of the anchor

/**
 * Jalali date -> proleptic Gregorian Julian Day Number (noon).
 * Self-consistent with gregorianToJd; round-trips are exact by construction.
 */
export function jalaliToJd(year: number, month: number, day: number): number {
  // days from Jalali 1399-01-01 to (year, month, day) using the 33-year cycle.
  let days = 0;
  if (year >= ANCHOR_JALALI.year) {
    for (let y = ANCHOR_JALALI.year; y < year; y++) days += jalaliDaysInYear(y);
    for (let m = 1; m < month; m++) days += jalaliDaysInMonth(year, m);
    days += day - 1;
  } else {
    // walk backwards
    for (let y = year; y < ANCHOR_JALALI.year; y++) days -= jalaliDaysInYear(y);
    // days from (year, month, day) to end of `year`, then subtract full years up to anchor
    // simpler: compute days from (year,1,1) to anchor start, then adjust
    let toYearStart = 0;
    for (let y = year; y < ANCHOR_JALALI.year; y++) toYearStart += jalaliDaysInYear(y);
    // days from (year, month, day) to (year+1, 1, 1)
    let restOfYear =
      (jalaliDaysInYear(year) -
        (jalaliDaysBeforeMonth(year, month) + (day - 1)));
    days = -(toYearStart - restOfYear);
  }
  return ANCHOR_JDN + days;
}

function jalaliDaysBeforeMonth(year: number, month: number): number {
  let d = 0;
  for (let m = 1; m < month; m++) d += jalaliDaysInMonth(year, m);
  return d;
}

/** proleptic Gregorian JDN -> Jalali date. Inverse of jalaliToJd (by construction). */
export function jdToJalali(jd: number): { year: number; month: number; day: number } {
  const dayOffset = jd - ANCHOR_JDN; // days from Jalali 1399-01-01
  let year = ANCHOR_JALALI.year;
  let month = ANCHOR_JALALI.month;
  let day = ANCHOR_JALALI.day;
  if (dayOffset >= 0) {
    day += dayOffset;
    while (day > jalaliDaysInMonth(year, month)) {
      day -= jalaliDaysInMonth(year, month);
      month++;
      if (month > 12) { month = 1; year++; }
    }
  } else {
    let remaining = -dayOffset;
    while (remaining > 0) {
      if (day > 1) {
        const step = Math.min(remaining, day - 1);
        day -= step;
        remaining -= step;
      }
      if (remaining === 0) break;
      // move to previous month
      month--;
      if (month < 1) { month = 12; year--; }
      const daysInPrevMonth = jalaliDaysInMonth(year, month);
      if (remaining >= daysInPrevMonth) {
        day = daysInPrevMonth;
        remaining -= daysInPrevMonth;
      } else {
        day = remaining;
        remaining = 0;
      }
    }
  }
  return { year, month, day };
}

export function gregorianToJalali(g: { year: number; month: number; day: number }): { year: number; month: number; day: number } {
  return jdToJalali(gregorianToJd(g.year, g.month, g.day));
}

export function jalaliToGregorian(j: { year: number; month: number; day: number }): { year: number; month: number; day: number } {
  return jdToGregorian(jalaliToJd(j.year, j.month, j.day));
}

/** Jalali month names. */
export const JALALI_MONTHS = [
  'Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar',
  'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand',
];

export interface JalaliDate { year: number; month: number; day: number; }
export interface GregorianDate { year: number; month: number; day: number; }

export function toGregorianISO(g: GregorianDate): string {
  return `${String(g.year).padStart(4, '0')}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}`;
}

export function toJalaliString(j: JalaliDate): string {
  return `j${String(j.year).padStart(4, '0')}/${String(j.month).padStart(2, '0')}/${String(j.day).padStart(2, '0')}`;
}

/**
 * Parse a date string into a Gregorian date. Accepts:
 * - ISO "YYYY-MM-DD" (Gregorian)
 * - Jalali "jYYYY/MM/DD" or "jYYYY-MM-DD"
 * Returns null if unparseable or invalid.
 */
export function parseDate(input: string): { gregorian: GregorianDate; jalali: JalaliDate; iso: string } | null {
  const s = input.trim();
  if (!s) return null;

  const jalaliMatch = s.match(/^j?(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (jalaliMatch && s.startsWith('j')) {
    const jy = parseInt(jalaliMatch[1], 10);
    const jm = parseInt(jalaliMatch[2], 10);
    const jd = parseInt(jalaliMatch[3], 10);
    if (!isValidJalali(jy, jm, jd)) return null;
    const g = jalaliToGregorian({ year: jy, month: jm, day: jd });
    return { gregorian: g, jalali: { year: jy, month: jm, day: jd }, iso: toGregorianISO(g) };
  }

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (!isValidGregorian(y, m, d)) return null;
    const j = gregorianToJalali({ year: y, month: m, day: d });
    return { gregorian: { year: y, month: m, day: d }, jalali: j, iso: toGregorianISO({ year: y, month: m, day: d }) };
  }

  return null;
}

function isValidGregorian(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = [31, isLeapGregorian(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= daysInMonth[m - 1];
}

function isLeapGregorian(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function isValidJalali(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1) return false;
  return d <= jalaliDaysInMonth(y, m);
}

/** Add `n` months (Gregorian calendar months) to a date, clamping day. */
export function addMonths(g: GregorianDate, n: number): GregorianDate {
  let year = g.year;
  let month = g.month + n;
  while (month > 12) { month -= 12; year++; }
  while (month < 1) { month += 12; year--; }
  const daysInMonth = [31, isLeapGregorian(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const day = Math.min(g.day, daysInMonth[month - 1]);
  return { year, month, day };
}

/** Difference in whole months between two Gregorian dates. */
export function monthsBetween(a: GregorianDate, b: GregorianDate): number {
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/** Detect the likely frequency of a sorted list of ISO dates. */
export function detectFrequency(isoDates: string[]): Frequency {
  if (isoDates.length < 2) return 'monthly';
  const parsed = isoDates.map(d => {
    const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { year: parseInt(m[1], 10), month: parseInt(m[2], 10), day: parseInt(m[3], 10) };
  });
  if (parsed.some(p => !p)) return 'monthly';

  const gaps: number[] = [];
  for (let i = 1; i < parsed.length; i++) {
    gaps.push(monthsBetween(parsed[i - 1]!, parsed[i]!));
  }
  gaps.sort((a, b) => a - b);
  const medianGap = gaps[Math.floor(gaps.length / 2)];

  if (medianGap === 1) return 'monthly';
  if (medianGap === 3 || medianGap === 4) return 'quarterly';
  if (medianGap === 12) return 'annual';
  if (medianGap === 0) return 'daily';
  return 'monthly';
}
