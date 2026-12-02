import { describe, expect, it } from 'vitest';
import { propagateNardl, propagateMarkov } from '../../engine/econometrics/scenarios/index';

describe('scenarios — NARDL propagation', () => {
  const nardl = {
    dynamicMultiplierPlus: [0.5, 0.8, 1.0, 1.2],
    dynamicMultiplierMinus: [0.1, 0.2, 0.25, 0.3],
  };
  const baseline = [10, 10.5, 11];

  it('applies a depreciation shock via positive multiplier', () => {
    const res = propagateNardl(
      { id: 's1', label: 'Depreciation', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: 20 }] },
      nardl, baseline, { kind: 'log' },
    );
    expect(res.valid).toBe(true);
    // Forecast horizon 1 uses multiplier index 1; log shock is ln(1.2).
    expect(res.difference[0]).toBeCloseTo(0.8 * Math.log(1.2), 10);
    expect(res.difference[2]).toBeCloseTo(1.2 * Math.log(1.2), 10);
    expect(res.scenario[0]).toBeCloseTo(10 + 0.8 * Math.log(1.2), 10);
  });
  it('applies an appreciation shock via negative multiplier', () => {
    const res = propagateNardl(
      { id: 's2', label: 'Appreciation', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: -20 }] },
      nardl, baseline, { kind: 'log' },
    );
    // Negative multiplier already represents a negative x shock; apply magnitude once.
    expect(res.difference[0]).toBeCloseTo(0.2 * Math.abs(Math.log(0.8)), 10);
    expect(res.scenario[0]).toBeCloseTo(10 + 0.2 * Math.abs(Math.log(0.8)), 10);
  });
  it('refuses to infer regressor units when the shock scale is missing', () => {
    const res = propagateNardl(
      { id: 's5', label: 'Unknown scale', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: 10 }] },
      nardl, baseline,
    );
    expect(res.valid).toBe(false);
    expect(res.scenario).toEqual(baseline);
  });

  it('asymmetry: positive and negative shocks differ', () => {
    const pos = propagateNardl(
      { id: 's3', label: 'P', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: 20 }] },
      nardl, baseline, { kind: 'log' },
    );
    const neg = propagateNardl(
      { id: 's4', label: 'N', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: -20 }] },
      nardl, baseline, { kind: 'log' },
    );
    expect(pos.difference[0]).not.toBeCloseTo(neg.difference[0], 10);
  });
});

describe('scenarios — Markov propagation', () => {
  const ms = {
    regimes: [{ meanInflation: 2 }, { meanInflation: 10 }, { meanInflation: 40 }],
    transition: [[0.9, 0.1, 0], [0.1, 0.8, 0.1], [0, 0.1, 0.9]],
    filtered: [[0.8, 0.15, 0.05], [0.7, 0.2, 0.1]],
  };
  const baseline = [5, 5, 5];

  it('refuses shocks without an estimated structural response', () => {
    const res = propagateMarkov(
      { id: 'm2', label: 'Unsupported shock', description: 'd', shocks: [{ variable: 'moneySupply', percentChange: 20 }] },
      ms, baseline,
    );
    expect(res.valid).toBe(false);
    expect(res.scenario).toEqual(baseline);
  });

  it('propagates regime uncertainty', () => {
    const res = propagateMarkov(
      { id: 'm1', label: 'Regime', description: 'd', shocks: [] },
      ms, baseline,
    );
    expect(res.valid).toBe(true);
    expect(res.scenario.length).toBe(3);
    // h=0 uses last filtered [0.7,0.2,0.1] -> 0.7*2+0.2*10+0.1*40 = 7.4
    expect(res.scenario[0]).toBeCloseTo(7.4, 10);
    // h=1 propagates transition -> higher weight on high-inflation regime
    expect(res.scenario[1]).toBeGreaterThan(res.scenario[0]);
  });
});
