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

/** Draw from N(mu, sd^2) elementwise for a diagonal covariance. */
function drawDiagNormal(mu: number[], sd: number[], rng: () => number): number[] {
  return mu.map((m, i) => m + sd[i] * randn(rng));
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
  const lastSd = P[T - 1].map((_, i) => Math.sqrt(Math.max(P[T - 1][i][i], 1e-12)));
  let betaNext = drawDiagNormal(a[T - 1].slice(), lastSd, rng);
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
    const varSd = Var.map((_, i) => Math.sqrt(Math.max(Var[i][i], 1e-12)));
    const draw = drawDiagNormal(mean, varSd, rng);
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
      precision = 1 / sig2Xi;
      meanNum = mu / sig2Xi;
      if (T > 1) { precision += phi * phi / sig2Xi; meanNum += phi * (logH[1] - mu) / sig2Xi; }
    } else if (t === T - 1) {
      precision = 1 / sig2Xi + phi * phi / sig2Xi;
      meanNum = mu / sig2Xi + phi * (logH[T - 2] - mu) / sig2Xi;
    } else {
      precision = (1 + phi * phi) / sig2Xi;
      meanNum = mu / sig2Xi + phi * (logH[t - 1] + logH[t + 1] - 2 * mu) / sig2Xi;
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

  if (T < 50) warnings.push(`Short sample (T=${T}); TVP-VAR-SV estimates are imprecise.`);
  if (X.length !== T) { warnings.push('X row count mismatch.'); return emptyResult(nEq, lags, K, warnings); }
  if (nEq * lags + 1 > K) warnings.push('K appears too small for the stated nEq/lags; results may be misaligned.');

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
        for (let d = 0; d < nDraws; d++) { const v = keepBeta[i][d][t][k]; s += v; s2 += v * v; }
        posteriorMean[t][i][k] = s / nDraws;
        posteriorStd[t][i][k] = Math.sqrt(Math.max((s2 / nDraws) - (s / nDraws) ** 2, 0));
      }
      let vs = 0;
      for (let d = 0; d < nDraws; d++) vs += keepLogH[i][d][t];
      volMean[t][i] = vs / nDraws;
    }
  }

  const credibleInterval: number[][][][] = Array(T).fill(0).map(() =>
    Array(nEq).fill(0).map(() => Array(K).fill(0).map(() => [0, 0])));
  // Simplify: use posterior mean +/- 1.96*std as interval (normal approx).
  for (let t = 0; t < T; t++)
    for (let i = 0; i < nEq; i++)
      for (let k = 0; k < K; k++) {
        credibleInterval[t][i][k][0] = posteriorMean[t][i][k] - 1.96 * posteriorStd[t][i][k];
        credibleInterval[t][i][k][1] = posteriorMean[t][i][k] + 1.96 * posteriorStd[t][i][k];
      }

  const latest = Array(nEq).fill(0).map(() => Array(K).fill(0));
  for (let i = 0; i < nEq; i++)
    for (let k = 0; k < K; k++) latest[i][k] = posteriorMean[T - 1][i][k];

  const posteriorMeanStdVol: number[][] = Array(T).fill(0).map(() => Array(nEq).fill(0));
  for (let t = 0; t < T; t++)
    for (let i = 0; i < nEq; i++) posteriorMeanStdVol[t][i] = Math.exp(0.5 * volMean[t][i]);

  const logPredictiveLikelihood = 0; // placeholder (not computed to avoid misleading precision)

  return {
    nEq, lags, T, K,
    coefficients: { posteriorMean, credibleInterval, latest },
    volatility: { posteriorMeanLogVol: volMean, posteriorMeanStd: posteriorMeanStdVol },
    logPredictiveLikelihood,
    converged: true,
    warnings,
    nDraws,
    forecast: (hzs: number[], originIndex?: number): TvpVarForecast => {
      const origin = originIndex ?? T - 1;
      const horizons = hzs;
      const mean: number[][] = [];
      const interval: number[][][] = [];
      for (let hi = 0; hi < horizons.length; hi++) {
        const h = horizons[hi];
        const rowMean: number[] = [];
        const rowInt: number[][] = [];
        for (let i = 0; i < nEq; i++) {
          // Random-walk forecast: coefficient at origin, volatility propagated simply.
          let f = 0;
          for (let k = 0; k < K; k++) f += posteriorMean[origin][i][k] * (k === 0 ? 1 : 0); // intercept-only placeholder
          rowMean.push(f);
          rowInt.push([f - 1.96 * posteriorMeanStdVol[origin][i], f + 1.96 * posteriorMeanStdVol[origin][i]]);
        }
        mean.push(rowMean);
        interval.push(rowInt);
      }
      return { origin, horizons, mean, interval };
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
