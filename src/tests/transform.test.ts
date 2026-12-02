import { describe, expect, it } from 'vitest';
import { DEFAULT_MODE, type OutputMode, pctChange, toOutput, toOutputValues, formatPct, DEFAULT_BASELINE } from '../engine/transform';
import type { Values } from '../types/economicVariables';

describe('pctChange — percentage change from reference period', () => {
  it('computes ((current / reference) - 1) × 100 for growth', () => {
    expect(pctChange(110, 100)).toBeCloseTo(10, 10);
    expect(pctChange(150, 100)).toBeCloseTo(50, 10);
  });
  it('computes negative change for decline', () => {
    expect(pctChange(90, 100)).toBeCloseTo(-10, 10);
    expect(pctChange(50, 100)).toBeCloseTo(-50, 10);
  });
  it('returns zero when current equals reference', () => {
    expect(pctChange(100, 100)).toBe(0);
  });
  it('handles negative economic values', () => {
    expect(pctChange(-110, -100)).toBeCloseTo(10, 10);
    expect(pctChange(-90, -100)).toBeCloseTo(-10, 10);
  });
  it('handles a zero current value safely', () => {
    expect(pctChange(0, 100)).toBe(-100);
  });
  it('handles a zero denominator safely (no Infinity / throw)', () => {
    expect(Number.isNaN(pctChange(100, 0))).toBe(true);
    expect(Number.isNaN(pctChange(0, 0))).toBe(true);
  });
  it('handles non-finite inputs safely', () => {
    expect(Number.isNaN(pctChange(NaN, 100))).toBe(true);
    expect(Number.isNaN(pctChange(100, NaN))).toBe(true);
    expect(Number.isNaN(pctChange(Infinity, 100))).toBe(true);
  });
  it('uses year-over-year reference (12 periods earlier) via caller-supplied baseline', () => {
    const ref12MonthsAgo = 200;
    const current = 250;
    expect(pctChange(current, ref12MonthsAgo)).toBeCloseTo(25, 10);
  });
});

describe('toOutput — canonical levels preserved, percentage derived', () => {
  const baseline: Values = { M: 1500, V: 2.5, P: 3, Y: 1250 };

  it('absolute mode returns the level unchanged', () => {
    expect(toOutput(3000, 'M', 'absolute', baseline)).toBe(3000);
    expect(toOutput(6, 'P', 'absolute', baseline)).toBe(6);
  });
  it('percentage mode returns change from baseline', () => {
    expect(toOutput(3000, 'M', 'percentage', baseline)).toBeCloseTo(100, 10); // (3000/1500 - 1) * 100
    expect(toOutput(6, 'P', 'percentage', baseline)).toBeCloseTo(100, 10); // (6/3 - 1) * 100
    expect(toOutput(750, 'M', 'percentage', baseline)).toBeCloseTo(-50, 10); // (750/1500 - 1) * 100
    expect(toOutput(1500, 'M', 'percentage', baseline)).toBe(0);
  });
  it('missing baseline variable yields NaN rather than throwing', () => {
    expect(Number.isNaN(toOutput(3000, 'M', 'percentage', {} as Values))).toBe(true);
  });
});

describe('toOutputValues — whole record conversion', () => {
  const baseline: Values = { M: 1500, V: 2.5, P: 3, Y: 1250 };
  const values: Values = { M: 3000, V: 5, P: 6, Y: 1250 };

  it('converts every variable consistently in percentage mode', () => {
    const out = toOutputValues(values, 'percentage', baseline);
    expect(out.M).toBeCloseTo(100, 10);
    expect(out.V).toBeCloseTo(100, 10);
    expect(out.P).toBeCloseTo(100, 10);
    expect(out.Y).toBe(0);
  });
  it('absolute mode preserves all levels', () => {
    const out = toOutputValues(values, 'absolute', baseline);
    expect(out).toEqual(values);
  });
});

describe('formatPct — presentation-only percentage rendering', () => {
  it('renders signed percentages with two decimals', () => {
    expect(formatPct(10)).toBe('+10.00%');
    expect(formatPct(-5)).toBe('−5.00%');
    expect(formatPct(0)).toBe('+0.00%');
  });
  it('renders a fallback for non-finite values', () => {
    expect(formatPct(NaN)).toBe('—');
    expect(formatPct(Infinity)).toBe('—');
  });
});

describe('DEFAULT_MODE and DEFAULT_BASELINE', () => {
  it('defaults to absolute mode', () => {
    const mode: OutputMode = DEFAULT_MODE;
    expect(mode).toBe('absolute');
  });
  it('baseline contains all four variables', () => {
    for (const id of ['M', 'V', 'P', 'Y'] as const) {
      expect(DEFAULT_BASELINE.values[id]).toBeDefined();
    }
  });
});


describe('percentage-mode control conversions', () => {
  const baseline: Values = { M: 1500, V: 2.5, P: 3, Y: 1250 };

  it('converts displayed percentage changes back to canonical levels', async () => {
    const { fromOutput } = await import('../engine/transform');
    expect(fromOutput(100, 'M', 'percentage', baseline)).toBe(3000);
    expect(fromOutput(-50, 'V', 'percentage', baseline)).toBe(1.25);
    expect(fromOutput(100, 'P', 'percentage', baseline)).toBe(6);
    expect(fromOutput(0, 'Y', 'percentage', baseline)).toBe(1250);
  });

  it('round-trips valid percentage changes', async () => {
    const { fromPctChange } = await import('../engine/transform');
    for (const change of [-100, -75.5, -0.01, 0, 25.25, 300]) {
      const level = fromPctChange(change, baseline.M);
      expect(pctChange(level, baseline.M)).toBeCloseTo(change, 10);
    }
  });

  it('rejects percentage changes below -100 and non-positive baselines', async () => {
    const { fromPctChange } = await import('../engine/transform');
    expect(Number.isNaN(fromPctChange(-100.01, 1500))).toBe(true);
    expect(Number.isNaN(fromPctChange(10, 0))).toBe(true);
  });
});
