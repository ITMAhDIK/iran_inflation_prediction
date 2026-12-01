import { describe, expect, it } from 'vitest';
import { formatValue, formatMoney, rawValue } from '../engine/formatting';
import type { OutputMode } from '../engine/transform';

const baseline = { M: 1500, V: 2.5, P: 3, Y: 1250 };

describe('formatMoney — currency and K/M/B/T/Q unit scaling', () => {
  it('formats thousands with K', () => {
    expect(formatMoney(1500)).toBe('$1.5K');
    expect(formatMoney(2000)).toBe('$2K');
  });
  it('formats millions with M', () => {
    expect(formatMoney(850000000)).toBe('$850M');
    expect(formatMoney(1500000)).toBe('$1.5M');
  });
  it('formats billions with B', () => {
    expect(formatMoney(1500000000)).toBe('$1.5B');
    expect(formatMoney(2450000000)).toBe('$2.45B');
  });
  it('formats trillions with T', () => {
    expect(formatMoney(2450000000000)).toBe('$2.45T');
    expect(formatMoney(1000000000000)).toBe('$1T');
  });
  it('formats quadrillions with Q', () => {
    expect(formatMoney(1e15)).toBe('$1Q');
    expect(formatMoney(3.7e15)).toBe('$3.7Q');
  });
  it('does not apply a unit below one thousand', () => {
    expect(formatMoney(500)).toBe('$500');
    expect(formatMoney(999)).toBe('$999');
  });
  it('preserves the sign for negative monetary values', () => {
    expect(formatMoney(-1500)).toBe('−$1.5K');
    expect(formatMoney(-2450000000000)).toBe('−$2.45T');
  });
  it('handles very small monetary values', () => {
    expect(formatMoney(0.01)).toBe('$0.01');
    expect(formatMoney(0.001)).toBe('$0'); // rounds to zero at presentation only
  });
  it('does not round the underlying value (presentation only)', () => {
    expect(formatMoney(1234.567)).toBe('$1.23K'); // presentation rounding
  });
});

describe('formatValue — absolute mode (default)', () => {
  it('leaves absolute values unchanged for plain variables', () => {
    expect(formatValue(1500, 'M')).toBe('$1.5K'); // monetary
    expect(formatValue(2.5, 'V')).toBe('2.5'); // dimensionless
    expect(formatValue(3, 'P')).toBe('3'); // index
    expect(formatValue(1250, 'Y')).toBe('1,250'); // output units
  });
  it('never applies monetary units to non-monetary indicators', () => {
    expect(formatValue(1500, 'V')).not.toContain('$');
    expect(formatValue(1500, 'P')).not.toContain('$');
    expect(formatValue(1500, 'Y')).not.toContain('$');
  });
  it('applies monetary units only to monetary variables', () => {
    expect(formatValue(1500, 'M')).toContain('$');
  });
  it('handles very large plain values with exponential notation', () => {
    expect(formatValue(1e15, 'M')).toBe('$1Q'); // monetary takes precedence
    expect(formatValue(1e15, 'Y')).toBe('1.000e+15');
  });
  it('handles very small decimal values', () => {
    expect(formatValue(0.0001, 'V')).toBe('0.0001');
    expect(formatValue(0.1 + 0.2, 'V')).toBe('0.3');
  });
  it('returns a dash for non-finite values', () => {
    expect(formatValue(NaN, 'M')).toBe('—');
    expect(formatValue(Infinity, 'M')).toBe('—');
  });
  it('rawValue removes floating-point noise for editing', () => {
    expect(rawValue(0.1 + 0.2)).toBe('0.3');
  });
});

describe('formatValue — percentage change mode', () => {
  it('renders percentage change from baseline for every variable', () => {
    expect(formatValue(3000, 'M', 'percentage', baseline)).toBe('+100.00%');
    expect(formatValue(750, 'M', 'percentage', baseline)).toBe('−50.00%');
    expect(formatValue(6, 'P', 'percentage', baseline)).toBe('+100.00%');
    expect(formatValue(1250, 'Y', 'percentage', baseline)).toBe('+0.00%');
  });
  it('does not append a percent sign to absolute levels', () => {
    expect(formatValue(3000, 'M', 'absolute', baseline)).toBe('$3K');
  });
  it('handles a zero baseline safely (no Infinity)', () => {
    const zeroBaseline = { M: 0, V: 0, P: 0, Y: 0 };
    expect(formatValue(100, 'M', 'percentage', zeroBaseline)).toBe('—');
  });
  it('switching modes does not alter the underlying level', () => {
    const level = 3000;
    expect(formatValue(level, 'M', 'absolute', baseline)).toBe('$3K');
    expect(formatValue(level, 'M', 'percentage', baseline)).toBe('+100.00%');
  });
});
