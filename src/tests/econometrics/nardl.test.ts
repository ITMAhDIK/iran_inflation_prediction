import { describe, expect, it } from 'vitest';
import { nardlEstimate } from '../../engine/econometrics/models/nardl/nardl';

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

describe('nardl — synthetic asymmetric parameter recovery', () => {
  it('recovers asymmetric long-run multipliers and detects asymmetry', () => {
    const rng = mulberry32(99);
    const n = 3000;
    const p = 1;
    const q = 0;
    const rhoTrue = -0.5;
    const thetaPlusTrue = 2.0;   // -> LR+ = 4
    const thetaMinusTrue = 0.5;  // -> LR- = 1

    const x: number[] = [0];
    for (let t = 1; t < n; t++) {
      x.push(x[t - 1] + 0.1 + 0.5 * randn(rng)); // random walk with drift
    }
    const xp: number[] = [0];
    const xm: number[] = [0];
    for (let t = 1; t < n; t++) {
      const d = x[t] - x[t - 1];
      xp.push(xp[t - 1] + (d > 0 ? d : 0));
      xm.push(xm[t - 1] + (d < 0 ? d : 0));
    }
    const y: number[] = [0];
    for (let t = 1; t < n; t++) {
      y[t] = rhoTrue * y[t - 1] + thetaPlusTrue * xp[t - 1] + thetaMinusTrue * xm[t - 1] + 0.3 * randn(rng);
    }

    const res = nardlEstimate(y, x, { p, q, intercept: false });
    expect(res.ols.identified).toBe(true);
    const rhoECM = rhoTrue - 1; // because y_t = rhoTrue*y_{t-1} + ... => Δy_t = (rhoTrue-1)y_{t-1}+...
    expect(res.stable).toBe(true);
    expect(res.rho).toBeCloseTo(rhoECM, 1);
    expect(res.thetaPlus).toBeCloseTo(thetaPlusTrue, 1);
    expect(res.thetaMinus).toBeCloseTo(thetaMinusTrue, 1);
    expect(res.longRunPlus).toBeCloseTo(-thetaPlusTrue / rhoECM, 1);
    expect(res.longRunMinus).toBeCloseTo(-thetaMinusTrue / rhoECM, 1);
    // Asymmetry: LR+ != LR-.
    expect(res.longRunPlus!).toBeGreaterThan(res.longRunMinus!);
    // Short-run impact: deltaPlus_0 / deltaMinus_0 (contemporaneous, none in DGP -> approx 0).
    expect(Number.isFinite(res.shortRunPlus)).toBe(true);
    expect(Number.isFinite(res.shortRunMinus)).toBe(true);
    // Long-run asymmetry test significant.
    expect(res.longRunAsymmetry?.significantAt5).toBe(true);
    // Dynamic multipliers present.
    expect(res.dynamicMultiplierPlus.length).toBeGreaterThan(0);
    expect(res.dynamicMultiplierMinus.length).toBeGreaterThan(0);

    // The default intercept specification must also be identified; this catches
    // accidental duplication of the constant in both the design and OLS wrapper.
    const withIntercept = nardlEstimate(y, x, { p, q, intercept: true });
    expect(withIntercept.ols.identified).toBe(true);
    expect(withIntercept.ols.coefficients).toHaveLength(withIntercept.ols.k);
  });

  it('rejects mismatched, non-finite and invalid-lag inputs', () => {
    expect(nardlEstimate([1, 2, 3, 4, 5, 6], [1, 2, 3], { p: 1, q: 1 }).ols.identified).toBe(false);
    expect(nardlEstimate([1, 2, NaN, 4, 5, 6], [1, 2, 3, 4, 5, 6], { p: 1, q: 1 }).ols.identified).toBe(false);
    expect(nardlEstimate([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, Infinity, 6], { p: 1, q: 1 }).ols.identified).toBe(false);
    expect(nardlEstimate([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6], { p: -1, q: 1 }).ols.identified).toBe(false);
  });

  it('reports not-identified for too-short samples', () => {
    const res = nardlEstimate([1, 2, 3], [1, 2, 3], { p: 1, q: 1 });
    expect(res.ols.identified).toBe(false);
  });
});
