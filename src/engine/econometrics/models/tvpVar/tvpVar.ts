/**
 * Time-Varying Parameter VAR with Stochastic Volatility (TVP-VAR-SV).
 *
 * Equation-by-element implementation:
 *   y_{i,t} = X_t' beta_{i,t} + eps_{i,t},   eps_{i,t} ~ N(0, h_{i,t})
 *   beta_{i,t} = beta_{i,t-1} + eta_{i,t},   eta_{i,t} ~ N(0, Q_i)   (Q_i diagonal)
 *   log h_{i,t} = (1 - phi) * mu + phi * log h_{i,t-1} + xi_{i,t},  xi ~ N(0, sig2_xi)
 *
 * X_t = [1, Y'_{t-1}, ..., Y'_{t-p}] (intercept + lags of all endogenous variables)
 * is shared across equations, so this is a VAR in structure with
 * equation-specific time-varying coefficients and equation-specific
 * stochastic volatility.
 *
 * Estimation is Bayesian by Gibbs sampling:
 *   1. beta_{i,1:T} drawn by forward-filter backward-simulation (Kalman).
 *   2. Q_i diagonal drawn from inverse-gamma given beta draws.
 *   3. log h_{i,1:T} drawn by single-move Metropolis-Hastings.
 *   4. mu and sig2_xi drawn conditionally.
 *
 * Time-varying coefficients genuinely vary over time; this is neither a
 * rolling-window VAR nor a fixed-coefficient VAR. Posterior draws are
 * retained so forecast uncertainty and credible intervals can be computed.
 *
 * Limitations (documented): cross-equation error covariances are not
 * modelled (diagonal stochastic volatility), and phi is held fixed. These
 * are simplifications, not a different model.
 */

import {
  multiplyMV, multiplyVM, dot, transpose, inverse, identity, zeros, col, uncol, sub, sumSq, clone,
} from '../../core/matrix';
import { normalCdf, normalQuantile, logGamma, tTwoSidedP } from '../../core/statistics';

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function gammaDraw(rng: () => number, shape: number, scale: number): number {
  if (shape >= 1) {
    const d = shape - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    let x: number, v: number;
    do {
      x = randn(rng);
      v = 1 + c * x;
    } while (v <= 0);
    return scale * d * v * v * v;
  }
  return gammaDraw(rng, shape + 1, scale) * Math.pow(rng(), 1 / shape);
}

function invGammaDraw(rng: () => number, shape: number, scale: number): number {
  return 1 / gammaDraw(rng, shape, 1 / scale);
}

function normalDraw(rng: () => number, mu: number, sd: number): number {
  return mu + sd * randn(rng);
}

function randnVec(K: number, rng: () => number): number[] {
  return Array(K).fill(0).map(() => randn(rng));
}

/** Draw from a multivariate normal using the full covariance matrix. */
function drawMultivariateNormal(mean: number[], covariance: number[][], rng: () => number): number[] {
  const n = mean.length;
  let jitter = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const L = zeros(n, n);
    let valid = true;
    for (let i = 0; i < n && valid; i++) {
      for (let j = 0; j <= i; j++) {
        const cij = (covariance[i][j] + covariance[j][i]) / 2 + (i === j ? jitter : 0);
        let value = cij;
        for (let k = 0; k < j; k++) value -= L[i][k] * L[j][k];
        if (i === j) {
          if (!(value > 0) || !Number.isFinite(value)) { valid = false; break; }
          L[i][j] = Math.sqrt(value);
        } else {
          L[i][j] = value / L[j][j];
        }
      }
    }
    if (valid) {
      const z = randnVec(n, rng);
      return mean.map((m, i) => m + L[i].reduce((sum, lij, j) => sum + lij * z[j], 0));
    }
    jitter = attempt === 0 ? 1e-10 : jitter * 10;
  }
  throw new Error('Unable to factor the state covariance matrix for FFBS.');
}

function sampleQuantile(values: number[], probability: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/** Kalman filter for one TVP equation (scalar observation). */
function kalmanFilter(
  y: number[],
  X: number[][],   // T x K
  qDiag: number[], // K diagonal of Q
  h: number[],     // T observation variances
): { a: number[][]; P: number[][][]; aPred: number[][]; R: number[][][] } {
  const T = y.length;
  const K = X[0].length;
  const a: number[][] = Array(T).fill(0).map(() => Array(K).fill(0));
  const P: number[][][] = Array(T).fill(0).map(() =>
    Array(K).fill(0).map(() => Array(K).fill(0)));
  const aPred: number[][] = Array(T).fill(0).map(() => Array(K).fill(0));
  const R: number[][][] = Array(T).fill(0).map(() =>
    Array(K).fill(0).map(() => Array(K).fill(0)));

  let aPrev = Array(K).fill(0);
  let PPrev = identity(K).map(row => row.map(v => v * 10));

  for (let t = 0; t < T; t++) {
    // Prediction (F = I): aP = aPrev; R = PPrev + Q
    const aP = aPrev.slice();
    const R_t: number[][] = clone(PPrev);
    for (let i = 0; i < K; i++) R_t[i][i] += qDiag[i];
    aPred[t] = aP;
    R[t] = R_t;

    // Update with y_t = x_t' beta + eps.
    const xt = X[t];
    const Rx = multiplyMV(R_t, xt); // R x' (K-vector)
    const f = dot(xt, Rx) + h[t]; // x R x' + h
    const Kgain = Rx.map(v => v / Math.max(f, 1e-12));
    const e = y[t] - dot(xt, aP); // innovation
    const aUpd = aP.map((v, i) => v + Kgain[i] * e);
    // Joseph form: P_upd = (I - K x') R (I - K x')' + K h K'  (preserves PSD)
    const IminusKH = identity(K);
    for (let i = 0; i < K; i++)
      for (let j = 0; j < K; j++) IminusKH[i][j] -= Kgain[i] * xt[j];
    const AR = multiplyMM2(IminusKH, R_t);
    const Pupd = multiplyMM2(AR, transpose(IminusKH));
    for (let i = 0; i < K; i++)
      for (let j = 0; j < K; j++) Pupd[i][j] += h[t] * Kgain[i] * Kgain[j];
    // symmetrize
    for (let i = 0; i < K; i++)
      for (let j = i + 1; j < K; j++) {
        const m = (Pupd[i][j] + Pupd[j][i]) / 2;
        Pupd[i][j] = m; Pupd[j][i] = m;
      }
    a[t] = aUpd;
    P[t] = Pupd;
    aPrev = aUpd;
    PPrev = Pupd;
  }
  return { a, P, aPred, R };
}

/** Matrix inverse with a small ridge to guard against near-singularity. */
function inverseWithJitter(M: number[][], jitter = 1e-8): number[][] {
  const n = M.length;
  const A: number[][] = M.map((row, i) => row.map((v, j) => (i === j ? v + jitter : v)));
  return inverse(A);
}

/** Draw one beta path by backward simulation (FFBS). */
function drawBetaPath(
  y: number[],
  X: number[][],
  qDiag: number[],
  h: number[],
  rng: () => number,
): number[][] {
  const T = y.length;
  const K = X[0].length;
  const { a, P, aPred, R } = kalmanFilter(y, X, qDiag, h);
  const path: number[][] = Array(T).fill(0).map(() => Array(K).fill(0));
  let betaNext = drawMultivariateNormal(a[T - 1].slice(), P[T - 1], rng);
  path[T - 1] = betaNext;

  for (let t = T - 2; t >= 0; t--) {
    const RnextInv = inverseWithJitter(R[t + 1]);
    const G = multiplyMM2(P[t], RnextInv); // G = P[t] R[t+1]^{-1}
    const innov = sub(betaNext, aPred[t + 1]);
    const Ginnov = multiplyMV(G, innov);
    const mean = a[t].map((v, i) => v + Ginnov[i]);
    // Var = P[t] - G R[t+1] G'
    const GRG = multiplyMM2(G, multiplyMM2(R[t + 1], transpose(G)));
    const Var = clone(P[t]);
    for (let i = 0; i < K; i++)
      for (let j = 0; j < K; j++) Var[i][j] -= GRG[i][j];
    const draw = drawMultivariateNormal(mean, Var, rng);
    path[t] = draw;
  }
  return path;
}

function multiplyMM2(A: number[][], B: number[][]): number[][] {
  const ar = A.length, ac = A[0].length, bc = B[0].length;
  const out = zeros(ar, bc);
  for (let i = 0; i < ar; i++)
    for (let k = 0; k < ac; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < bc; j++) out[i][j] += aik * B[k][j];
    }
  return out;
}

/** Single-move MH draw of log-volatility given residuals (AR(1) prior on log h). */
function drawLogVolPath(
  e: number[],
  logH: number[],
  phi: number,
  mu: number,
  sig2Xi: number,
  rng: () => number,
): void {
  const T = e.length;
  const candSd = 0.15;
  const sigXi = Math.sqrt(sig2Xi);
  for (let t = 0; t < T; t++) {
    const cur = logH[t];
    // Prior mean and variance for log h_t conditional on neighbors.
    let precision = 0.0;
    let meanNum = 0.0;
    if (t === 0) {
      // Stationary initial state: log h_0 ~ N(mu, sig2Xi / (1 - phi^2)).
      precision = (1 - phi * phi) / sig2Xi;
      meanNum = (1 - phi * phi) * mu / sig2Xi;
      if (T > 1) {
        precision += phi * phi / sig2Xi;
        meanNum += phi * (logH[1] - (1 - phi) * mu) / sig2Xi;
      }
    } else if (t === T - 1) {
      precision = 1 / sig2Xi;
      meanNum = ((1 - phi) * mu + phi * logH[t - 1]) / sig2Xi;
    } else {
      precision = (1 + phi * phi) / sig2Xi;
      meanNum = ((1 - phi) * (1 - phi) * mu + phi * (logH[t - 1] + logH[t + 1])) / sig2Xi;
    }
    const priorMean = meanNum / precision;
    const priorVar = 1 / precision;
    const cand = cur + candSd * randn(rng);
    const logLik = (lh: number) => -0.5 * lh - 0.5 * e[t] * e[t] / Math.exp(lh);
    const logPrior = (lh: number) => -0.5 * (lh - priorMean) * (lh - priorMean) / priorVar;
    const lpCur = logLik(cur) + logPrior(cur);
    const lpCand = logLik(cand) + logPrior(cand);
    if (Math.log(rng()) < lpCand - lpCur) logH[t] = cand;
  }
}

/** Draw Q diagonal (inverse-gamma) given beta path draws. */
function drawQDiag(
  betaPath: number[][], // T x K
  priorShape: number,
  priorScale: number,
  rng: () => number,
): number[] {
  const K = betaPath[0].length;
  const qDiag: number[] = [];
  for (let i = 0; i < K; i++) {
    let ss = 0;
    for (let t = 1; t < betaPath.length; t++) ss += (betaPath[t][i] - betaPath[t - 1][i]) ** 2;
    const shape = priorShape + (betaPath.length - 1) / 2;
    const scale = priorScale + ss / 2;
    qDiag[i] = Math.max(invGammaDraw(rng, shape, scale), 1e-6);
  }
  return qDiag;
}

export interface TvpVarOptions {
  nEq?: number;
  lags?: number;
  nBurn?: number;
  nKeep?: number;
  thin?: number;
  phi?: number;
  seed?: number;
}

export interface TvpVarCoefficientDraw {
  posteriorMean: number[][][];   // [time][eq][K]
  credibleInterval: number[][][][]; // [time][eq][K][lower, upper]
  latest: number[][];            // [eq][K]
}

export interface TvpVarVolatility {
  posteriorMeanLogVol: number[][]; // [time][eq]
  posteriorMeanStd: number[][];    // [time][eq]
}

export interface TvpVarForecast {
  origin: number;
  horizons: number[];
  mean: number[][];       // [horizon][eq]
  interval: number[][][]; // [horizon][eq][lower, upper]
}

export interface TvpVarResult {
  nEq: number;
  lags: number;
  T: number;
  K: number;
  coefficients: TvpVarCoefficientDraw;
  volatility: TvpVarVolatility;
  logPredictiveLikelihood: number;
  converged: boolean;
  warnings: string[];
  nDraws: number;
  forecast: (h: number[], originIndex?: number) => TvpVarForecast;
}

export function tvpVarEstimate(
  Y: number[][],   // T x nEq
  X: number[][],   // T x K
  options: TvpVarOptions = {},
): TvpVarResult {
  const warnings: string[] = [];
  const nEq = options.nEq ?? Y[0]?.length ?? 1;
  const lags = options.lags ?? 1;
  const nBurn = options.nBurn ?? 300;
  const nKeep = options.nKeep ?? 200;
  const thin = options.thin ?? 1;
  const phi = options.phi ?? 0.98;
  const seed = options.seed ?? 42;
  const T = Y.length;
  const K = X[0]?.length ?? 0;

  if (!Number.isInteger(nEq) || nEq < 1 || !Number.isInteger(lags) || lags < 1) {
    warnings.push('nEq and lags must be positive integers.');
    return emptyResult(nEq, lags, K, warnings);
  }
  if (!Number.isInteger(nBurn) || nBurn < 0 || !Number.isInteger(nKeep) || nKeep < 2 ||
      !Number.isInteger(thin) || thin < 1 || !Number.isFinite(phi) || Math.abs(phi) >= 1) {
    warnings.push('Invalid sampler options: nBurn >= 0, nKeep >= 2, thin >= 1, and |phi| < 1 are required.');
    return emptyResult(nEq, lags, K, warnings);
  }
  if (T < 2 || Y.some(row => row.length !== nEq || row.some(v => !Number.isFinite(v)))) {
    warnings.push('Y must be a non-empty rectangular matrix of finite observations.');
    return emptyResult(nEq, lags, K, warnings);
  }
  if (X.length !== T || X.some(row => row.length !== K || row.some(v => !Number.isFinite(v)))) {
    warnings.push('X must be a finite rectangular matrix with one row per Y observation.');
    return emptyResult(nEq, lags, K, warnings);
  }
  if (K !== 1 + nEq * lags) {
    warnings.push(`X must contain an intercept and exactly nEq × lags regressors (expected K=${1 + nEq * lags}, received K=${K}).`);
    return emptyResult(nEq, lags, K, warnings);
  }
  if (T < 50) warnings.push(`Short sample (T=${T}); TVP-VAR-SV estimates are imprecise.`);

  const rng = mulberry32(seed);

  // Per-equation state.
  const eqQ = Array(nEq).fill(0).map(() => Array(K).fill(0.01));
  const eqLogH = Array(nEq).fill(0).map(() => Array(T).fill(0));
  const eqMu = Array(nEq).fill(0).map(() => Math.log(1e-4));
  const eqSig2Xi = Array(nEq).fill(0.01);

  // Storage for kept draws.
  const keepBeta: number[][][][] = []; // [draw][eq][time][K]
  const keepLogH: number[][][] = [];   // [draw][eq][time]

  const nGibbs = nBurn + nKeep * thin;
  let kept = 0;
  const storeDraw = (g: number) => g >= nBurn && kept < nKeep && (g - nBurn) % thin === 0;

  for (let g = 0; g < nGibbs; g++) {
    const store = storeDraw(g);
    for (let i = 0; i < nEq; i++) {
      const y = Y.map(row => row[i]);
      const h = eqLogH[i].map(v => Math.exp(v));
      // 1. Draw beta path.
      const betaPath = drawBetaPath(y, X, eqQ[i], h, rng);
      // 2. Draw Q diagonal.
      eqQ[i] = drawQDiag(betaPath, 2.5, 0.001, rng);
      // 3. Compute residuals and draw log-vol.
      const e: number[] = [];
      for (let t = 0; t < T; t++) e[t] = y[t] - dot(X[t], betaPath[t]);
      drawLogVolPath(e, eqLogH[i], phi, eqMu[i], eqSig2Xi[i], rng);
      // 4. Draw mu and sig2Xi.
      {
        const n1 = T - 1;
        let sy = 0, sx = 0, sxx = 0, sxy = 0;
        for (let t = 1; t < T; t++) {
          const yt = eqLogH[i][t];
          const xt = eqLogH[i][t - 1];
          sy += yt; sx += xt; sxx += xt * xt; sxy += xt * yt;
        }
        const den = (1 - phi) * (1 - phi) * n1 / eqSig2Xi[i] + 1e-6;
        const num = ((1 - phi) / eqSig2Xi[i]) * (sy - phi * sx) + 1e-6 * eqMu[i];
        eqMu[i] = normalDraw(rng, num / den, 1 / Math.sqrt(den));
        let sse = 0;
        for (let t = 1; t < T; t++) {
          const pred = eqMu[i] + phi * (eqLogH[i][t - 1] - eqMu[i]);
          sse += (eqLogH[i][t] - pred) ** 2;
        }
        eqSig2Xi[i] = invGammaDraw(rng, 2.5 + n1 / 2, 0.001 + sse / 2);
      }
      if (store) {
        keepBeta[i] = keepBeta[i] || [];
        keepLogH[i] = keepLogH[i] || [];
        keepBeta[i].push(betaPath);
        keepLogH[i].push(eqLogH[i].slice());
      }
    }
    if (store) kept++;
  }

  // Aggregate posterior means and credible intervals.
  const nDraws = keepBeta[0]?.length ?? 0;
  const posteriorMean: number[][][] = Array(T).fill(0).map(() =>
    Array(nEq).fill(0).map(() => Array(K).fill(0)));
  const posteriorStd: number[][][] = Array(T).fill(0).map(() =>
    Array(nEq).fill(0).map(() => Array(K).fill(0)));
  const volMean: number[][] = Array(T).fill(0).map(() => Array(nEq).fill(0));

  for (let i = 0; i < nEq; i++) {
    for (let t = 0; t < T; t++) {
      for (let k = 0; k < K; k++) {
        let s = 0, s2 = 0;
        for (let d = 0; d < nDraws; d++) {
          const v = keepBeta[i][d][t][k];
          s += v; s2 += v * v;
        }
        posteriorMean[t][i][k] = s / nDraws;
        posteriorStd[t][i][k] = Math.sqrt(Math.max((s2 - s * s / nDraws) / Math.max(nDraws - 1, 1), 0));
      }
      let vs = 0;
      for (let d = 0; d < nDraws; d++) vs += keepLogH[i][d][t];
      volMean[t][i] = vs / nDraws;
    }
  }

  const credibleInterval: number[][][][] = Array(T).fill(0).map(() =>
    Array(nEq).fill(0).map(() => Array(K).fill(0).map(() => [0, 0])));
  // Empirical posterior quantiles; do not impose a normal approximation.
  for (let t = 0; t < T; t++)
    for (let i = 0; i < nEq; i++)
      for (let k = 0; k < K; k++) {
        const samples = keepBeta[i].map(draw => draw[t][k]);
        credibleInterval[t][i][k][0] = sampleQuantile(samples, 0.025);
        credibleInterval[t][i][k][1] = sampleQuantile(samples, 0.975);
      }

  const latest = Array(nEq).fill(0).map(() => Array(K).fill(0));
  for (let i = 0; i < nEq; i++)
    for (let k = 0; k < K; k++) latest[i][k] = posteriorMean[T - 1][i][k];

  const posteriorMeanStdVol: number[][] = Array(T).fill(0).map(() => Array(nEq).fill(0));
  for (let t = 0; t < T; t++)
    for (let i = 0; i < nEq; i++) posteriorMeanStdVol[t][i] = Math.exp(0.5 * volMean[t][i]);

  const logPredictiveLikelihood = NaN;
  warnings.push('MCMC convergence is not assessed (no multi-chain R-hat/ESS diagnostics); posterior draws are exploratory and are not certified for inference.');
  warnings.push('Forecast intervals condition on posterior-mean coefficients and current volatility; they omit future coefficient-state evolution and cross-equation shock covariance, so they are approximate.');
  warnings.push('Log predictive likelihood is unavailable because a proper out-of-sample predictive density is not implemented.');

  return {
    nEq, lags, T, K,
    coefficients: { posteriorMean, credibleInterval, latest },
    volatility: { posteriorMeanLogVol: volMean, posteriorMeanStd: posteriorMeanStdVol },
    logPredictiveLikelihood,
    // A completed Gibbs loop is not evidence of convergence.
    converged: false,
    warnings,
    nDraws,
    forecast: (hzs: number[], originIndex?: number): TvpVarForecast => {
      const origin = originIndex ?? T - 1;
      if (!Number.isInteger(origin) || origin < 0 || origin >= T) {
        throw new RangeError('Forecast originIndex is outside the estimated sample.');
      }
      if (hzs.some(h => !Number.isInteger(h) || h < 1)) {
        throw new RangeError('Forecast horizons must be positive integers.');
      }
      const history = Y.slice(0, origin + 1).map(row => row.slice());
      const requested = new Set(hzs);
      const forecastMean = new Map<number, number[]>();
      const forecastInterval = new Map<number, number[][]>();
      const maxHorizon = hzs.length ? Math.max(...hzs) : 0;
      for (let step = 1; step <= maxHorizon; step++) {
        const regressors = [1];
        for (let lag = 1; lag <= lags; lag++) {
          const lagged = history[history.length - lag];
          if (!lagged) throw new Error('Insufficient history for requested VAR lag order.');
          for (let j = 0; j < nEq; j++) regressors.push(lagged[j]);
        }
        const rowMean = Array(nEq).fill(0);
        const rowInterval: number[][] = [];
        for (let eq = 0; eq < nEq; eq++) {
          const beta = posteriorMean[origin][eq];
          const betaVariance = posteriorStd[origin][eq];
          const meanValue = dot(regressors, beta);
          let predictiveVariance = posteriorMeanStdVol[origin][eq] ** 2;
          for (let k = 0; k < K; k++) predictiveVariance += regressors[k] ** 2 * betaVariance[k] ** 2;
          const sd = Math.sqrt(Math.max(predictiveVariance, 0));
          rowMean[eq] = meanValue;
          rowInterval.push([meanValue - 1.96 * sd, meanValue + 1.96 * sd]);
        }
        history.push(rowMean);
        if (requested.has(step)) {
          forecastMean.set(step, rowMean);
          forecastInterval.set(step, rowInterval);
        }
      }
      return {
        origin,
        horizons: hzs,
        mean: hzs.map(h => forecastMean.get(h) ?? Array(nEq).fill(NaN)),
        interval: hzs.map(h => forecastInterval.get(h) ?? Array(nEq).fill(0).map(() => [NaN, NaN])),
      };
    },
  };
}

function emptyResult(nEq: number, lags: number, K: number, warnings: string[]): TvpVarResult {
  return {
    nEq, lags, T: 0, K,
    coefficients: { posteriorMean: [], credibleInterval: [], latest: [] },
    volatility: { posteriorMeanLogVol: [], posteriorMeanStd: [] },
    logPredictiveLikelihood: NaN,
    converged: false,
    warnings,
    nDraws: 0,
    forecast: () => ({ origin: -1, horizons: [], mean: [], interval: [] }),
  };
}
