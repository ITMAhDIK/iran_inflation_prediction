import { describe, expect, it } from 'vitest';
import { applyTransformation } from '../../engine/econometrics/data/transformations';
import { buildAlignedSeries } from '../../engine/econometrics/data/schema';
import type { SeriesMetadata } from '../../types/econometrics/data';

function series(values: (number | null)[]): ReturnType<typeof buildAlignedSeries> {
  const dates = values.map((_, i) => `2020-${String(i + 1).padStart(2, '0')}-01`);
  const meta: SeriesMetadata = {
    id: 'cpi', name: 'CPI', frequency: 'monthly', kind: 'gregorian',
    startDate: dates[0], endDate: dates[dates.length - 1],
    observationCount: dates.length, missingCount: 0, transformationHistory: ['raw'],
  };
  return buildAlignedSeries('cpi', dates.map((d, i) => ({ date: d, kind: 'gregorian', value: values[i] })), meta);
}

describe('transformations — correctness', () => {
  it('log: null for non-positive, log otherwise', () => {
    const s = series([1, Math.E, 0, -1, null, 10]);
    const r = applyTransformation(s, { kind: 'log' });
    expect(r.series.values[0]).toBeCloseTo(0, 10);
    expect(r.series.values[1]).toBeCloseTo(1, 10);
    expect(r.series.values[2]).toBeNull();
    expect(r.series.values[3]).toBeNull();
    expect(r.series.values[4]).toBeNull();
    expect(r.series.values[5]).toBeCloseTo(Math.log(10), 10);
  });
  it('diff: leading null, then differences', () => {
    const s = series([10, 12, 12, 15]);
    const r = applyTransformation(s, { kind: 'diff' });
    expect(r.series.values[0]).toBeNull();
    expect(r.series.values[1]).toBe(2);
    expect(r.series.values[2]).toBe(0);
    expect(r.series.values[3]).toBe(3);
    expect(r.droppedLeadingObs).toBe(1);
  });
  it('pctChange: null for zero/negative base', () => {
    const s = series([100, 110, 0, 5]);
    const r = applyTransformation(s, { kind: 'pctChange' });
    expect(r.series.values[0]).toBeNull();
    expect(r.series.values[1]).toBeCloseTo(10, 10);
    expect(r.series.values[2]).toBeCloseTo(-100, 10); // 110 -> 0 is a 100% decline
    expect(r.series.values[3]).toBeNull(); // base is 0 (previous value)
  });
  it('yoy: null for first periods', () => {
    const s = series([100, 105, 110, 115, 120, 125, 130, 135, 140, 145, 150, 155, 160]);
    const r = applyTransformation(s, { kind: 'yoy', periods: 12 });
    expect(r.series.values[11]).toBeNull(); // index 11 < 12
    expect(r.series.values[12]).toBeCloseTo(((160 / 100) - 1) * 100, 10);
    expect(r.droppedLeadingObs).toBe(12);
  });
  it('annualizedMonthly: null for non-positive base', () => {
    const s = series([100, 110, 0, 5]);
    const r = applyTransformation(s, { kind: 'annualizedMonthly' });
    expect(r.series.values[0]).toBeNull();
    expect(r.series.values[1]).toBeCloseTo(100 * (Math.pow(110 / 100, 12) - 1), 10);
    expect(r.series.values[2]).toBeCloseTo(-100, 10); // 110 -> 0
    expect(r.series.values[3]).toBeNull(); // base is 0
  });
  it('positivePartialSum: only positive changes accumulate', () => {
    const s = series([100, 105, 103, 108]); // changes: +5, -2, +5
    const r = applyTransformation(s, { kind: 'positivePartialSum' });
    expect(r.series.values[0]).toBeNull();
    expect(r.series.values[1]).toBeCloseTo(5, 10);
    expect(r.series.values[2]).toBeCloseTo(5, 10); // -2 contributes 0
    expect(r.series.values[3]).toBeCloseTo(10, 10);
  });
  it('negativePartialSum: negative changes accumulate with sign preserved', () => {
    const s = series([100, 105, 103, 108]); // changes: +5, -2, +5
    const r = applyTransformation(s, { kind: 'negativePartialSum' });
    expect(r.series.values[0]).toBeNull();
    expect(r.series.values[1]).toBeCloseTo(0, 10); // +5 contributes 0
    expect(r.series.values[2]).toBeCloseTo(-2, 10);
    expect(r.series.values[3]).toBeCloseTo(-2, 10); // +5 contributes 0
  });
  it('standardize: zero mean, unit variance', () => {
    const s = series([1, 2, 3, 4, 5]);
    const r = applyTransformation(s, { kind: 'standardize' });
    const vals = r.series.values.filter((v): v is number => v !== null);
    const mean = vals.reduce((a: number, b: number) => a + b, 0) / vals.length;
    expect(mean).toBeCloseTo(0, 10);
    const sd = Math.sqrt(vals.reduce((a: number, b: number) => a + Math.pow(b - mean, 2), 0) / vals.length);
    expect(sd).toBeCloseTo(1, 10);
  });
  it('source series is not mutated', () => {
    const s = series([10, 20, 30]);
    const before = [...s.values];
    applyTransformation(s, { kind: 'diff' });
    expect(s.values).toEqual(before);
  });
});
