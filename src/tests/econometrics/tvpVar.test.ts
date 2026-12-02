import { describe, expect, it } from 'vitest';
import { tvpVarEstimate } from '../../engine/econometrics/models/tvpVar/tvpVar';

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

describe('TVP-VAR-SV — synthetic time-varying coefficients', () => {
  it('runs and produces time-varying coefficient estimates', () => {
    const rng = mulberry32(7);
    const T = 400;
    // True time-varying AR(1): y_t = beta0 + beta1_t * y_{t-1} + sigma_t e_t
    // beta1_t drifts from 0.4 to 0.7; sigma_t drifts upward.
    const beta1: number[] = [];
    let b = 0.4;
    for (let t = 0; t < T; t++) { beta1.push(b); b += 0.00075 + 0.001 * randn(rng); }
    const logh: number[] = [];
    let lh = -2;
    for (let t = 0; t < T; t++) { logh.push(lh); lh += 0.002 + 0.005 * randn(rng); }

    const y: number[] = [0];
    const X: number[][] = [[1, 0]]; // [intercept, y_{t-1}]
    for (let t = 1; t < T; t++) {
      const sigma = Math.exp(0.5 * logh[t]);
      const val = 0 + beta1[t] * y[t - 1] + sigma * randn(rng);
      y.push(val);
      X.push([1, y[t - 1]]);
    }
    const Y = y.map(v => [v]);

    const res = tvpVarEstimate(Y, X, { nEq: 1, lags: 1, nBurn: 100, nKeep: 40, seed: 123 });
    expect(res.converged).toBe(false); // convergence is not certified without multi-chain diagnostics
    expect(res.warnings.some(w => w.includes('R-hat/ESS'))).toBe(true);
    expect(Number.isNaN(res.logPredictiveLikelihood)).toBe(true);
    expect(res.nDraws).toBeGreaterThan(0);
    // Coefficients should vary over time (not constant).
    const first = res.coefficients.posteriorMean[0][0];
    const last = res.coefficients.posteriorMean[T - 1][0];
    let changed = false;
    for (let t = 1; t < T; t++) {
      for (let k = 0; k < 2; k++) {
        if (Math.abs(res.coefficients.posteriorMean[t][0][k] - res.coefficients.posteriorMean[t - 1][0][k]) > 1e-6) changed = true;
      }
    }
    expect(changed).toBe(true);
    // Latest AR coefficient should be finite and in a broad plausible range
    // (short MCMC run; precise recovery needs more draws).
    const latestAR = res.coefficients.latest[0][1];
    expect(Number.isFinite(latestAR)).toBe(true);
    expect(latestAR).toBeGreaterThan(-2);
    expect(latestAR).toBeLessThan(2);
    // Volatility posterior mean should be positive.
    for (let t = 0; t < T; t++) expect(res.volatility.posteriorMeanStd[t][0]).toBeGreaterThan(0);
  });
});
