import { describe, expect, it } from 'vitest';
import { ols } from '../../engine/econometrics/core/regression';

describe('regression — OLS', () => {
  it('recovers slope and intercept on perfect linear data', () => {
    const x = [1, 2, 3, 4, 5].map(v => [v]);
    const y = [2, 4, 6, 8, 10]; // y = 2x
    const r = ols(x, y);
    expect(r.identified).toBe(true);
    expect(r.coefficients[0]).toBeCloseTo(0, 8); // intercept
    expect(r.coefficients[1]).toBeCloseTo(2, 8); // slope
    expect(r.rSquared).toBeCloseTo(1, 8);
  });
  it('recovers known coefficients with intercept', () => {
    const x = [1, 2, 3, 4, 5, 6].map(v => [v]);
    const y = [3.5, 5, 6.5, 8, 9.5, 11]; // y = 1 + 1.5x
    const r = ols(x, y);
    expect(r.coefficients[0]).toBeCloseTo(2, 6);
    expect(r.coefficients[1]).toBeCloseTo(1.5, 6);
    expect(r.rSquared).toBeCloseTo(1, 6);
  });
  it('reports standard errors and p-values', () => {
    const x = [1, 2, 3, 4, 5].map(v => [v]);
    const y = [2, 4, 5.5, 8, 10.1]; // noisy y ~ 2x
    const r = ols(x, y);
    expect(r.identified).toBe(true);
    expect(r.standardErrors.length).toBe(2);
    expect(r.tStats.length).toBe(2);
    expect(r.pValues.length).toBe(2);
    expect(r.n).toBe(5);
    expect(r.k).toBe(2);
  });
  it('detects insufficient observations', () => {
    const x = [[1], [2]];
    const y = [3, 4];
    const r = ols(x, y); // n=2, k=2 (intercept+slope), df=0 -> not identified
    expect(r.identified).toBe(false);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('detects perfect collinearity', () => {
    const x = [1, 2, 3, 4].map(v => [v, 2 * v]); // col2 = 2*col1
    const y = [3, 5, 7, 9];
    const r = ols(x, y);
    expect(r.identified).toBe(false);
  });
});
