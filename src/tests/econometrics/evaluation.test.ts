import { describe, expect, it } from 'vitest';
import { mae, rmse, mase, smape, directionalAccuracy, intervalCoverage, intervalWidth } from '../../engine/econometrics/evaluation/index';

describe('evaluation metrics', () => {
  const actual = [10, 12, 11, 13, 15];
  const pred = [10, 11, 12, 13, 14]; // errors: 0,1,-1,0,1

  it('MAE', () => expect(mae(actual, pred)).toBeCloseTo(0.6, 10));
  it('RMSE', () => expect(rmse(actual, pred)).toBeCloseTo(Math.sqrt(0.6), 10));
  it('sMAPE', () => {
    // symmetric; errors small relative to values
    const s = smape(actual, pred)!;
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(10);
  });
  it('directional accuracy', () => {
    // actual changes: +2,-1,+2,+2 ; pred changes:+1,+1,+1,+1 -> match at 3 of 4
    expect(directionalAccuracy(actual, pred)).toBeCloseTo(0.75, 10);
  });
  it('MASE', () => {
    const insample = [10, 12, 11, 13, 15, 14];
    const m = mase(actual, pred, insample);
    expect(m).toBeGreaterThan(0);
    expect(Number.isFinite(m)).toBe(true);
  });
  it('interval coverage', () => {
    const lower = [9, 11, 10, 12, 14];
    const upper = [11, 13, 12, 14, 16];
    expect(intervalCoverage(actual, lower, upper)).toBeCloseTo(1, 10);
  });
  it('interval width', () => {
    const lower = [9, 11, 10, 12, 14];
    const upper = [11, 13, 12, 14, 16];
    expect(intervalWidth(lower, upper)).toBeCloseTo(2, 10);
  });
  it('guards against zero denominators', () => {
    expect(smape([0, 0], [0, 0])).toBeNull();
    expect(mase([1, 2], [1, 2], [5, 5])).toBeNull(); // zero in-sample scaling
  });
  it('handles non-finite values using the valid-pair count', () => {
    expect(mae([1, NaN, 3], [1, 2, 3])).toBeCloseTo(0, 10);
    expect(rmse([1, NaN, 3], [1, 2, 3])).toBeCloseTo(0, 10);
    expect(mae([NaN, Infinity], [1, 2])).toBeNull();
    expect(rmse([NaN, Infinity], [1, 2])).toBeNull();
  });

  it('computes MASE from valid adjacent in-sample pairs only', () => {
    // Only the first adjacent pair is valid; pairs touching NaN are excluded.
    expect(mase([4, 6], [3, 8], [1, 3, NaN, 6])).toBeCloseTo(0.75, 10);
  });
});
