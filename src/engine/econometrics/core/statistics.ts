/**
 * Descriptive statistics and distribution functions for the econometric
 * engine. All implementations are dependency-free and numerically stable
 * for the sample sizes and degrees of freedom encountered in OLS,
 * Markov-switching, NARDL, and TVP-VAR inference.
 */

export function mean(x: number[]): number {
  if (x.length === 0) return NaN;
  return x.reduce((s, v) => s + v, 0) / x.length;
}

export function variance(x: number[], sample = true): number {
  const n = x.length;
  if (n === 0) return NaN;
  const m = mean(x);
  const s = x.reduce((acc, v) => acc + (v - m) * (v - m), 0);
  const d = sample ? n - 1 : n;
  return d <= 0 ? NaN : s / d;
}

export function std(x: number[], sample = true): number {
  return Math.sqrt(variance(x, sample));
}

export function cov(x: number[], y: number[], sample = true): number {
  const n = Math.min(x.length, y.length);
  if (n === 0) return NaN;
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  const d = sample ? n - 1 : n;
  if (d <= 0) return NaN;
  let s = 0;
  for (let i = 0; i < n; i++) s += (x[i] - mx) * (y[i] - my);
  return s / d;
}

export function corr(x: number[], y: number[]): number {
  const c = cov(x, y);
  const sx = std(x); const sy = std(y);
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx === 0 || sy === 0) return NaN;
  return c / (sx * sy);
}

/** ---- Normal distribution ---- */

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, ~1e-7 accuracy). */
export function normalCdf(z: number): number {
  if (z < -8) return 0;
  if (z > 8) return 1;
  const b = [0.319381530, -0.356563782, 1.781477937, -1.821255978, 1.330274429];
  const p = 0.2316419;
  const t = 1 / (1 + p * Math.abs(z));
  let poly = ((((b[4] * t + b[3]) * t + b[2]) * t + b[1]) * t + b[0]) * t;
  const cdf = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
  return z < 0 ? 1 - cdf : cdf;
}

/** Standard normal quantile via bisection on normalCdf. */
export function normalQuantile(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  let lo = -12, hi = 12;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** ---- Gamma function (Lanczos approximation) ---- */

const LANCZOS_G = 7;
const LANCZOS_COEFFS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.3234287776531, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

export function logGamma(x: number): number {
  if (x <= 0) return NaN;
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  let tmp = x - 1;
  let ser = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) ser += LANCZOS_COEFFS[i] / (tmp + i);
  const xTmp = tmp + LANCZOS_G + 0.5;
  return Math.log(Math.sqrt(2 * Math.PI) * ser) - xTmp + (tmp + 0.5) * Math.log(xTmp);
}

export function gamma(x: number): number {
  return Math.exp(logGamma(x));
}

/** ---- Student t distribution ---- */

export function tPdf(t: number, df: number): number {
  if (df <= 0) return NaN;
  const num = gamma((df + 1) / 2);
  const den = Math.sqrt(df * Math.PI) * gamma(df / 2);
  return (num / den) * Math.pow(1 + t * t / df, -(df + 1) / 2);
}

/** Student t CDF via the regularized incomplete beta function
 *  (Numerical Recipes continued fraction). Accurate and non-recursive.
 *
 *  If T ~ t(df): for x = df/(df+t^2),
 *    t >= 0:  P(T <= t) = 1 - 0.5 * I_x(df/2, 0.5)
 *    t < 0:   P(T <= t) = 0.5 * I_x(df/2, 0.5)
 */
export function tCdf(t: number, df: number): number {
  if (!Number.isFinite(t)) return t < 0 ? 0 : 1;
  if (df <= 0) return NaN;
  const x = df / (df + t * t);
  const ib = betai(x, df / 2, 0.5);
  return t >= 0 ? 1 - 0.5 * ib : 0.5 * ib;
}

/** Continued fraction for the incomplete beta function (Numerical Recipes). */
function betacf(x: number, a: number, b: number): number {
  const MAXIT = 200;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  let qab = a + b;
  let qap = a + 1;
  let qam = a - 1;
  let c = 1;
  let d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 0; m < MAXIT; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
function betai(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(x, a, b)) / a;
  return 1 - (bt * betacf(1 - x, b, a)) / b;
}

/** Two-sided p-value for a t-statistic. */
export function tTwoSidedP(t: number, df: number): number {
  if (df <= 0) return NaN;
  return 2 * (1 - tCdf(Math.abs(t), df));
}

/** t critical value (two-sided) via bisection on tCdf. */
export function tCritical(alpha: number, df: number): number {
  // two-sided: P(|T| > crit) = alpha => tCdf(crit) = 1 - alpha/2
  const target = 1 - alpha / 2;
  let lo = 0, hi = 20;
  // expand hi if needed
  while (tCdf(hi, df) < target && hi < 1e6) hi *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Durbin-Watson statistic for residuals. */
export function durbinWatson(resid: number[]): number {
  if (resid.length < 2) return NaN;
  let num = 0, den = 0;
  for (let i = 1; i < resid.length; i++) num += (resid[i] - resid[i - 1]) ** 2;
  for (const r of resid) den += r * r;
  return den === 0 ? NaN : num / den;
}
