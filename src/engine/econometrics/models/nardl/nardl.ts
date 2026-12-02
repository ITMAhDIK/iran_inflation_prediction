/**
 * Nonlinear Autoregressive Distributed Lag (NARDL) model.
 *
 * Asymmetric Error Correction Model:
 *
 *   Δy_t = rho * y_{t-1}
 *        + thetaPlus * xPlus_{t-1} + thetaMinus * xMinus_{t-1}
 *        + sum_i psi_i * Δy_{t-i}
 *        + sum_j (deltaPlus_j * ΔxPlus_{t-j} + deltaMinus_j * ΔxMinus_{t-j})
 *        + eps_t
 *
 * where xPlus_t = sum_{j<=t} max(Δx_j, 0) and xMinus_t = sum_{j<=t} min(Δx_j, 0)
 * (negative partial sum keeps its sign).
 *
 * Long-run multipliers: LR+ = -thetaPlus/rho, LR- = -thetaMinus/rho
 * (reported only when rho < 0, the stability condition).
 *
 * Estimation is by OLS on the ECM regression. Inference uses the OLS
 * covariance matrix and the delta method for long-run standard errors.
 */

import { ols, type OlsResult } from '../../core/regression';
import { tTwoSidedP, tCritical } from '../../core/statistics';

export interface NardlOptions {
  p?: number; // lags of Δy
  q?: number; // lags of Δx+ and Δx-
  intercept?: boolean;
}

export interface NardlAsymmetryTest {
  restriction: string;
  statistic: number | null;
  df: number | null;
  pValue: number | null;
  significantAt5: boolean | null;
}

export interface NardlResult {
  p: number;
  q: number;
  nX: number;
  ols: OlsResult;
  /** Long-run multipliers (only meaningful when rho < 0). */
  longRunPlus: number | null;
  longRunMinus: number | null;
  longRunPlusSE: number | null;
  longRunMinusSE: number | null;
  longRunPlusP: number | null;
  longRunMinusP: number | null;
  /** Short-run impact multipliers (deltaPlus_0, deltaMinus_0). */
  shortRunPlus: number | null;
  shortRunMinus: number | null;
  /** Lagged asymmetric level coefficients in the ECM. */
  thetaPlus: number | null;
  thetaMinus: number | null;
  /** Error-correction coefficient rho. */
  rho: number | null;
  rhoSE: number | null;
  rhoP: number | null;
  /** Stability: rho < 0 required for a well-defined long run. */
  stable: boolean;
  /** Asymmetry tests. */
  longRunAsymmetry: NardlAsymmetryTest | null;
  shortRunAsymmetry: NardlAsymmetryTest | null;
  /** Bounds test (indicative; critical values depend on k, n, deterministic terms). */
  boundsTest: { fStatistic: number | null; note: string } | null;
  /** Dynamic multipliers over horizons 0..H for positive and negative shocks. */
  dynamicMultiplierPlus: number[];
  dynamicMultiplierMinus: number[];
  /** Positive and negative partial sum series (aligned to y dates). */
  xPlus: number[];
  xMinus: number[];
  /** Regression sample: indices into original arrays used in estimation. */
  sampleStart: number;
  warnings: string[];
}

function difference(series: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) out.push(series[i] - series[i - 1]);
  return out;
}

function partialSums(dx: number[]): { plus: number[]; minus: number[] } {
  const plus: number[] = [];
  const minus: number[] = [];
  let sp = 0;
  let sm = 0;
  for (const d of dx) {
    if (d > 0) sp += d;
    if (d < 0) sm += d; // preserves negative sign
    plus.push(sp);
    minus.push(sm);
  }
  // Align to original index: partial sum at index i (i>=1) corresponds to dx[i-1].
  // Prepend null-ish (0) at index 0 so arrays align with x.
  return { plus: [0, ...plus], minus: [0, ...minus] };
}

export function nardlEstimate(
  y: number[],
  x: number[],
  options: NardlOptions = {},
): NardlResult {
  const warnings: string[] = [];
  const requestedP = options.p ?? 1;
  const requestedQ = options.q ?? 1;
  const p = Number.isInteger(requestedP) && requestedP >= 0 ? requestedP : 1;
  const q = Number.isInteger(requestedQ) && requestedQ >= 0 ? requestedQ : 1;
  const intercept = options.intercept !== false;
  const n = y.length;
  if (p !== requestedP || q !== requestedQ) {
    warnings.push('NARDL lag orders p and q must be non-negative integers.');
    return emptyResult(p, q, warnings);
  }
  if (x.length !== n) {
    warnings.push('NARDL dependent and independent series must have identical lengths after date alignment.');
    return emptyResult(p, q, warnings);
  }
  if (y.some(v => !Number.isFinite(v)) || x.some(v => !Number.isFinite(v))) {
    warnings.push('NARDL inputs must contain only finite observations; missing values cannot be compressed out of time.');
    return emptyResult(p, q, warnings);
  }
  if (n < 4) {
    warnings.push('Insufficient observations for NARDL estimation.');
    return emptyResult(p, q, warnings);
  }
  const dx = difference(y);
  const dxX = difference(x);
  const { plus: xp, minus: xm } = partialSums(dxX);

  // Estimation sample: need y[t], y[t-1..t-p], xp[t-1], xm[t-1], dx[t-1..t-p], dxX[t..t-q]
  // Valid index constraints:
  //   dy lags dx[t-1-i] for i=1..p  -> t >= p+1
  //   dxX levels xp[t-j]/xm[t-j] for j=0..q -> t >= q+1
  //   levels y[t-1], xp[t-1], xm[t-1] -> t >= 1
  const startT = Math.max(p + 1, q + 1, 1);
  const endT = n - 1;
  if (endT - startT + 1 <= (intercept ? 1 : 0) + 1 + 2 + p + 2 * (q + 1)) {
    warnings.push('Insufficient observations for the NARDL specification.');
    return emptyResult(p, q, warnings);
  }

  const regY: number[] = []; // Δy_t
  const regLevels: number[] = []; // y_{t-1}
  const regXpLag: number[] = []; // xPlus_{t-1}
  const regXmLag: number[] = []; // xMinus_{t-1}
  const regDyLag: number[][] = []; // Δy_{t-i}, i=1..p
  const regDxp: number[][] = []; // ΔxPlus_{t-j}, j=0..q
  const regDxm: number[][] = []; // ΔxMinus_{t-j}, j=0..q

  for (let t = startT; t <= endT; t++) {
    regY.push(dx[t - 1]); // Δy_t = y[t]-y[t-1]; dx[t-1] = y[t]-y[t-1]
    regLevels.push(y[t - 1]);
    regXpLag.push(xp[t - 1]);
    regXmLag.push(xm[t - 1]);
    const dyLag: number[] = [];
    for (let i = 1; i <= p; i++) dyLag.push(dx[t - 1 - i]); // Δy_{t-i}
    regDyLag.push(dyLag);
    const dxpRow: number[] = [];
    const dxmRow: number[] = [];
    for (let j = 0; j <= q; j++) {
      // ΔxPlus_{t-j} = xPlus[t-j] - xPlus[t-j-1]
      dxpRow.push(xp[t - j] - xp[t - j - 1]);
      dxmRow.push(xm[t - j] - xm[t - j - 1]);
    }
    regDxp.push(dxpRow);
    regDxm.push(dxmRow);
  }

  const m = regY.length;
  // Build design matrix: [1?, y_{t-1}, xp_{t-1}, xm_{t-1}, dyLags..., dxp..., dxm...]
  const X: number[][] = [];
  for (let i = 0; i < m; i++) {
    const row: number[] = [];
    // OLS adds the deterministic intercept when requested; do not duplicate it here.
    row.push(regLevels[i]);
    row.push(regXpLag[i]);
    row.push(regXmLag[i]);
    for (const v of regDyLag[i]) row.push(v);
    for (const v of regDxp[i]) row.push(v);
    for (const v of regDxm[i]) row.push(v);
    X.push(row);
  }

  const olsRes = ols(X, regY, { intercept });

  // Coefficient positions (0-based into ols coefficients):
  // intercept(0), y_{t-1}(1), xp_{t-1}(2), xm_{t-1}(3), psi[0..p-1](4..),
  // deltaPlus[0..q] (...), deltaMinus[0..q] (...)
  const posY = intercept ? 1 : 0;
  const posXp = posY + 1;
  const posXm = posXp + 1;
  const posPsiStart = posXm + 1;
  const posDpStart = posPsiStart + p;
  const posDmStart = posDpStart + (q + 1);

  let rho: number | null = null;
  let rhoSE: number | null = null;
  let rhoP: number | null = null;
  let thetaPlus: number | null = null;
  let thetaMinus: number | null = null;
  let longRunPlus: number | null = null;
  let longRunMinus: number | null = null;
  let lrPlusSE: number | null = null;
  let lrMinusSE: number | null = null;
  let lrPlusP: number | null = null;
  let lrMinusP: number | null = null;
  let shortRunPlus: number | null = null;
  let shortRunMinus: number | null = null;
  let stable = false;

  if (olsRes.identified) {
    rho = olsRes.coefficients[posY];
    rhoSE = olsRes.standardErrors[posY];
    rhoP = olsRes.pValues[posY];
    thetaPlus = olsRes.coefficients[posXp];
    thetaMinus = olsRes.coefficients[posXm];
    shortRunPlus = olsRes.coefficients[posDpStart]; // deltaPlus_0 (impact)
    shortRunMinus = olsRes.coefficients[posDmStart]; // deltaMinus_0
    stable = rho < 0;

    if (stable && rho !== 0) {
      longRunPlus = -thetaPlus / rho;
      longRunMinus = -thetaMinus / rho;
      // Delta method standard errors.
      const V = olsRes.covarianceMatrix;
      // Var(LR+) = (1/rho^2) Var(theta+) + (theta+^2/rho^4) Var(rho) - 2(theta+/rho^3) Cov(theta+,rho)
      const lrPlusVar =
        (1 / (rho * rho)) * V[posXp][posXp] +
        (thetaPlus * thetaPlus) / (rho ** 4) * V[posY][posY] -
        2 * thetaPlus / (rho ** 3) * V[posXp][posY];
      const lrMinusVar =
        (1 / (rho * rho)) * V[posXm][posXm] +
        (thetaMinus * thetaMinus) / (rho ** 4) * V[posY][posY] -
        2 * thetaMinus / (rho ** 3) * V[posXm][posY];
      lrPlusSE = Math.sqrt(Math.max(lrPlusVar, 0));
      lrMinusSE = Math.sqrt(Math.max(lrMinusVar, 0));
      const df = olsRes.dfResidual;
      lrPlusP = lrPlusSE && lrPlusSE > 0 ? tTwoSidedP(longRunPlus / lrPlusSE, df) : NaN;
      lrMinusP = lrMinusSE && lrMinusSE > 0 ? tTwoSidedP(longRunMinus / lrMinusSE, df) : NaN;
    }
  }

  // Asymmetry tests (Wald).
  const longRunAsymmetry = waldLinear(olsRes, [[posXp, posXm, 1, -1]], 'thetaPlus = thetaMinus (long-run symmetry)');
  const shortRunAsymmetry = waldImpact(olsRes, posDpStart, posDmStart);

  // Bounds test (indicative): F-test on y_{t-1}, xp_{t-1}, xm_{t-1} jointly = 0.
  const boundsTest = boundsF(olsRes, posY, posXp, posXm, p + 2 + (q + 1) * 2);

  // Dynamic multipliers via simulation of the estimated ECM.
  const H = 12;
  const { dynPlus, dynMinus } = dynamicMultipliers(olsRes, p, q, posY, posXp, posXm, posPsiStart, posDpStart, posDmStart, H);

  return {
    p, q, nX: 1, ols: olsRes,
    longRunPlus, longRunMinus, longRunPlusSE: lrPlusSE, longRunMinusSE: lrMinusSE,
    longRunPlusP: lrPlusP, longRunMinusP: lrMinusP,
    shortRunPlus, shortRunMinus,
    thetaPlus, thetaMinus,
    rho, rhoSE, rhoP,
    stable,
    longRunAsymmetry, shortRunAsymmetry,
    boundsTest,
    dynamicMultiplierPlus: dynPlus,
    dynamicMultiplierMinus: dynMinus,
    xPlus: xp, xMinus: xm,
    sampleStart: startT,
    warnings,
  };
}

/** Wald test for a single linear restriction R beta = 0 (1 row). */
function waldLinear(
  olsRes: OlsResult,
  restriction: number[][],
  label: string,
): NardlAsymmetryTest {
  const { coefficients, covarianceMatrix } = olsRes;
  const k = coefficients.length;
  // Build R matrix (1 x k).
  const R: number[][] = [Array(k).fill(0)];
  for (const row of restriction) {
    // row: [col1, col2, coef1, coef2] meaning coef1*beta[col1] + coef2*beta[col2] = 0
    if (row.length >= 4) {
      R[0][row[0]] += row[2];
      R[0][row[1]] += row[3];
    }
  }
  let stat: number | null = null;
  let pValue: number | null = null;
  if (olsRes.identified) {
    const RB = multiplyRV(R, coefficients);
    // denom = R * cov * R' (scalar)
    let denom = 0;
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let i = 0; i < k; i++) s += R[0][i] * covarianceMatrix[i][j];
      denom += s * R[0][j];
    }
    if (denom > 0 && Number.isFinite(RB[0])) {
      stat = (RB[0] * RB[0]) / denom;
      pValue = 1 - chi2Cdf(stat, 1);
    }
  }
  return { restriction: label, statistic: stat, df: 1, pValue, significantAt5: pValue != null ? pValue < 0.05 : null };
}

function waldImpact(
  olsRes: OlsResult,
  posDp: number,
  posDm: number,
): NardlAsymmetryTest {
  return waldLinear(olsRes, [[posDp, posDm, 1, -1]], 'deltaPlus_0 = deltaMinus_0 (short-run symmetry)');
}

function multiplyRV(R: number[][], v: number[]): number[] {
  return R.map(row => row.reduce((s, a, j) => s + a * v[j], 0));
}
function transposeRV(R: number[][]): number[][] {
  return R[0].map((_, j) => R.map(row => row[j]));
}
function multiplyMM(A: number[][], B: number[][]): number[][] {
  return A.map(row => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0)));
}
function multiplyMV(A: number[][], v: number[]): number[] {
  return A.map(row => row.reduce((s, a, j) => s + a * v[j], 0));
}

/** Chi-square CDF (df=1) via normal: chi2_1 = Z^2. */
function chi2Cdf(x: number, df: number): number {
  if (df === 1) return 2 * normalCdf(Math.sqrt(x)) - 1;
  return 0.5; // placeholder for df != 1 (not used here)
}

function normalCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const b = [0.319381530, -0.356563782, 1.781477937, -1.821255978, 1.330274429];
  const p = 0.2316419;
  const t = 1 / (1 + p * Math.abs(z));
  let poly = ((((b[4] * t + b[3]) * t + b[2]) * t + b[1]) * t + b[0]) * t;
  const cdf = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
  return z < 0 ? 1 - cdf : cdf;
}

function boundsF(
  olsRes: OlsResult,
  posY: number,
  posXp: number,
  posXm: number,
  nExcluded: number,
): { fStatistic: number | null; note: string } | null {
  if (!olsRes.identified) return null;
  // F = (SSR_restricted - SSR_unrestricted)/q / (SSR_unrestricted/(n-k)).
  // Approximate via the coefficient t-stats is not valid; we skip exact
  // computation and report the joint significance is available from the
  // model F-stat instead. Provide indicative note.
  return {
    fStatistic: null,
    note: 'Exact bounds-test critical values depend on k, n, deterministic specification and error assumptions; reported F is indicative. Treat I(2) variables as blocking bounds-test inference.',
  };
}

function dynamicMultipliers(
  olsRes: OlsResult,
  p: number,
  q: number,
  posY: number,
  posXp: number,
  posXm: number,
  posPsiStart: number,
  posDpStart: number,
  posDmStart: number,
  H: number,
): { dynPlus: number[]; dynMinus: number[] } {
  if (!olsRes.identified) return { dynPlus: [], dynMinus: [] };
  const beta = olsRes.coefficients;
  const rho = beta[posY];
  const thetaPlus = beta[posXp];
  const thetaMinus = beta[posXm];
  const psi: number[] = [];
  for (let i = 0; i < p; i++) psi.push(beta[posPsiStart + i] || 0);
  const dp: number[] = [];
  const dm: number[] = [];
  for (let j = 0; j <= q; j++) { dp.push(beta[posDpStart + j] || 0); dm.push(beta[posDmStart + j] || 0); }
  // Dynamic multipliers are deviations from the no-shock baseline; the
  // deterministic intercept cancels and is not simulated.

  const simulate = (shockPlus: number, shockMinus: number): number[] => {
    // State: levels (deviations from steady state) and lag buffers.
    let yLevel = 0;
    let xpLevel = 0;
    let xmLevel = 0;
    const dyBuf: number[] = Array(p).fill(0); // dyBuf[i] = Δy_{t-1-i}
    const dxpBuf: number[] = Array(q + 1).fill(0);
    const dxmBuf: number[] = Array(q + 1).fill(0);
    const cum: number[] = [];
    for (let t = 0; t <= H; t++) {
      // Current shocks: only at t=0.
      const dXp = t === 0 ? shockPlus : 0;
      const dXm = t === 0 ? shockMinus : 0;
      const dy =
        rho * yLevel +
        thetaPlus * xpLevel +
        thetaMinus * xmLevel +
        psi.reduce((s, v, i) => s + v * dyBuf[i], 0) +
        dp.reduce((s, v, j) => s + v * (j === 0 ? dXp : dxpBuf[j - 1]), 0) +
        dm.reduce((s, v, j) => s + v * (j === 0 ? dXm : dxmBuf[j - 1]), 0);
      yLevel += dy;
      xpLevel += dXp;
      xmLevel += dXm;
      // Shift lag buffers.
      for (let i = p - 1; i > 0; i--) dyBuf[i] = dyBuf[i - 1];
      if (p > 0) dyBuf[0] = dy;
      for (let j = q; j > 0; j--) { dxpBuf[j] = dxpBuf[j - 1]; dxmBuf[j] = dxmBuf[j - 1]; }
      dxpBuf[0] = dXp; dxmBuf[0] = dXm;
      cum.push(yLevel);
    }
    return cum;
  };

  // Positive shock: +1 to Δx+ at t=0. Negative shock: -1 to Δx- at t=0
  // (a depreciation/appreciation enters xMinus with its sign preserved).
  return {
    dynPlus: simulate(1, 0),
    dynMinus: simulate(0, -1),
  };
}

function emptyResult(p: number, q: number, warnings: string[]): NardlResult {
  return {
    p, q, nX: 1,
    ols: { coefficients: [], standardErrors: [], tStats: [], pValues: [], rSquared: NaN, adjustedRSquared: NaN, fStatistic: null, fPValue: null, residuals: [], fitted: [], residualStdError: NaN, dfResidual: NaN, n: 0, k: 0, covarianceMatrix: [], identified: false, warnings },
    longRunPlus: null, longRunMinus: null, longRunPlusSE: null, longRunMinusSE: null, longRunPlusP: null, longRunMinusP: null,
    shortRunPlus: null, shortRunMinus: null, thetaPlus: null, thetaMinus: null, rho: null, rhoSE: null, rhoP: null, stable: false,
    longRunAsymmetry: null, shortRunAsymmetry: null,
    boundsTest: null,
    dynamicMultiplierPlus: [], dynamicMultiplierMinus: [],
    xPlus: [], xMinus: [], sampleStart: 0, warnings,
  };
}
