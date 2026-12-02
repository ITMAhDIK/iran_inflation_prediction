/**
 * Forecast evaluation framework.
 *
 * Rolling-origin evaluation: at each origin, only data available up to that
 * point is used to estimate the model and generate forecasts; future data
 * is never used in estimation, feature transformation, or preprocessing.
 */

export interface AccuracyMetrics {
  mae: number | null;
  rmse: number | null;
  mase: number | null;
  smape: number | null;
  directionalAccuracy: number | null;
}

export interface ProbabilisticMetrics {
  intervalCoverage: number | null; // share of actuals inside the interval
  intervalWidth: number | null;    // average interval width
  crps: number | null;             // not implemented (null) unless provided
}

export interface EvaluationResult {
  horizons: number[];
  byHorizon: Map<number, { metrics: AccuracyMetrics; prob: ProbabilisticMetrics; n: number }>;
  overall: AccuracyMetrics;
}

/** Mean Absolute Error. */
export function mae(actual: number[], pred: number[]): number | null {
  const n = Math.min(actual.length, pred.length);
  let s = 0, count = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(actual[i]) || !Number.isFinite(pred[i])) continue;
    s += Math.abs(actual[i] - pred[i]);
    count++;
  }
  return count ? s / count : null;
}

/** Root Mean Squared Error. */
export function rmse(actual: number[], pred: number[]): number | null {
  const n = Math.min(actual.length, pred.length);
  let s = 0, count = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(actual[i]) || !Number.isFinite(pred[i])) continue;
    s += (actual[i] - pred[i]) ** 2;
    count++;
  }
  return count ? Math.sqrt(s / count) : null;
}

/** Mean Absolute Scaled Error. In-sample MAE of naive forecast as denominator. */
export function mase(actual: number[], pred: number[], insample: number[]): number | null {
  const n = Math.min(actual.length, pred.length);
  if (n === 0 || insample.length < 2) return null;
  let num = 0, numCount = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(actual[i]) || !Number.isFinite(pred[i])) continue;
    num += Math.abs(actual[i] - pred[i]);
    numCount++;
  }
  if (!numCount) return null;
  // In-sample scaling denominator uses only valid adjacent pairs.
  let den = 0, denCount = 0;
  for (let i = 1; i < insample.length; i++) {
    if (!Number.isFinite(insample[i]) || !Number.isFinite(insample[i - 1])) continue;
    den += Math.abs(insample[i] - insample[i - 1]);
    denCount++;
  }
  if (!denCount) return null;
  den /= denCount;
  if (den <= 0) return null;
  return (num / numCount) / den;
}

/** Symmetric MAPE. Guards against zero/near-zero actuals. */
export function smape(actual: number[], pred: number[]): number | null {
  const n = Math.min(actual.length, pred.length);
  if (n === 0) return null;
  let s = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const a = actual[i], p = pred[i];
    if (!Number.isFinite(a) || !Number.isFinite(p)) continue;
    const denom = (Math.abs(a) + Math.abs(p)) / 2;
    if (denom <= 0) continue;
    s += Math.abs(a - p) / denom;
    count++;
  }
  if (count === 0) return null;
  return (100 * s) / count;
}

/** Directional accuracy: share of correct sign predictions. */
export function directionalAccuracy(actual: number[], pred: number[]): number | null {
  const n = Math.min(actual.length, pred.length);
  if (n === 0) return null;
  let correct = 0, count = 0;
  for (let i = 1; i < n; i++) {
    const aDir = Math.sign(actual[i] - actual[i - 1]);
    const pDir = Math.sign(pred[i] - pred[i - 1]);
    if (!Number.isFinite(actual[i]) || !Number.isFinite(pred[i]) ||
        !Number.isFinite(actual[i - 1]) || !Number.isFinite(pred[i - 1])) continue;
    if (aDir === 0 || pDir === 0) continue;
    count++;
    if (aDir === pDir) correct++;
  }
  if (count === 0) return null;
  return correct / count;
}

/** Directional accuracy for rolling forecasts, measured against each forecast's own origin. */
function directionalAccuracyFromOrigin(actual: number[], pred: number[], origin: number[]): number | null {
  const n = Math.min(actual.length, pred.length, origin.length);
  let correct = 0, count = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(actual[i]) || !Number.isFinite(pred[i]) || !Number.isFinite(origin[i])) continue;
    const actualDirection = Math.sign(actual[i] - origin[i]);
    const forecastDirection = Math.sign(pred[i] - origin[i]);
    if (actualDirection === 0 || forecastDirection === 0) continue;
    count++;
    if (actualDirection === forecastDirection) correct++;
  }
  return count ? correct / count : null;
}

/** Interval coverage: share of actuals within [lower, upper]. */
export function intervalCoverage(actual: number[], lower: number[], upper: number[]): number | null {
  const n = Math.min(actual.length, lower.length, upper.length);
  if (n === 0) return null;
  let inside = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const a = actual[i], l = lower[i], u = upper[i];
    if (!Number.isFinite(a) || !Number.isFinite(l) || !Number.isFinite(u)) continue;
    count++;
    if (a >= l && a <= u) inside++;
  }
  if (count === 0) return null;
  return inside / count;
}

/** Average interval width. */
export function intervalWidth(lower: number[], upper: number[]): number | null {
  const n = Math.min(lower.length, upper.length);
  if (n === 0) return null;
  let s = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const l = lower[i], u = upper[i];
    if (!Number.isFinite(l) || !Number.isFinite(u)) continue;
    s += u - l;
    count++;
  }
  if (count === 0) return null;
  return s / count;
}

export interface RollingOriginOptions {
  horizons: number[];
  /** First origin index (inclusive). Must leave enough data to estimate. */
  originStart: number;
  /** Last origin index (inclusive). */
  originEnd: number;
  /** Deprecated compatibility field; MASE is scaled using each origin's training data. */
  insample?: number[];
}

/**
 * Generic rolling-origin evaluation.
 *
 * `fitAndForecast(trainY, trainX, horizon)` returns { forecast: number[],
 * lowerBound?: number[], upperBound?: number[] } for `trainY` extended by
 * `horizon` steps, or null if the model cannot produce a forecast.
 *
 * The callback receives only data up to the origin; it must not peek ahead.
 */
export interface ForecastFn {
  (trainY: number[][], trainX: number[][], horizon: number): {
    forecast: number[]; lowerBound?: number[] | null; upperBound?: number[] | null;
  } | null;
}

export function rollingOriginEvaluation(
  Y: number[][],          // T x nEq (evaluate first equation)
  X: number[][],          // T x K
  fitAndForecast: ForecastFn,
  options: RollingOriginOptions,
): EvaluationResult {
  const { horizons, originStart, originEnd } = options;
  const T = Y.length;
  if (!Number.isInteger(originStart) || !Number.isInteger(originEnd) ||
      originStart < 0 || originEnd < originStart || originEnd >= T) {
    throw new RangeError('Rolling-origin bounds must be valid inclusive indices within Y.');
  }
  if (horizons.length === 0 || horizons.some(h => !Number.isInteger(h) || h < 1)) {
    throw new RangeError('Rolling-origin horizons must be positive integers.');
  }
  if (X.length !== T || X.some(row => !Array.isArray(row))) {
    throw new RangeError('Rolling-origin X must contain one row per Y observation.');
  }
  // `insample` is retained for API compatibility, but rolling-origin
  // MASE must use each origin's training sample to avoid future leakage.

  const byHorizon = new Map<number, { metrics: AccuracyMetrics; prob: ProbabilisticMetrics; n: number }>();
  const allActuals: number[] = [];
  const allPreds: number[] = [];

  for (const h of horizons) {
    const actuals: number[] = [];
    const preds: number[] = [];
    const originValues: number[] = [];
    const lowers: number[] = [];
    const uppers: number[] = [];
    const originMase: number[] = [];
    for (let origin = originStart; origin <= originEnd; origin++) {
      if (origin + h > T - 1) continue;
      const trainY = Y.slice(0, origin + 1);
      const trainX = X.slice(0, origin + 1);
      const res = fitAndForecast(trainY, trainX, h);
      if (!res) continue;
      const actual = Y[origin + h][0];
      // Forecast arrays are indexed from step 1; horizon h must use h - 1,
      // not the first-step forecast for every requested horizon.
      const pred = res.forecast[h - 1];
      if (res.forecast.length < h || !Number.isFinite(actual) || !Number.isFinite(pred)) continue;
      actuals.push(actual);
      preds.push(pred);
      originValues.push(trainY[trainY.length - 1]?.[0] ?? NaN);
      lowers.push(res.lowerBound && res.lowerBound.length >= h ? res.lowerBound[h - 1] : NaN);
      uppers.push(res.upperBound && res.upperBound.length >= h ? res.upperBound[h - 1] : NaN);
      const originScale = mase([actual], [pred], trainY.map(r => r[0]));
      if (originScale != null) originMase.push(originScale);
    }
    const metrics: AccuracyMetrics = {
      mae: mae(actuals, preds),
      rmse: rmse(actuals, preds),
      mase: originMase.length ? originMase.reduce((a, b) => a + b, 0) / originMase.length : null,
      smape: smape(actuals, preds),
      directionalAccuracy: directionalAccuracyFromOrigin(actuals, preds, originValues),
    };
    const prob: ProbabilisticMetrics = {
      intervalCoverage: intervalCoverage(actuals, lowers, uppers),
      intervalWidth: intervalWidth(lowers, uppers),
      crps: null,
    };
    byHorizon.set(h, { metrics, prob, n: actuals.length });
    allActuals.push(...actuals);
    allPreds.push(...preds);
  }

  const overall: AccuracyMetrics = {
    mae: mae(allActuals, allPreds),
    rmse: rmse(allActuals, allPreds),
    mase: null,
    smape: smape(allActuals, allPreds),
    directionalAccuracy: null,
  };

  return { horizons, byHorizon, overall };
}
