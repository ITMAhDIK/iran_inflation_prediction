/**
 * Hyperinflation risk engine.
 *
 * Combines information from the econometric models without pretending they
 * estimate the same quantity. Any composite score is explicitly labeled as
 * a heuristic, not a statistically calibrated probability.
 *
 * Design rule: never present a failed/unavailable model as a successful
 * estimation, and never confuse a high-inflation regime with a formal
 * hyperinflation classification.
 */

export type InflationRegime = 'low' | 'moderate' | 'high' | 'crisis' | 'unknown';

export interface RiskInputs {
  /** Markov-Switching: probability of each regime, ordered low -> high. */
  regimeProbabilities?: number[];
  /** Markov-Switching: current most likely regime index. */
  currentRegimeIndex?: number;
  /** Markov-Switching: transition matrix (row i, col j). */
  transitionMatrix?: number[][];
  /** NARDL: long-run exchange-rate pass-through (positive/negative). */
  passThroughPlus?: number | null;
  passThroughMinus?: number | null;
  /** TVP-VAR: latest inflation volatility (std dev). */
  inflationVolatility?: number | null;
  /** TVP-VAR: latest inflation persistence (AR coefficient). */
  inflationPersistence?: number | null;
  /** Forecast: median inflation forecast at each horizon. */
  forecastMedian?: number[];
  /** Forecast: 80% predictive interval [lower, upper] at each horizon. */
  forecastInterval?: number[][] | null;
  /** User-defined crisis threshold (monthly inflation, percent). */
  crisisThresholdMonthly?: number;
  /** Latest monthly inflation (percent). */
  latestMonthlyInflation?: number | null;
}

export interface RiskIndicators {
  regime: InflationRegime;
  regimeLabel: string;
  probabilityHighInflation: number | null;
  probabilityCrisis: number | null;
  crisisThresholdMonthly: number | null;
  latestMonthlyInflation: number | null;
  inflationVolatility: number | null;
  inflationPersistence: number | null;
  forecastMedian: number[];
  forecastInterval: number[][] | null;
  passThroughPlus: number | null;
  passThroughMinus: number | null;
  passThroughAsymmetric: boolean | null;
  /** Heuristic composite risk score (0-1), explicitly NOT a calibrated probability. */
  heuristicRiskScore: number | null;
  riskTrend: 'rising' | 'falling' | 'stable' | 'unknown';
  /** Human-readable summary. */
  summary: string;
  warnings: string[];
}

const CAGAN_MONTHLY_THRESHOLD = 50; // historical reference, percent

/**
 * Compound a constant monthly inflation rate into an annual rate.
 * pi_annual = 100 * ((1 + pi_monthly/100)^12 - 1).
 */
export function compoundMonthlyToAnnual(piMonthly: number): number {
  return 100 * (Math.pow(1 + piMonthly / 100, 12) - 1);
}

/** Crisis classification thresholds. */
export interface CrisisClassification {
  monthlyThreshold: number;
  annualEquivalent: number;
  basis: 'user' | 'caganReference';
  isHyperinflation: boolean;
  note: string;
}

export function classifyCrisis(
  monthlyInflation: number | null,
  userThreshold: number | null,
): CrisisClassification {
  const hasUserThreshold = userThreshold != null && Number.isFinite(userThreshold) && userThreshold > 0;
  const threshold = hasUserThreshold ? userThreshold! : CAGAN_MONTHLY_THRESHOLD;
  const annual = compoundMonthlyToAnnual(threshold);
  const basis = hasUserThreshold ? 'user' : 'caganReference';
  const isHi = monthlyInflation != null && monthlyInflation >= threshold;
  return {
    monthlyThreshold: threshold,
    annualEquivalent: annual,
    basis,
    isHyperinflation: isHi,
    note: isHi
      ? `Monthly inflation ${monthlyInflation!.toFixed(1)}% >= threshold ${threshold}% (annualized ~${annual.toFixed(0)}%).`
      : `Threshold: ${threshold}% monthly (~${annual.toFixed(0)}% annualized).`,
  };
}

function regimeLabelFromIndex(idx: number | null, n: number): InflationRegime {
  if (idx == null) return 'unknown';
  if (n === 2) return idx === 0 ? 'low' : 'high';
  if (n === 3) return (['low', 'moderate', 'high'][idx] ?? 'unknown') as InflationRegime;
  if (n === 4) return (['low', 'moderate', 'high', 'crisis'][idx] ?? 'unknown') as InflationRegime;
  return 'unknown';
}

export function computeRiskIndicators(inputs: RiskInputs): RiskIndicators {
  const warnings: string[] = [];
  const suppliedProbs = inputs.regimeProbabilities ?? [];
  const probSum = suppliedProbs.reduce((sum, p) => sum + p, 0);
  const validProbabilities = suppliedProbs.length >= 2 && suppliedProbs.length <= 4 &&
    suppliedProbs.every(p => Number.isFinite(p) && p >= 0 && p <= 1) &&
    Math.abs(probSum - 1) <= 0.02;
  const probs = validProbabilities ? suppliedProbs.map(p => p / probSum) : [];
  if (suppliedProbs.length > 0 && !validProbabilities) {
    warnings.push('Regime probabilities were ignored: provide 2–4 finite values within [0,1] that sum to 1 (±0.02).');
  }
  const nReg = probs.length;
  const current = inputs.currentRegimeIndex ?? null;
  const regime = current == null ? 'unknown' : regimeLabelFromIndex(current, nReg);
  const regimeLabel = regimeLabelFromIndex(current, nReg);

  // Probability of high-inflation regime: sum of regimes above 'low'.
  let probabilityHighInflation: number | null = null;
  if (nReg > 0) {
    const highStart = nReg === 2 ? 1 : nReg === 3 ? 1 : nReg === 4 ? 2 : 0;
    probabilityHighInflation = probs.slice(highStart).reduce((a, b) => a + b, 0);
  }

  // Probability of crisis: user threshold or regime labeled crisis.
  let probabilityCrisis: number | null = null;
  if (nReg === 4) probabilityCrisis = probs[3] ?? null;
  else if (inputs.latestMonthlyInflation != null && inputs.crisisThresholdMonthly != null) {
    warnings.push('Latest-month threshold crossing is a deterministic flag, not a crisis probability; no probability is reported without an estimated crisis regime.');
  }

  const classification = classifyCrisis(inputs.latestMonthlyInflation ?? null, inputs.crisisThresholdMonthly ?? null);
  if (classification.basis === 'caganReference')
    warnings.push('Crisis threshold uses the Cagan reference (50% monthly); this is a historical convention, not a statistical test.');

  const ptPlus = inputs.passThroughPlus ?? null;
  const ptMinus = inputs.passThroughMinus ?? null;
  const passThroughAsymmetric = ptPlus != null && ptMinus != null
    ? Math.abs(ptPlus - ptMinus) > 1e-8
    : null;

  // Inflation forecast median / interval.
  const forecastMedian = inputs.forecastMedian ?? [];
  const forecastInterval = inputs.forecastInterval ?? null;

  // Persistence and volatility.
  const persistence = inputs.inflationPersistence ?? null;
  const volatility = inputs.inflationVolatility ?? null;

  // Heuristic composite risk score (0-1), explicitly NOT calibrated.
  let heuristicRiskScore: number | null = null;
  const components: number[] = [];
  if (probabilityHighInflation != null) components.push(probabilityHighInflation);
  if (probabilityCrisis != null) components.push(probabilityCrisis);
  if (volatility != null && Number.isFinite(volatility)) components.push(Math.max(0, Math.min(volatility / 20, 1)));
  if (persistence != null && Number.isFinite(persistence)) components.push(Math.max(0, Math.min(persistence, 1)));
  if (ptPlus != null && Number.isFinite(ptPlus)) components.push(Math.min(Math.abs(ptPlus) / 5, 1));
  if (components.length > 0) {
    heuristicRiskScore = components.reduce((a, b) => a + b, 0) / components.length;
  }

  // Risk trend from forecast median (rising if forecast increases over horizon).
  let riskTrend: 'rising' | 'falling' | 'stable' | 'unknown' = 'unknown';
  if (forecastMedian.length >= 2) {
    const first = forecastMedian[0];
    const last = forecastMedian[forecastMedian.length - 1];
    if (Number.isFinite(first) && Number.isFinite(last)) {
      const change = last - first;
      const tolerance = 0.05 * Math.max(Math.abs(first), Math.abs(last), 1e-8);
      if (change > tolerance) riskTrend = 'rising';
      else if (change < -tolerance) riskTrend = 'falling';
      else riskTrend = 'stable';
    }
  }

  let summary = `Regime: ${regimeLabel}. `;
  if (probabilityHighInflation != null)
    summary += `Probability of high-inflation regime: ${(100 * probabilityHighInflation).toFixed(1)}%. `;
  if (probabilityCrisis != null)
    summary += `Crisis probability: ${(100 * probabilityCrisis).toFixed(1)}%. `;
  if (heuristicRiskScore != null)
    summary += `Heuristic risk score: ${(100 * heuristicRiskScore).toFixed(1)}% (not a calibrated probability). `;
  summary += classification.note;

  return {
    regime,
    regimeLabel,
    probabilityHighInflation,
    probabilityCrisis,
    crisisThresholdMonthly: classification.monthlyThreshold,
    latestMonthlyInflation: inputs.latestMonthlyInflation ?? null,
    inflationVolatility: volatility,
    inflationPersistence: persistence,
    forecastMedian,
    forecastInterval,
    passThroughPlus: ptPlus,
    passThroughMinus: ptMinus,
    passThroughAsymmetric,
    heuristicRiskScore,
    riskTrend,
    summary,
    warnings,
  };
}
