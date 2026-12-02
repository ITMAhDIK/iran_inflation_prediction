import { msArxEstimate } from '../models/markovSwitching/msArx';
import { nardlEstimate } from '../models/nardl/nardl';
import { buildForecastResult, failedForecastResult, type ForecastResult } from './common';
import { rollingOriginEvaluation, type EvaluationResult } from '../evaluation';

export interface AdapterOptions {
  horizon: number;
  maxIter?: number;
  p?: number;
  q?: number;
  intercept?: boolean;
  futureX?: number[];
}

function validateHorizon(horizon: number): void {
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 60) {
    throw new RangeError('Forecast horizon must be an integer from 1 to 60.');
  }
}

function failed(modelId: string, modelName: string, variable: string, frequency: string,
  originDate: string, observations: number, horizon: number, reason: string): ForecastResult {
  return failedForecastResult({
    modelId, modelName, specification: modelId === 'markov' ? 'MS-AR(1), two regimes' : 'NARDL-ECM',
    variable, frequency, originDate, horizon, reason, observations,
    estimationMethod: modelId === 'markov' ? 'Hamilton filter + maximum likelihood' : 'OLS error-correction regression',
  });
}

/**
 * MS-AR(1) plug-in forecast. Regime probabilities are propagated through the
 * estimated transition matrix. The conditional mean uses the probability-
 * weighted AR coefficient/intercept and the previous mixture mean; this is a
 * documented mixture approximation, not exact integration over all regime
 * paths. No predictive interval is claimed.
 */
export function forecastMarkov(
  y: number[], options: AdapterOptions & { variable?: string; frequency?: string; originDate?: string },
): ForecastResult {
  const { horizon } = options;
  validateHorizon(horizon);
  const variable = options.variable ?? 'dependent variable';
  const frequency = options.frequency ?? 'unknown';
  const originDate = options.originDate ?? '';
  if (y.length < 20 || y.some(v => !Number.isFinite(v))) {
    return failed('markov', 'Markov-Switching AR(1)', variable, frequency, originDate, y.length, horizon,
      'At least 20 finite observations are required.');
  }
  const fit = msArxEstimate(y, [], { p: 1, nRegimes: 2, maxIter: options.maxIter ?? 800 });
  if (!fit.identified || !fit.optimization.converged || fit.filtered.length !== y.length) {
    return failed('markov', 'Markov-Switching AR(1)', variable, frequency, originDate, y.length, horizon,
      'The MS-AR(1) fit did not identify and converge; no forecast is reported. ' + fit.warnings.join(' '));
  }
  if (fit.regimes.some(regime => Math.abs(regime.phi[0]) >= 1)) {
    return failed('markov', 'Markov-Switching AR(1)', variable, frequency, originDate, y.length, horizon,
      'At least one estimated regime has a non-stationary AR(1) coefficient; recursive forecasts are withheld.');
  }
  let probabilities = fit.filtered[y.length - 1].slice();
  if (probabilities.length !== 2 || probabilities.some(v => !Number.isFinite(v)) ||
      Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-6) {
    return failed('markov', 'Markov-Switching AR(1)', variable, frequency, originDate, y.length, horizon,
      'The terminal filtered regime probabilities are invalid.');
  }
  let previous = y[y.length - 1];
  const forecast: number[] = [];
  for (let step = 0; step < horizon; step++) {
    const nextProb = fit.transition[0].map((_, j) =>
      probabilities.reduce((sum, probability, i) => sum + probability * fit.transition[i][j], 0));
    const conditionalMeans = fit.regimes.map(r => r.c + r.phi[0] * previous);
    const next = nextProb.reduce((sum, probability, j) => sum + probability * conditionalMeans[j], 0);
    if (!Number.isFinite(next)) {
      return failed('markov', 'Markov-Switching AR(1)', variable, frequency, originDate, y.length, horizon,
        'The recursive MS forecast became non-finite.');
    }
    forecast.push(next);
    probabilities = nextProb;
    previous = next;
  }
  return buildForecastResult({
    modelId: 'markov', modelName: 'Markov-Switching AR(1)', specification: 'Two regimes; AR(1); transition-probability-weighted conditional mean',
    variable, frequency, originDate, horizon, forecast, converged: true, warnings: [
      'Point forecast uses a probability-weighted regime mixture and recursive mixture mean; it is an approximation to full path integration.',
      'Predictive intervals are not reported because regime and innovation uncertainty are not fully propagated.',
    ], estimationStatus: 'estimated', observations: y.length, estimationMethod: 'Hamilton filter + maximum likelihood',
  });
}

/**
 * Conditional NARDL forecast using the fitted ECM coefficients and observed
 * lag buffers. If futureX is omitted, the independent variable is held at its
 * last observed level; this is an explicit scenario assumption.
 */
export function forecastNardl(
  y: number[], x: number[], options: AdapterOptions & { variable?: string; frequency?: string; originDate?: string },
): ForecastResult {
  const { horizon } = options;
  validateHorizon(horizon);
  const variable = options.variable ?? 'dependent variable';
  const frequency = options.frequency ?? 'unknown';
  const originDate = options.originDate ?? '';
  if (y.length !== x.length || y.length < 30 ||
      y.some(v => !Number.isFinite(v)) || x.some(v => !Number.isFinite(v))) {
    return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
      'NARDL requires at least 30 finite, date-aligned observations in both series.');
  }
  if (options.futureX && (options.futureX.length !== horizon || options.futureX.some(v => !Number.isFinite(v)))) {
    return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
      'A supplied future independent-variable path must contain exactly horizon finite values.');
  }
  const p = options.p ?? 1;
  const q = options.q ?? 1;
  const intercept = options.intercept ?? true;
  const fit = nardlEstimate(y, x, { p, q, intercept });
  if (!fit.ols.identified || !fit.stable) {
    return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
      'NARDL estimation must be identified and have a negative error-correction coefficient (rho < 0). ' + fit.warnings.join(' '));
  }
  const beta = fit.ols.coefficients;
  const posY = intercept ? 1 : 0;
  const posXp = posY + 1;
  const posXm = posXp + 1;
  const posPsi = posXm + 1;
  const posDp = posPsi + p;
  const posDm = posDp + q + 1;
  if (beta.length !== posDm + q + 1) {
    return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
      'The estimated coefficient vector does not match the requested NARDL lag specification.');
  }
  // For p=1, the implied level process is AR(2): y_t = (1+rho+psi)y_{t-1} - psi*y_{t-2}.
  // Apply the exact second-order Jury conditions rather than checking one coefficient alone.
  const psi1 = p === 1 ? beta[posPsi] : NaN;
  const rho = fit.rho ?? NaN;
  const ar2Stable = p !== 1 || (Math.abs(psi1) < 1 && -rho > 0 && 2 + rho + 2 * psi1 > 0);
  if (!ar2Stable) {
    return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
      'The implied level autoregressive root is not stable for the AR(1) error-correction dynamics; recursive forecasts are withheld.');
  }

  let xp = fit.xPlus[fit.xPlus.length - 1];
  let xm = fit.xMinus[fit.xMinus.length - 1];
  let previousY = y[y.length - 1];
  let previousX = x[x.length - 1];
  const dyBuffer = Array.from({ length: p }, (_, i) =>
    y.length - 2 - i >= 0 ? y[y.length - 1 - i] - y[y.length - 2 - i] : 0);
  const dxpBuffer = Array.from({ length: q + 1 }, (_, i) => {
    const t = x.length - 1 - i;
    return t > 0 ? fit.xPlus[t] - fit.xPlus[t - 1] : 0;
  });
  const dxmBuffer = Array.from({ length: q + 1 }, (_, i) => {
    const t = x.length - 1 - i;
    return t > 0 ? fit.xMinus[t] - fit.xMinus[t - 1] : 0;
  });
  const forecast: number[] = [];
  for (let step = 0; step < horizon; step++) {
    const nextX = options.futureX ? options.futureX[step] : previousX;
    const dx = nextX - previousX;
    const nextDxp = Math.max(dx, 0);
    const nextDxm = Math.min(dx, 0);
    let deltaY = (intercept ? beta[0] : 0) +
      beta[posY] * previousY + beta[posXp] * xp + beta[posXm] * xm;
    for (let i = 0; i < p; i++) deltaY += beta[posPsi + i] * (dyBuffer[i] ?? 0);
    for (let j = 0; j <= q; j++) {
      const dplus = j === 0 ? nextDxp : (dxpBuffer[j - 1] ?? 0);
      const dminus = j === 0 ? nextDxm : (dxmBuffer[j - 1] ?? 0);
      deltaY += beta[posDp + j] * dplus + beta[posDm + j] * dminus;
    }
    const nextY = previousY + deltaY;
    if (!Number.isFinite(nextY)) {
      return failed('nardl', 'NARDL asymmetric ECM', variable, frequency, originDate, y.length, horizon,
        'The recursive NARDL forecast became non-finite.');
    }
    forecast.push(nextY);
    xp += nextDxp;
    xm += nextDxm;
    for (let i = p - 1; i > 0; i--) dyBuffer[i] = dyBuffer[i - 1];
    if (p > 0) dyBuffer[0] = deltaY;
    for (let j = q; j > 0; j--) {
      dxpBuffer[j] = dxpBuffer[j - 1];
      dxmBuffer[j] = dxmBuffer[j - 1];
    }
    if (q >= 0) { dxpBuffer[0] = nextDxp; dxmBuffer[0] = nextDxm; }
    previousY = nextY;
    previousX = nextX;
  }
  const warnings = options.futureX
    ? ['Forecast is conditional on the user-supplied future independent-variable path.', 'No predictive interval is reported; coefficient and innovation uncertainty are not propagated.']
    : ['Future independent-variable values are held constant at the last observation.', 'No predictive interval is reported; coefficient and innovation uncertainty are not propagated.'];
  return buildForecastResult({
    modelId: 'nardl', modelName: 'NARDL asymmetric ECM',
    specification: `NARDL(p=${p}, q=${q}); ${intercept ? 'intercept' : 'no intercept'}; conditional ECM recursion`,
    variable, frequency, originDate, horizon, forecast, converged: true, warnings,
    estimationStatus: 'estimated', observations: y.length, estimationMethod: 'OLS error-correction regression',
  });
}

export type BenchmarkId = 'naive' | 'drift' | 'historicalMean' | 'ar1';
export interface BenchmarkEvaluation {
  id: BenchmarkId;
  label: string;
  result: EvaluationResult;
}

/** Fit simple, transparent univariate benchmarks independently at each origin. */
export function evaluateBenchmarksRolling(
  y: number[], horizons: number[], originStart: number, originEnd: number,
): BenchmarkEvaluation[] {
  const definitions: { id: BenchmarkId; label: string; forecast: (train: number[], h: number) => number[] | null }[] = [
    { id: 'naive', label: 'Naive (last value)', forecast: (train, h) => Array(h).fill(train[train.length - 1]) },
    { id: 'drift', label: 'Drift', forecast: (train, h) => {
      if (train.length < 2) return null;
      const drift = train.slice(1).reduce((sum, value, i) => sum + value - train[i], 0) / (train.length - 1);
      return Array.from({ length: h }, (_, i) => train[train.length - 1] + drift * (i + 1));
    } },
    { id: 'historicalMean', label: 'Historical mean', forecast: (train, h) => {
      const mean = train.reduce((sum, value) => sum + value, 0) / train.length;
      return Number.isFinite(mean) ? Array(h).fill(mean) : null;
    } },
    { id: 'ar1', label: 'AR(1) with intercept', forecast: (train, h) => {
      if (train.length < 5) return null;
      const x = train.slice(0, -1), z = train.slice(1);
      const meanX = x.reduce((a, b) => a + b, 0) / x.length;
      const meanZ = z.reduce((a, b) => a + b, 0) / z.length;
      const variance = x.reduce((sum, value) => sum + (value - meanX) ** 2, 0);
      if (variance <= 1e-12) return null;
      const covariance = x.reduce((sum, value, i) => sum + (value - meanX) * (z[i] - meanZ), 0);
      const phi = covariance / variance;
      const alpha = meanZ - phi * meanX;
      if (!Number.isFinite(phi) || !Number.isFinite(alpha)) return null;
      const forecasts: number[] = [];
      let previous = train[train.length - 1];
      for (let step = 0; step < h; step++) {
        previous = alpha + phi * previous;
        if (!Number.isFinite(previous)) return null;
        forecasts.push(previous);
      }
      return forecasts;
    } },
  ];
  const Y = y.map(value => [value]);
  const X = y.map(() => [] as number[]);
  return definitions.map(definition => ({
    id: definition.id,
    label: definition.label,
    result: rollingOriginEvaluation(Y, X, (trainY, _trainX, h) => {
      const train = trainY.map(row => row[0]);
      const forecast = definition.forecast(train, h);
      return forecast ? { forecast } : null;
    }, { horizons, originStart, originEnd }),
  }));
}

export function evaluateMarkovRolling(
  y: number[], horizons: number[], originStart: number, originEnd: number, maxIter = 500,
): EvaluationResult {
  const Y = y.map(v => [v]);
  const X = y.map(() => [] as number[]);
  return rollingOriginEvaluation(Y, X, (trainY, _trainX, h) => {
    const result = forecastMarkov(trainY.map(r => r[0]), { horizon: h, maxIter });
    return result.diagnostics.converged ? { forecast: result.forecast } : null;
  }, { horizons, originStart, originEnd });
}

export function evaluateNardlRolling(
  y: number[], x: number[], horizons: number[], originStart: number, originEnd: number,
): EvaluationResult {
  if (x.length !== y.length) throw new RangeError('Rolling NARDL evaluation requires date-aligned y and x arrays.');
  const Y = y.map(v => [v]);
  const X = x.map(v => [v]);
  return rollingOriginEvaluation(Y, X, (trainY, trainX, h) => {
    const result = forecastNardl(trainY.map(r => r[0]), trainX.map(r => r[0]), { horizon: h });
    return result.diagnostics.converged ? { forecast: result.forecast } : null;
  }, { horizons, originStart, originEnd });
}
