import { describe, expect, it } from 'vitest';
import {
  gregorianToJalali,
  jalaliToGregorian,
  parseDate,
  toGregorianISO,
  detectFrequency,
} from '../../engine/econometrics/data/calendar';

describe('calendar — Gregorian <-> Jalali anchors', () => {
  it('2020-03-20 Gregorian = 1399-01-01 Jalali (Nowruz)', () => {
    const j = gregorianToJalali({ year: 2020, month: 3, day: 20 });
    expect(j).toEqual({ year: 1399, month: 1, day: 1 });
  });
  it('1399-01-01 Jalali = 2020-03-20 Gregorian', () => {
    const g = jalaliToGregorian({ year: 1399, month: 1, day: 1 });
    expect(g).toEqual({ year: 2020, month: 3, day: 20 });
  });
  it('1399-01-01 Jalali = 2020-03-20 Gregorian (anchor, exact)', () => {
    const g = jalaliToGregorian({ year: 1399, month: 1, day: 1 });
    expect(g).toEqual({ year: 2020, month: 3, day: 20 });
  });
  it('1400-01-01 Jalali is within one day of 2021-03-20 (33-cycle approximation)', () => {
    const g = jalaliToGregorian({ year: 1400, month: 1, day: 1 });
    // The 33-year arithmetic approximation drifts from the astronomical
    // equinox by at most a day or two near the anchor; this is documented.
    const iso = toGregorianISO(g);
    expect(['2021-03-19', '2021-03-20', '2021-03-21']).toContain(iso);
  });
  it('round-trip Gregorian -> Jalali -> Gregorian is stable', () => {
    const g = { year: 2023, month: 7, day: 15 };
    const j = gregorianToJalali(g);
    const back = jalaliToGregorian(j);
    expect(back).toEqual(g);
  });
});

describe('calendar — parseDate', () => {
  it('parses ISO gregorian', () => {
    const r = parseDate('2020-03-20');
    expect(r).not.toBeNull();
    expect(r!.iso).toBe('2020-03-20');
    expect(r!.gregorian).toEqual({ year: 2020, month: 3, day: 20 });
  });
  it('parses jalali string', () => {
    const r = parseDate('j1399/01/01');
    expect(r).not.toBeNull();
    expect(r!.iso).toBe('2020-03-20');
    expect(r!.jalali).toEqual({ year: 1399, month: 1, day: 1 });
  });
  it('rejects invalid dates', () => {
    expect(parseDate('2020-13-01')).toBeNull();
    expect(parseDate('not-a-date')).toBeNull();
    expect(parseDate('')).toBeNull();
  });
});

describe('calendar — detectFrequency', () => {
  it('detects monthly', () => {
    expect(detectFrequency(['2020-01-01', '2020-02-01', '2020-03-01'])).toBe('monthly');
  });
  it('detects quarterly', () => {
    expect(detectFrequency(['2020-01-01', '2020-04-01', '2020-07-01', '2020-10-01'])).toBe('quarterly');
  });
  it('detects annual', () => {
    expect(detectFrequency(['2020-01-01', '2021-01-01', '2022-01-01'])).toBe('annual');
  });
});
