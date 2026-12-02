import { describe, expect, it } from 'vitest';
import { computeRiskIndicators, compoundMonthlyToAnnual, classifyCrisis } from '../../engine/econometrics/risk/index';

describe('risk — compounding and classification', () => {
  it('compounds monthly to annual correctly', () => {
    expect(compoundMonthlyToAnnual(50)).toBeCloseTo(100 * (Math.pow(1.5, 12) - 1), 6);
    expect(compoundMonthlyToAnnual(0)).toBe(0);
  });
  it('classifies crisis using Cagan reference by default', () => {
    const c = classifyCrisis(60, null);
    expect(c.isHyperinflation).toBe(true);
    expect(c.basis).toBe('caganReference');
    expect(c.monthlyThreshold).toBe(50);
  });
  it('classifies crisis using user threshold', () => {
    const c = classifyCrisis(30, 40);
    expect(c.isHyperinflation).toBe(false);
    expect(c.basis).toBe('user');
    expect(c.monthlyThreshold).toBe(40);
  });
});

describe('risk — indicators', () => {
  it('combines model outputs into indicators', () => {
    const res = computeRiskIndicators({
      regimeProbabilities: [0.1, 0.2, 0.7],
      currentRegimeIndex: 2,
      transitionMatrix: [[0.9, 0.1, 0], [0.1, 0.8, 0.1], [0, 0.1, 0.9]],
      passThroughPlus: 0.8,
      passThroughMinus: 0.2,
      inflationVolatility: 5,
      inflationPersistence: 0.9,
      forecastMedian: [10, 12, 15],
      forecastInterval: [[8, 12], [9, 15], [11, 19]],
      latestMonthlyInflation: 55,
      crisisThresholdMonthly: 50,
    });
    expect(res.regime).toBe('high');
    expect(res.probabilityHighInflation).toBeCloseTo(0.9, 10); // 0.2+0.7
    expect(res.probabilityCrisis).toBeNull(); // a single threshold crossing is not a probability
    expect(res.warnings.some(w => w.includes('not a crisis probability'))).toBe(true);
    expect(res.passThroughAsymmetric).toBe(true);
    expect(res.heuristicRiskScore).toBeGreaterThan(0);
    expect(res.heuristicRiskScore).toBeLessThanOrEqual(1);
    expect(res.riskTrend).toBe('rising');
    expect(res.summary).toContain('high');
  });
  it('normalizes small rounding drift in valid regime probabilities', () => {
    const res = computeRiskIndicators({ regimeProbabilities: [0.505, 0.505], currentRegimeIndex: 1 });
    expect(res.probabilityHighInflation).toBeCloseTo(0.5, 10);
    expect(res.warnings.some(w => w.includes('ignored'))).toBe(false);
  });

  it('rejects invalid regime probability vectors', () => {
    const res = computeRiskIndicators({ regimeProbabilities: [0.8, 0.8], currentRegimeIndex: 1 });
    expect(res.regime).toBe('unknown');
    expect(res.probabilityHighInflation).toBeNull();
    expect(res.warnings.some(w => w.includes('sum to 1'))).toBe(true);
  });

  it('handles missing inputs gracefully', () => {
    const res = computeRiskIndicators({});
    expect(res.regime).toBe('unknown');
    expect(res.heuristicRiskScore).toBeNull();
    expect(res.riskTrend).toBe('unknown');
  });
});
