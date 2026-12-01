import { multiply, multiplyMV, multiplyVM, transpose, identity, inverse, sumSq, col, uncol, sub } from './matrix';
import { mean, variance, std, tTwoSidedP, tCritical, durbinWatson } from './statistics';

export interface OlsOptions {
  /** Whether to prepend a column of ones (intercept). Default true. */
  intercept?: boolean;
}

export interface OlsResult {
  /** Estimated coefficients (including intercept first if requested). */
  coefficients: number[];
  /** Standard errors of coefficients. */
  standardErrors: number[];
  /** t-statistics. */
  tStats: number[];
  /** Two-sided p-values. */
  pValues: number[];
  /** R-squared. */
  rSquared: number;
  /** Adjusted R-squared. */
  adjustedRSquared: number;
  /** F-statistic for overall significance. */
  fStatistic: number | null;
  /** F-statistic p-value. */
  fPValue: number | null;
  /** Residuals (y - X beta). */
  residuals: number[];
  /** Fitted values. */
  fitted: number[];
  /** Residual standard error (sigma hat). */
  residualStdError: number;
  /** Degrees of freedom (residual). */
  dfResidual: number;
  /** Number of observations. */
  n: number;
  /** Number of parameters (including intercept). */
  k: number;
  /** (X'X)^-1 covariance matrix scaled by sigma^2. */
  covarianceMatrix: number[][];
  /** Convergence / identification flag. */
  identified: boolean;
  /** Warning messages, if any. */
  warnings: string[];
}

export function ols(X: number[][], y: number[], options: OlsOptions = {}): OlsResult {
  const warnings: string[] = [];
  const n = y.length;
  const intercept = options.intercept !== false;

  if (n === 0) throw new Error('OLS requires at least one observation.');
  const kRaw = X[0]?.length ?? 0;
  const k = intercept ? kRaw + 1 : kRaw;
  if (n <= k) {
    warnings.push(`Insufficient observations (n=${n}) for ${k} parameters; results are not identified.`);
    return emptyOls(n, k, warnings);
  }

  // Build design matrix with intercept column first.
  const design: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    if (intercept) row.push(1);
    for (let j = 0; j < kRaw; j++) row.push(X[i][j]);
    design.push(row);
  }

  let xtx: number[][];
  let xty: number[];
  try {
    const Xm = design as number[][];
    const Xt = transpose(Xm);
    xtx = multiply(Xt, Xm);
    const ym = col(y);
    xty = uncol(multiply(Xt, ym));
  } catch {
    warnings.push('Design matrix is not full rank; OLS not identified.');
    return emptyOls(n, k, warnings);
  }

  let beta: number[];
  let xtxInv: number[][];
  try {
    xtxInv = inverse(xtx);
    beta = multiplyMV(xtxInv, xty);
  } catch {
    warnings.push("X'X is singular or near-singular; OLS not identified (collinearity).");
    return emptyOls(n, k, warnings);
  }

  const fitted = multiplyMV(design, beta);
  const residuals = sub(y, fitted);
  const ssr = sumSq(residuals);
  const yMean = mean(y);
  const sst = sumSq(y.map(v => v - yMean));
  const dfResidual = n - k;

  const rSquared = sst === 0 ? 1 : 1 - ssr / sst;
  const adjustedRSquared = dfResidual <= 1 || n <= 1 ? NaN : 1 - (1 - rSquared) * (n - 1) / dfResidual;

  let residualStdError = NaN;
  let covarianceMatrix: number[][] = zeros2(k);
  let standardErrors: number[] = Array(k).fill(NaN);
  let tStats: number[] = Array(k).fill(NaN);
  let pValues: number[] = Array(k).fill(NaN);

  if (dfResidual > 0 && ssr >= 0) {
    residualStdError = Math.sqrt(ssr / dfResidual);
    const sigma2 = ssr / dfResidual;
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) covarianceMatrix[i][j] = xtxInv[i][j] * sigma2;
      standardErrors[i] = Math.sqrt(Math.max(covarianceMatrix[i][i], 0));
      tStats[i] = standardErrors[i] > 0 ? beta[i] / standardErrors[i] : NaN;
      pValues[i] = !Number.isFinite(tStats[i]) ? NaN : tTwoSidedP(tStats[i], dfResidual);
    }
  }

  let fStatistic: number | null = null;
  let fPValue: number | null = null;
  const dfModel = k - (intercept ? 1 : 0);
  if (dfModel > 0 && dfResidual > 0 && sst > 0) {
    const mss = sst - ssr;
    fStatistic = (mss / dfModel) / (ssr / dfResidual);
    fPValue = fStatF(fStatistic, dfModel, dfResidual);
  }

  const dw = durbinWatson(residuals);
  if (Number.isFinite(dw)) {
    warnings.push(`Durbin-Watson = ${dw.toFixed(3)}. Values near 2 indicate no first-order autocorrelation.`);
  }

  return {
    coefficients: beta,
    standardErrors,
    tStats,
    pValues,
    rSquared,
    adjustedRSquared,
    fStatistic,
    fPValue,
    residuals,
    fitted,
    residualStdError,
    dfResidual,
    n,
    k,
    covarianceMatrix,
    identified: true,
    warnings,
  };
}

function zeros2(k: number): number[][] {
  return Array.from({ length: k }, () => Array(k).fill(0));
}

function emptyOls(n: number, k: number, warnings: string[]): OlsResult {
  return {
    coefficients: Array(k).fill(NaN),
    standardErrors: Array(k).fill(NaN),
    tStats: Array(k).fill(NaN),
    pValues: Array(k).fill(NaN),
    rSquared: NaN,
    adjustedRSquared: NaN,
    fStatistic: null,
    fPValue: null,
    residuals: [],
    fitted: [],
    residualStdError: NaN,
    dfResidual: n - k,
    n,
    k,
    covarianceMatrix: zeros2(k),
    identified: false,
    warnings,
  };
}

/** F-distribution CDF approximation via relationship to t: F(1, d) = t(d)^2.
 * General F CDF via numerical integration is complex; we approximate the
 * p-value for the overall F test using the relationship to the incomplete
 * beta. Here we use a simple numerical approach: approximate F survival.
 */
function fStatF(f: number, df1: number, df2: number): number | null {
  if (!Number.isFinite(f) || f < 0 || df1 <= 0 || df2 <= 0) return null;
  // For the overall F test with df1 >= 1, approximate p-value using the
  // fact that F = t^2 when df1=1; for general df1 we use a log-space
  // approximation of the F survival function via the regularized incomplete
  // beta computed numerically. A pragmatic, defensible approximation:
  if (df1 === 1) {
    const t = Math.sqrt(f);
    return tTwoSidedP(t, df2);
  }
  // General case: use the normal approximation to log(F) (Wilson-Hilferty).
  // F^(1/3) approx normal. Not exact but bounds the p-value sensibly.
  const h1 = df1 / (df1 + df2);
  const h2 = 1 - h1;
  // Use a numerical integration-free approximation: p ≈ 1 - Phi transform.
  const z = (Math.pow(f, 1/3) - (1 - 2/(9*df1))) / Math.sqrt(2/(9*df1));
  const p = 2 * (1 - normalCdfFromStat(z));
  return Math.max(0, Math.min(1, p));
}

function normalCdfFromStat(z: number): number {
  // inline normal CDF to avoid circular import
  if (z < -8) return 0;
  if (z > 8) return 1;
  const b = [0.319381530, -0.356563782, 1.781477937, -1.821255978, 1.330274429];
  const p = 0.2316419;
  const t = 1 / (1 + p * Math.abs(z));
  let poly = ((((b[4] * t + b[3]) * t + b[2]) * t + b[1]) * t + b[0]) * t;
  const cdf = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
  return z < 0 ? 1 - cdf : cdf;
}
