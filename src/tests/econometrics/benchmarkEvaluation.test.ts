import { describe, expect, it } from 'vitest';
import { evaluateBenchmarksRolling } from '../../engine/econometrics/forecasting/adapters';

describe('rolling-origin benchmark forecasts', () => {
  it('evaluates naive, drift, historical mean and AR(1) on the same origin windows', () => {
    const y = Array.from({ length: 30 }, (_, i) => 4 + 0.2 * i + Math.sin(i / 3));
    const results = evaluateBenchmarksRolling(y, [1, 3, 6, 12], 17, 17);
    expect(results.map(r => r.id)).toEqual(['naive', 'drift', 'historicalMean', 'ar1']);
    for (const result of results) {
      for (const horizon of [1, 3, 6, 12]) {
        expect(result.result.byHorizon.get(horizon)?.n).toBe(1);
      }
    }
  });

  it('does not use future observations when fitting benchmark forecasts', () => {
    const y1 = Array.from({ length: 20 }, (_, i) => 10 + i * 0.5);
    const y2 = y1.slice();
    y2[19] = 100000;
    const a = evaluateBenchmarksRolling(y1, [1], 17, 17);
    const b = evaluateBenchmarksRolling(y2, [1], 17, 17);
    // origin 17 only sees indices 0..17; changing index 19 cannot change its forecast.
    for (let i = 0; i < a.length; i++) {
      expect(a[i].result.byHorizon.get(1)?.metrics.mae).toBeCloseTo(
        b[i].result.byHorizon.get(1)?.metrics.mae ?? NaN, 12,
      );
    }
  });
});
