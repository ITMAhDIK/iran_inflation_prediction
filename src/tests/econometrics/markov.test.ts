import { describe, expect, it } from 'vitest';
import { msArxEstimate } from '../../engine/econometrics/models/markovSwitching/msArx';

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  // Box-Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return z;
}

describe('markov-switching — synthetic parameter recovery', () => {
  it('recovers a known 2-regime MS-AR(1) process', () => {
    const rng = mulberry32(12345);
    const n = 2000;
    const p = 1;
    const nRegimes = 2;
    // True parameters.
    const trueRegimes = [
      { c: 1.0, phi: [0.5], sigma: 1.0, meanInflation: 2.0 },     // low inflation
      { c: 5.0, phi: [0.8], sigma: 2.0, meanInflation: 25.0 },    // high inflation
    ];
    const PTrue = [[0.9, 0.1], [0.15, 0.85]];

    // Simulate regime path.
    const states: number[] = [0];
    for (let t = 1; t < n; t++) {
      const sPrev = states[t - 1];
      states.push(rng() < PTrue[sPrev][0] ? 0 : 1);
    }
    const y: number[] = [];
    y.push(3); // initial
    for (let t = 1; t < n; t++) {
      const s = states[t];
      const rg = trueRegimes[s];
      y.push(rg.c + rg.phi[0] * y[t - 1] + rg.sigma * randn(rng));
    }
    const X: number[][] = y.map(() => []);

    const res = msArxEstimate(y, X, { p, nRegimes });
    expect(res.identified).toBe(true);
    expect(res.regimes.length).toBe(2);
    // Regimes ordered low -> high mean inflation.
    expect(res.regimes[0].meanInflation).toBeLessThan(res.regimes[1].meanInflation);
    // Parameter recovery within reasonable tolerance.
    const low = res.regimes[0];
    const high = res.regimes[1];
    expect(low.c).toBeCloseTo(trueRegimes[0].c, 0);
    expect(high.c).toBeCloseTo(trueRegimes[1].c, 0);
    expect(low.phi[0]).toBeCloseTo(trueRegimes[0].phi[0], 1);
    expect(high.phi[0]).toBeCloseTo(trueRegimes[1].phi[0], 1);
    // Transition matrix recovered.
    expect(res.transition[0][0]).toBeCloseTo(PTrue[0][0], 1);
    expect(res.transition[1][1]).toBeCloseTo(PTrue[1][1], 1);
    // Filtered/smoothed probabilities valid.
    for (let t = p; t < n; t++) {
      const fsum = res.filtered[t].reduce((a, b) => a + b, 0);
      const ssum = res.smoothed[t].reduce((a, b) => a + b, 0);
      expect(fsum).toBeCloseTo(1, 6);
      expect(ssum).toBeCloseTo(1, 6);
    }
    expect(res.expectedDuration.length).toBe(2);
    expect(Number.isFinite(res.logLik)).toBe(true);
    expect(Number.isFinite(res.aic)).toBe(true);
  });

  it('rejects non-finite observations and malformed exogenous matrices', () => {
    expect(msArxEstimate([1, 2, NaN, 4, 5, 6], [], { p: 1 }).identified).toBe(false);
    expect(msArxEstimate([1, 2, 3, 4, 5, 6], [[1], [2]], { p: 1 }).identified).toBe(false);
    expect(msArxEstimate([1, 2, 3, 4, 5, 6], [[1], [2], [3], [4], [5], [Infinity]], { p: 1 }).identified).toBe(false);
  });

  it('rejects invalid lag and regime specifications', () => {
    expect(msArxEstimate([1, 2, 3, 4, 5, 6], [], { p: 0 }).identified).toBe(false);
    expect(msArxEstimate([1, 2, 3, 4, 5, 6], [], { nRegimes: 5 }).identified).toBe(false);
  });

  it('reports not-identified for too-short samples', () => {
    const res = msArxEstimate([1, 2, 3], [[]], { p: 1, nRegimes: 2 });
    expect(res.identified).toBe(false);
  });
});
