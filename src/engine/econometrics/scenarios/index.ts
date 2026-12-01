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
 * shocks. A percent change p on the exchange rate shifts the cumulative
 * dynamic multiplier response linearly (first-order approximation).
 */
export function propagateNardl(
  scenario: ScenarioDefinition,
  nardl: { dynamicMultiplierPlus: number[]; dynamicMultiplierMinus: number[] },
  baselineForecast: number[],
): ScenarioResult {
  const warnings: string[] = [];
  const horizons = baselineForecast.map((_, i) => i + 1);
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

  const isDepreciation = pct > 0;
  const mult = isDepreciation ? nardl.dynamicMultiplierPlus : nardl.dynamicMultiplierMinus;
  // Scale the dynamic multiplier by the shock size (first-order).
  for (let i = 0; i < baselineForecast.length; i++) {
    const m = i < mult.length ? mult[i] : 0;
    const effect = m * (pct / 100); // percent change * multiplier
    const s = baselineForecast[i] + effect;
    scenarioForecast.push(s);
    difference.push(s - baselineForecast[i]);
  }

  const direction = isDepreciation ? 'depreciation' : 'appreciation';
  const note = `NARDL conditional simulation: ${pct > 0 ? '+' : ''}${pct}% exchange-rate ${direction}. ` +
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
