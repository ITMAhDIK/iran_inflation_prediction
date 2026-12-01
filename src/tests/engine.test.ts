import { solve, identityGap, rearrangement } from '../engine/quantityTheory';
import { parseNumeric, validateRange } from '../engine/validation';
import { formatValue } from '../engine/formatting';
import { computeModel, independentsOf } from '../engine/calculations';
import { reducer, initialState } from '../state/modelState';
import type { Values } from '../types/economicVariables';

const base: Values = { M: 1500, V: 2.5, P: 3, Y: 1250 };

describe('solve — four rearrangements', () => {
  it('M = PY/V', () => expect(solve('M', base)).toEqual({ ok: true, value: 1500 }));
  it('V = PY/M', () => expect(solve('V', base)).toEqual({ ok: true, value: 2.5 }));
  it('P = MV/Y', () => expect(solve('P', base)).toEqual({ ok: true, value: 3 }));
  it('Y = MV/P', () => expect(solve('Y', base)).toEqual({ ok: true, value: 1250 }));
  it('handles decimals', () => {
    const r = solve('P', { ...base, M: 0.1, V: 0.2, Y: 0.4 });
    expect(r.ok && r.value).toBeCloseTo(0.05, 12);
  });
  it('handles very large values', () => {
    const r = solve('P', { ...base, M: 1e15, V: 4, Y: 2e9 });
    expect(r.ok && r.value).toBeCloseTo(2e6, 6);
  });
  it('handles very small values', () => {
    const r = solve('M', { ...base, P: 1e-6, Y: 1e-3, V: 1e-2 });
    expect(r.ok && r.value).toBeCloseTo(1e-7, 18);
  });
  it('identity gap is ~0 for every solved unknown', () => {
    for (const u of ['M', 'V', 'P', 'Y'] as const) {
      const m = computeModel(u, { M: 731.5, V: 1.37, P: 2.2, Y: 455.5 });
      expect(identityGap(m.values)).toBeLessThan(1e-12);
    }
  });
  it('rearrangement text', () => expect(rearrangement('Y')).toBe('Y = (M × V) ÷ P'));
});

describe('solve — invalid states', () => {
  it('zero denominator', () => expect(solve('P', { ...base, Y: 0 }).ok).toBe(false));
  it('tiny denominator', () => expect(solve('P', { ...base, Y: 1e-13 }).ok).toBe(false));
  it('negative input', () => expect(solve('P', { ...base, M: -1 }).ok).toBe(false));
  it('NaN / Infinity', () => {
    expect(solve('P', { ...base, M: NaN }).ok).toBe(false);
    expect(solve('P', { ...base, V: Infinity }).ok).toBe(false);
  });
  it('overflow', () => expect(solve('P', { ...base, M: 1e300, V: 1e300, Y: 1 }).ok).toBe(false));
});

describe('validation & formatting', () => {
  it('parses decimals and rejects junk', () => {
    expect(parseNumeric('2.75')).toEqual({ ok: true, value: 2.75 });
    for (const bad of ['', 'abc', 'Infinity', '1e999', '1,5', 'NaN']) expect(parseNumeric(bad).ok).toBe(false);
  });
  it('range rules', () => {
    expect(validateRange(1, 1)).not.toBeNull();
    expect(validateRange(5, 1)).not.toBeNull();
    expect(validateRange(-1, 5)).not.toBeNull();
    expect(validateRange(0, 5)).toBeNull();
  });
  it('formats without float artifacts', () => {
    expect(formatValue(0.1 + 0.2, 'V')).toBe('0.3');
    expect(formatValue(1500, 'M')).toBe('1,500');
    expect(formatValue(1e15, 'M')).toBe('1.000e+15');
  });
});

describe('state', () => {
  it('exactly three independents, whatever the unknown', () => {
    for (const u of ['M', 'V', 'P', 'Y'] as const) {
      const ids = independentsOf(u);
      expect(ids).toHaveLength(3);
      expect(ids).not.toContain(u);
    }
  });
  it('switching unknown preserves values and ranges', () => {
    let s = reducer(initialState, { type: 'setValue', id: 'M', value: 2000 });
    s = reducer(s, { type: 'setMin', id: 'V', value: 1 });
    const before = s;
    s = reducer(s, { type: 'setUnknown', id: 'M' });
    expect(s.ranges).toEqual(before.ranges);
    expect(s.unknown).toBe('M');
    expect(s.values.P).toBeCloseTo(2000 * 2.5 / 1250, 12); // old unknown keeps its solved value
    expect(s.values.V).toBe(before.values.V);
    expect(computeModel('M', s.values).values.M).toBeCloseTo(2000, 9);
  });
  it('clamps value into a new range; rejects invalid ranges', () => {
    let s = reducer(initialState, { type: 'setMin', id: 'M', value: 2000 });
    expect(s.values.M).toBe(2000);
    expect(reducer(s, { type: 'setMax', id: 'M', value: 1000 })).toBe(s);
    expect(reducer(s, { type: 'setMin', id: 'M', value: 3000 })).toBe(s);
  });
  it('ignores edits to the unknown variable', () => {
    expect(reducer(initialState, { type: 'setValue', id: 'P', value: 5 })).toBe(initialState);
  });
});
