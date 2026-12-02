import { describe, expect, it } from 'vitest';
import { rollingOriginEvaluation } from '../../engine/econometrics/evaluation';
import { forecastMarkov, forecastNardl } from '../../engine/econometrics/forecasting/adapters';

describe('model-specific forecast adapters', () => {
  it('rejects invalid horizons before estimation', () => {
    expect(() => forecastMarkov(Array.from({ length: 30 }, (_, i) => i), { horizon: 0 })).toThrow(RangeError);
    expect(() => forecastNardl(Array.from({ length: 30 }, (_, i) => i), Array.from({ length: 30 }, (_, i) => i), { horizon: 61 })).toThrow(RangeError);
  });

  it('rejects a future exogenous path with the wrong horizon', () => {
    const y = Array.from({ length: 40 }, (_, i) => 10 + Math.sin(i / 3) + i * 0.05);
    const x = Array.from({ length: 40 }, (_, i) => 20 + Math.sin(i / 4) + i * 0.03);
    const result = forecastNardl(y, x, { horizon: 3, futureX: [x[x.length - 1]] });
    expect(result.diagnostics.converged).toBe(false);
    expect(result.diagnostics.warnings.join(' ')).toContain('exactly horizon');
  });

  it('scores the h-th forecast against the h-step actual, not the first forecast', () => {
    const values = [10, 11, 12, 13, 14, 15, 16].map(v => [v]);
    const result = rollingOriginEvaluation(
      values,
      values.map(() => []),
      trainY => {
        const last = trainY[trainY.length - 1][0];
        return { forecast: [last + 1, last + 2] };
      },
      { horizons: [1, 2], originStart: 0, originEnd: 4 },
    );
    expect(result.byHorizon.get(1)?.metrics.mae).toBeCloseTo(0, 10);
    expect(result.byHorizon.get(2)?.metrics.mae).toBeCloseTo(0, 10);
    expect(result.byHorizon.get(1)?.n).toBe(5);
    expect(result.byHorizon.get(2)?.n).toBe(5);
  });
});
