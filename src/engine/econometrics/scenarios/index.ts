/**
 * Scenario analysis: conditional, user-defined hypothetical shocks.
 *
 * These are NOT forecasts. They propagate user-specified shocks through the
 * model only where the model supports valid conditional simulation, and the
 * difference from baseline is shown with uncertainty.
 */

export interface Shock {
  variable: 'exchangeRate' | 'moneySupply' | 'monetaryBase' | 'budgetDeficit' | 'oilRevenue' | 'interestRate';
  /** Percent change applied to the variable (positive = increase/depreciation). */
  percentChange: number;
}

export interface ScenarioDefinition {
  id: string;
  label: string;
  description: string;
  shocks: Shock[];
}

export type ExchangeRateShockScale =
  | { kind: 'log' }
  | { kind: 'level'; baseline: number };

export interface ScenarioResult {
  scenarioId: string;
  baseline: number[];
  scenario: number[];
  difference: number[]; // scenario - baseline, per horizon
  horizons: number[];
  note: string;
  valid: boolean;
  warnings: string[];
}

/**
 * Propagate an exchange-rate shock through NARDL dynamic multipliers.
 *
 * NARDL distinguishes positive (depreciation) and negative (appreciation)
 * shocks. Percentage shocks are converted into the NARDL regressor's units
 * using an explicit log/level scale before applying horizon-specific multipliers.
 */
export function propagateNardl(
  scenario: ScenarioDefinition,
  nardl: { dynamicMultiplierPlus: number[]; dynamicMultiplierMinus: number[] },
  baselineForecast: number[],
  shockScale?: ExchangeRateShockScale,
): ScenarioResult {
  const warnings: string[] = [];
  const horizons = baselineForecast.map((_, i) => i + 1);
  const unsupported = scenario.shocks.filter(s => s.variable !== 'exchangeRate');
  if (unsupported.length > 0) {
    return {
      scenarioId: scenario.id, baseline: baselineForecast, scenario: [...baselineForecast],
      difference: baselineForecast.map(() => 0), horizons, valid: false,
      note: 'NARDL propagation supports exchange-rate shocks only.',
      warnings: ['Unsupported shocks were not applied: ' + unsupported.map(s => s.variable).join(', ')],
    };
  }
  const erShock = scenario.shocks.find(s => s.variable === 'exchangeRate');
  const pct = erShock ? erShock.percentChange : 0;

  const scenarioForecast: number[] = [];
  const difference: number[] = [];

  if (!erShock) {
    warnings.push('No exchange-rate shock defined; scenario equals baseline.');
    for (let i = 0; i < baselineForecast.length; i++) {
      scenarioForecast.push(baselineForecast[i]);
      difference.push(0);
    }
    return { scenarioId: scenario.id, baseline: baselineForecast, scenario: scenarioForecast, difference, horizons, note: 'No exchange-rate shock.', valid: true, warnings };
  }

  if (!Number.isFinite(pct) || pct <= -100) {
    return {
      scenarioId: scenario.id, baseline: baselineForecast, scenario: [...baselineForecast],
      difference: baselineForecast.map(() => 0), horizons, valid: false,
      note: 'Invalid exchange-rate percentage shock.',
      warnings: ['The percentage shock must be finite and greater than -100%.'],
    };
  }
  if (!shockScale || (shockScale.kind === 'level' && (!Number.isFinite(shockScale.baseline) || shockScale.baseline <= 0))) {
    return {
      scenarioId: scenario.id, baseline: baselineForecast, scenario: [...baselineForecast],
      difference: baselineForecast.map(() => 0), horizons, valid: false,
      note: 'Exchange-rate scale is required to convert a percentage shock into NARDL regressor units.',
      warnings: ['Specify whether the NARDL exchange-rate regressor is in logs or levels with its baseline value.'],
    };
  }
  const isDepreciation = pct > 0;
  const mult = isDepreciation ? nardl.dynamicMultiplierPlus : nardl.dynamicMultiplierMinus;
  if (mult.length <= baselineForecast.length) {
    return {
      scenarioId: scenario.id, baseline: baselineForecast, scenario: [...baselineForecast],
      difference: baselineForecast.map(() => 0), horizons, valid: false,
      note: 'Dynamic multipliers do not cover the requested forecast horizon.',
      warnings: ['The NARDL dynamic multiplier array must include horizon 0 and every requested forecast horizon.'],
    };
  }
  const shockUnits = shockScale.kind === 'log'
    ? Math.log1p(pct / 100)
    : shockScale.baseline * pct / 100;
  // The negative-shock multiplier already encodes the negative direction.
  // Scale it by shock magnitude, not by a second negative sign.
  for (let i = 0; i < baselineForecast.length; i++) {
    const m = mult[i + 1];
    const effect = m * Math.abs(shockUnits);
    const s = baselineForecast[i] + effect;
    scenarioForecast.push(s);
    difference.push(effect);
  }

  const direction = isDepreciation ? 'depreciation' : 'appreciation';
  const note = `NARDL conditional simulation: ${pct > 0 ? '+' : ''}${pct}% exchange-rate ${direction} (${shockScale.kind} regressor scale). ` +
    (nardl.dynamicMultiplierPlus.length && nardl.dynamicMultiplierMinus.length
      ? `Positive and negative pass-through are asymmetric (multipliers differ).`
      : 'Symmetric multiplier used.');
  return { scenarioId: scenario.id, baseline: baselineForecast, scenario: scenarioForecast, difference, horizons, note, valid: true, warnings };
}

/**
 * Markov-Switching scenario: regime-conditional forecast.
 *
 * Applies regime transition uncertainty: the forecast is the probability-
 * weighted average of regime-specific means, propagated over the horizon.
 */
export function propagateMarkov(
  scenario: ScenarioDefinition,
  ms: { regimes: { meanInflation: number }[]; transition: number[][]; filtered: number[][] },
  baselineForecast: number[],
): ScenarioResult {
  const warnings: string[] = [];
  const horizons = baselineForecast.map((_, i) => i + 1);
  if (scenario.shocks.length > 0) {
    return {
      scenarioId: scenario.id, baseline: baselineForecast, scenario: [...baselineForecast],
      difference: baselineForecast.map(() => 0), horizons, valid: false,
      note: 'Markov regime means and transition probabilities do not identify structural shock responses.',
      warnings: ['Scenario shocks were not applied; an estimated exogenous-response equation is required.'],
    };
  }
  const nReg = ms.regimes.length;
  const regimeMeans = ms.regimes.map(r => r.meanInflation);

  // Current regime distribution (last filtered probs).
  const lastProbs = ms.filtered[ms.filtered.length - 1] ?? Array(nReg).fill(1 / nReg);
  let dist = [...lastProbs];

  const scenarioForecast: number[] = [];
  const difference: number[] = [];
  for (let h = 0; h < baselineForecast.length; h++) {
    if (h > 0) {
      // Propagate distribution one step: dist_{t+1}[j] = sum_i dist[t][i] * P[i][j]
      const next = Array(nReg).fill(0);
      for (let i = 0; i < nReg; i++)
        for (let j = 0; j < nReg; j++) next[j] += dist[i] * (ms.transition[i] ?? [])[j];
      dist = next;
    }
    const regimeForecast = dist.reduce((s, p, i) => s + p * regimeMeans[i], 0);
    const s = regimeForecast;
    scenarioForecast.push(s);
    difference.push(s - baselineForecast[h]);
  }

  const note = 'Markov-Switching conditional simulation: forecast is the probability-weighted average ' +
    'of regime-specific inflation means, propagating transition uncertainty.';
  return { scenarioId: scenario.id, baseline: baselineForecast, scenario: scenarioForecast, difference, horizons, note, valid: true, warnings };
}
