/**
 * Markov-Switching Autoregressive model with exogenous regressors (MS-ARX).
 *
 *   pi_t = c[s_t] + sum_{i=1}^{p} phi[i,s_t] * pi_{t-i} + beta[s_t]' X_t + eps_t
 *   eps_t ~ N(0, sigma^2[s_t])
 *
 * Estimation by Maximum Likelihood via the Hamilton filter, optimized with
 * Nelder-Mead. Regime probabilities are filtered (Hamilton) and smoothed
 * (Kim). Regimes are ordered by their estimated mean inflation so that the
 * state labels reflect economic reality (low vs high inflation) rather than
 * arbitrary state numbering.
 *
 * Notes
 * -----
 * - Transition probabilities are constrained to (0,1) via a logistic
 *   transform during optimization; rows sum to one by construction.
 * - Log-likelihood is computed in log-space to avoid underflow.
 * - Returns convergence diagnostics; failed/non-identified estimation is
 *   reported explicitly, never presented as a successful result.
 */

import { nelderMead, type OptimizeResult } from '../../core/optimization';
import { normalCdf } from '../../core/statistics';

export interface MsArxOptions {
  p?: number;           // autoregressive order
  nRegimes?: number;    // number of regimes (default 2)
  maxIter?: number;
  seed?: number;
}

export interface MsArxRegimeParams {
  c: number;                    // intercept
  phi: number[];                // AR coefficients
  beta: number[];               // exogenous coefficients
  sigma: number;                // error std dev
  meanInflation: number;        // c / (1 - sum(phi)) when defined
}

export interface MsArxResult {
  nRegimes: number;
  p: number;
  nX: number;
  regimes: MsArxRegimeParams[];
  /** Transition matrix P[s_t=j | s_{t-1}=i]: row i, col j. */
  transition: number[][];
  /** Log-likelihood at the optimum. */
  logLik: number;
  /** AIC and BIC (higher is worse; lower is better). */
  aic: number;
  bic: number;
  /** Filtered regime probabilities P(s_t | psi_t), one row per observation. */
  filtered: number[][];
  /** Smoothed regime probabilities P(s_t | psi_T), one row per observation. */
  smoothed: number[][];
  /** Expected duration of each regime: 1 / (1 - p_ii). */
  expectedDuration: number[];
  /** Optimization metadata. */
  optimization: OptimizeResult;
  /** Identification status. */
  identified: boolean;
  warnings: string[];
}

function logistic(z: number): number {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

function invLogistic(p: number): number {
  p = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  return Math.log(p / (1 - p));
}

function normalLogPdf(x: number, mu: number, sigma: number): number {
  const z = (x - mu) / sigma;
  return -0.5 * Math.log(2 * Math.PI) - Math.log(sigma) - 0.5 * z * z;
}

function stationaryDistribution(P: number[][]): number[] {
  const m = P.length;
  // Solve (P' - I) pi = 0 with sum(pi)=1 via a simple power iteration.
  let pi = Array(m).fill(1 / m);
  for (let iter = 0; iter < 10000; iter++) {
    const next = Array(m).fill(0);
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) next[j] += pi[i] * P[i][j];
    const maxDiff = Math.max(...next.map((v, i) => Math.abs(v - pi[i])));
    pi = next;
    if (maxDiff < 1e-12) break;
  }
  const sum = pi.reduce((a, b) => a + b, 0);
  return pi.map(v => v / sum);
}

export function msArxEstimate(
  y: number[],
  X: number[][],
  options: MsArxOptions = {},
): MsArxResult {
  const warnings: string[] = [];
  const p = options.p ?? 1;
  const nRegimes = options.nRegimes ?? 2;
  const n = y.length;
  const nX = X.length > 0 ? (X[0]?.length ?? 0) : 0;

  if (!Number.isInteger(p) || p < 1 || !Number.isInteger(nRegimes) || nRegimes < 2 || nRegimes > 4) {
    warnings.push('MS-ARX requires an integer AR order >= 1 and between 2 and 4 regimes.');
    return emptyResult(Number.isInteger(nRegimes) && nRegimes >= 2 && nRegimes <= 4 ? nRegimes : 2,
      Number.isInteger(p) && p >= 1 ? p : 1, nX, warnings);
  }
  if (n <= p + 2) {
    warnings.push(`Insufficient observations (n=${n}) for MS-ARX(p=${p}, k=${nRegimes}).`);
    return emptyResult(nRegimes, p, nX, warnings);
  }
  if (y.some(v => !Number.isFinite(v))) {
    warnings.push('Dependent series must contain only finite observations; resolve missing values before estimation.');
    return emptyResult(nRegimes, p, nX, warnings);
  }
  if (X.length > 0 && (X.length !== n || nX === 0 ||
      X.some(row => row.length !== nX || row.some(v => !Number.isFinite(v))))) {
    warnings.push('Exogenous matrix must be finite, rectangular, non-empty by column, and have one row per y observation.');
    return emptyResult(nRegimes, p, nX, warnings);
  }

  // Parameter packing:
  //   for each regime r: c, phi[0..p-1], beta[0..nX-1], logSigma
  //   then invLogistic(p_11), invLogistic(p_22), ... (diagonal transitions)
  const perRegime = 1 + p + nX + 1;
  const nDiag = nRegimes;
  const nParams = perRegime * nRegimes + nDiag;

  const start = Array(nParams).fill(0);
  // Sensible starting values: split sample into low/high halves.
  const sorted = [...y].sort((a, b) => a - b);
  const lowMed = sorted[Math.floor(n * 0.33)];
  const highMed = sorted[Math.floor(n * 0.67)];
  for (let r = 0; r < nRegimes; r++) {
    const base = r * perRegime;
    start[base] = r === 0 ? lowMed : highMed; // c
    start[base + 1] = 0.5; // phi1
    start[base + 1 + p + nX] = Math.log(Math.max(stdDev(y), 1e-3)); // logSigma
  }
  for (let r = 0; r < nDiag; r++) start[perRegime * nRegimes + r] = invLogistic(0.8);

  const negLogLik = (params: number[]): number => {
    const P = buildTransition(params, perRegime * nRegimes, nRegimes);
    const regimes = unpackRegimes(params, perRegime, nRegimes, p, nX);
    let xiPrev = stationaryDistribution(P);
    let logLik = 0;
    for (let t = p; t < n; t++) {
      const xiPred = Array(nRegimes).fill(0);
      for (let j = 0; j < nRegimes; j++)
        for (let i = 0; i < nRegimes; i++)
          xiPred[j] += P[i][j] * xiPrev[i];
      const logEta = Array(nRegimes).fill(0);
      let valid = true;
      for (let j = 0; j < nRegimes; j++) {
        const rg = regimes[j];
        let mu = rg.c;
        for (let i = 0; i < p; i++) mu += rg.phi[i] * y[t - 1 - i];
        if (nX > 0) for (let k = 0; k < nX; k++) mu += rg.beta[k] * X[t][k];
        if (!Number.isFinite(mu) || rg.sigma <= 0) { valid = false; break; }
        logEta[j] = normalLogPdf(y[t], mu, rg.sigma);
      }
      if (!valid) return Number.POSITIVE_INFINITY;
      const logNum = Array(nRegimes).fill(0);
      let maxLog = -Infinity;
      for (let j = 0; j < nRegimes; j++) {
        logNum[j] = logEta[j] + Math.log(Math.max(xiPred[j], 1e-300));
        maxLog = Math.max(maxLog, logNum[j]);
      }
      if (!Number.isFinite(maxLog)) return Number.POSITIVE_INFINITY;
      let sumExp = 0;
      for (let j = 0; j < nRegimes; j++) sumExp += Math.exp(logNum[j] - maxLog);
      if (sumExp <= 0 || !Number.isFinite(sumExp)) return Number.POSITIVE_INFINITY;
      const logDen = maxLog + Math.log(sumExp);
      logLik += logDen;
      for (let j = 0; j < nRegimes; j++)
        xiPrev[j] = Math.exp(logNum[j] - logDen);
    }
    return -logLik;
  };

  let opt: OptimizeResult;
  try {
    opt = nelderMead(negLogLik, start, { maxIter: options.maxIter ?? 2000 });
  } catch (e) {
    warnings.push(`Optimization failed: ${e instanceof Error ? e.message : String(e)}.`);
    return emptyResult(nRegimes, p, nX, warnings);
  }

  if (!opt.converged) warnings.push('Optimizer did not converge within iteration limit.');
  const negLik = opt.fval;
  if (!Number.isFinite(negLik) || negLik === Number.POSITIVE_INFINITY) {
    warnings.push('Likelihood is not finite; model not identified.');
    return emptyResult(nRegimes, p, nX, warnings);
  }

  const P = buildTransition(opt.x, perRegime * nRegimes, nRegimes);
  const regimes = unpackRegimes(opt.x, perRegime, nRegimes, p, nX).map((rg, r) => ({
    ...rg,
    meanInflation: rg.phi.reduce((a, v) => a + v, 0) < 1 ? rg.c / (1 - rg.phi.reduce((a, v) => a + v, 0)) : NaN,
  }));

  // Order regimes by mean inflation (low -> high).
  const order = regimes
    .map((rg, r) => ({ r, mean: Number.isFinite(rg.meanInflation) ? rg.meanInflation : rg.c }))
    .sort((a, b) => a.mean - b.mean)
    .map(d => d.r);
  const reorderedRegimes = order.map(r => regimes[r]);
  const PReordered = order.map(i => order.map(j => P[i][j]));

  const { filtered, smoothed } = filterAndSmooth(y, X, p, reorderedRegimes, PReordered, nX);
  const kParams = nParams;
  const aic = -2 * (-negLik) + 2 * kParams; // -2*logLik + 2k
  const bic = -2 * (-negLik) + kParams * Math.log(n - p);

  const expectedDuration = PReordered.map((row, i) => 1 / (1 - Math.max(Math.min(row[i], 0.999999), 0)));

  return {
    nRegimes,
    p,
    nX,
    regimes: reorderedRegimes,
    transition: PReordered,
    logLik: -negLik,
    aic,
    bic,
    filtered,
    smoothed,
    expectedDuration,
    optimization: opt,
    identified: true,
    warnings,
  };
}

function buildTransition(params: number[], offset: number, nRegimes: number): number[][] {
  const P: number[][] = [];
  for (let i = 0; i < nRegimes; i++) P.push(Array(nRegimes).fill(0));
  // Diagonal transitions via logistic; off-diagonal = 1 - diagonal (2-regime case).
  // For nRegimes > 2 we distribute remaining mass evenly off-diagonal (simplification).
  for (let i = 0; i < nRegimes; i++) {
    const pii = logistic(params[offset + i]);
    const off = (1 - pii) / Math.max(nRegimes - 1, 1);
    for (let j = 0; j < nRegimes; j++) P[i][j] = i === j ? pii : off;
  }
  return P;
}

function unpackRegimes(
  params: number[],
  perRegime: number,
  nRegimes: number,
  p: number,
  nX: number,
): MsArxRegimeParams[] {
  const out: MsArxRegimeParams[] = [];
  for (let r = 0; r < nRegimes; r++) {
    const base = r * perRegime;
    const c = params[base];
    const phi = params.slice(base + 1, base + 1 + p);
    const beta = params.slice(base + 1 + p, base + 1 + p + nX);
    const sigma = Math.exp(params[base + 1 + p + nX]);
    out.push({ c, phi, beta, sigma, meanInflation: NaN });
  }
  return out;
}

function stdDev(values: number[]): number {
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / values.length);
}

function filterAndSmooth(
  y: number[],
  X: number[][],
  p: number,
  regimes: MsArxRegimeParams[],
  P: number[][],
  nX: number,
): { filtered: number[][]; smoothed: number[][] } {
  const nRegimes = regimes.length;
  const n = y.length;
  const filtered: number[][] = Array(n).fill(null).map(() => Array(nRegimes).fill(0));
  const xiPredStore: number[][] = Array(n).fill(null).map(() => Array(nRegimes).fill(0));

  let xiPrev = stationaryDistribution(P);
  for (let t = p; t < n; t++) {
    const xiPred = Array(nRegimes).fill(0);
    for (let j = 0; j < nRegimes; j++)
      for (let i = 0; i < nRegimes; i++) xiPred[j] += P[i][j] * xiPrev[i];
    xiPredStore[t] = xiPred;
    const logEta = Array(nRegimes).fill(0);
    for (let j = 0; j < nRegimes; j++) {
      const rg = regimes[j];
      let mu = rg.c;
      for (let i = 0; i < p; i++) mu += rg.phi[i] * y[t - 1 - i];
      if (nX > 0) for (let k = 0; k < nX; k++) mu += rg.beta[k] * X[t][k];
      logEta[j] = normalLogPdf(y[t], mu, rg.sigma);
    }
    const logNum = Array(nRegimes).fill(0);
    let maxLog = -Infinity;
    for (let j = 0; j < nRegimes; j++) {
      logNum[j] = logEta[j] + Math.log(Math.max(xiPred[j], 1e-300));
      maxLog = Math.max(maxLog, logNum[j]);
    }
    let sumExp = 0;
    for (let j = 0; j < nRegimes; j++) sumExp += Math.exp(logNum[j] - maxLog);
    const logDen = maxLog + Math.log(sumExp);
    for (let j = 0; j < nRegimes; j++) filtered[t][j] = Math.exp(logNum[j] - logDen);
    xiPrev = filtered[t].slice();
  }

  // Kim smoother.
  const smoothed: number[][] = Array(n).fill(null).map(() => Array(nRegimes).fill(0));
  smoothed[n - 1] = filtered[n - 1].slice();
  for (let t = n - 2; t >= p; t--) {
    for (let j = 0; j < nRegimes; j++) {
      let sum = 0;
      for (let k = 0; k < nRegimes; k++) {
        const trans = P[j][k]; // P(s_{t+1}=k | s_t=j)
        const denom = xiPredStore[t + 1][k];
        sum += trans * (smoothed[t + 1][k] / Math.max(denom, 1e-300));
      }
      smoothed[t][j] = filtered[t][j] * sum;
    }
    // Renormalize row.
    const rowSum = smoothed[t].reduce((a, b) => a + b, 0);
    if (rowSum > 0) smoothed[t] = smoothed[t].map(v => v / rowSum);
  }
  // Rows before p remain 0 (no inference).
  return { filtered, smoothed };
}

function emptyResult(nRegimes: number, p: number, nX: number, warnings: string[]): MsArxResult {
  const regimes = Array(nRegimes).fill(0).map(() => ({ c: NaN, phi: Array(p).fill(NaN), beta: Array(nX).fill(NaN), sigma: NaN, meanInflation: NaN }));
  return {
    nRegimes, p, nX, regimes,
    transition: Array(nRegimes).fill(0).map(() => Array(nRegimes).fill(NaN)),
    logLik: NaN, aic: NaN, bic: NaN,
    filtered: [], smoothed: [], expectedDuration: Array(nRegimes).fill(NaN),
    optimization: { x: [], fval: NaN, iterations: 0, converged: false, message: 'Not estimated.' },
    identified: false, warnings,
  };
}
