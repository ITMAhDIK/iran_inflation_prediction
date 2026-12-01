import { describe, expect, it } from 'vitest';
import { propagateNardl, propagateMarkov } from '../../engine/econometrics/scenarios/index';

describe('scenarios — NARDL propagation', () => {
  const nardl = {
    dynamicMultiplierPlus: [0.5, 0.8, 1.0],
    dynamicMultiplierMinus: [0.1, 0.2, 0.25],
  };
  const baseline = [10, 10.5, 11];

  it('applies a depreciation shock via positive multiplier', () => {
    const res = propagateNardl(
      { id: 's1', label: 'Depreciation', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: 20 }] },
      nardl, baseline,
    );
    expect(res.valid).toBe(true);
    // effect = mult * pct/100 = [0.5,0.8,1.0]*0.2 = [0.1,0.16,0.2]
    expect(res.difference[0]).toBeCloseTo(0.1, 10);
    expect(res.difference[2]).toBeCloseTo(0.2, 10);
    expect(res.scenario[0]).toBeCloseTo(10.1, 10);
  });
  it('applies an appreciation shock via negative multiplier', () => {
    const res = propagateNardl(
      { id: 's2', label: 'Appreciation', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: -20 }] },
      nardl, baseline,
    );
    expect(res.difference[0]).toBeCloseTo(-0.02, 10); // 0.1 * -0.2
    expect(res.scenario[0]).toBeCloseTo(9.98, 10);
  });
  it('asymmetry: positive and negative shocks differ', () => {
    const pos = propagateNardl(
      { id: 's3', label: 'P', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: 20 }] },
      nardl, baseline,
    );
    const neg = propagateNardl(
      { id: 's4', label: 'N', description: 'd', shocks: [{ variable: 'exchangeRate', percentChange: -20 }] },
      nardl, baseline,
    );
    expect(pos.difference[0]).not.toBeCloseTo(-neg.difference[0], 10);
  });
});

describe('scenarios — Markov propagation', () => {
  const ms = {
    regimes: [{ meanInflation: 2 }, { meanInflation: 10 }, { meanInflation: 40 }],
    transition: [[0.9, 0.1, 0], [0.1, 0.8, 0.1], [0, 0.1, 0.9]],
    filtered: [[0.8, 0.15, 0.05], [0.7, 0.2, 0.1]],
  };
  const baseline = [5, 5, 5];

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
