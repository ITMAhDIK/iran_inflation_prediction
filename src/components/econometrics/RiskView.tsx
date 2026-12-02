import { useState } from 'react';
import { computeRiskIndicators, compoundMonthlyToAnnual, type RiskInputs } from '../../engine/econometrics/risk/index';
import { msArxEstimate } from '../../engine/econometrics/models/markovSwitching/msArx';
import { nardlEstimate } from '../../engine/econometrics/models/nardl/nardl';
import type { Dataset } from '../../types/econometrics/data';

const fmt = (v: number | null): string => v == null || !Number.isFinite(v) ? '—' : v.toFixed(2);

function optionalNumber(raw: string, label: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const value = Number(raw.trim());
  if (!Number.isFinite(value)) throw new Error(`${label} must be a finite number.`);
  return value;
}

function numberList(raw: string, label: string): number[] {
  if (raw.trim() === '') return [];
  const tokens = raw.split(',');
  const values = tokens.map(token => token.trim() === '' ? NaN : Number(token.trim()));
  if (values.some(value => !Number.isFinite(value))) {
    throw new Error(`${label} must be a comma-separated list of finite numbers.`);
  }
  return values;
}

interface Props {
  dataset: Dataset | null;
  mode: 'absolute' | 'percentage';
}

export function RiskView({ dataset, mode: _mode }: Props) {
  const availableSeries = Array.from(dataset?.series.entries() ?? []);
  const [regimeSeriesId, setRegimeSeriesId] = useState<string>(availableSeries[0]?.[0] ?? '');
  const [exchangeRateSeriesId, setExchangeRateSeriesId] = useState<string>('');
  const [regimeProbs, setRegimeProbs] = useState<string>('');
  const [currentRegime, setCurrentRegime] = useState<string>('');
  const [ptPlus, setPtPlus] = useState<string>('');
  const [ptMinus, setPtMinus] = useState<string>('');
  const [vol, setVol] = useState<string>('');
  const [persistence, setPersistence] = useState<string>('');
  const [latestInfl, setLatestInfl] = useState<string>('');
  const [crisisThresh, setCrisisThresh] = useState<string>('50');
  const [forecastMed, setForecastMed] = useState<string>('');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setError(null);
    setResult(null);
    try {
      let probabilities = numberList(regimeProbs, 'Regime probabilities');
      let regimeIndex = optionalNumber(currentRegime, 'Current regime index');
      const warnings: string[] = [];

      // Prefer actual filtered probabilities from the fitted MS-AR model.
      // The selected series must be a monthly inflation-rate series, not a CPI index.
      if (probabilities.length === 0 && regimeSeriesId) {
        const selected = dataset?.series.get(regimeSeriesId);
        if (!selected) throw new Error('Select an available series for Markov regime estimation.');
        if (selected.frequency !== 'monthly') {
          throw new Error('Automatic Markov risk estimation requires a monthly series.');
        }
        if (selected.values.length < 20 || selected.values.some(v => v == null || !Number.isFinite(v))) {
          throw new Error('The selected series needs at least 20 complete monthly observations.');
        }
        const fitted = msArxEstimate(selected.values as number[], [], { p: 1, nRegimes: 2 });
        if (!fitted.identified || !fitted.optimization.converged || fitted.filtered.length === 0) {
          warnings.push('Automatic Markov regime probabilities are unavailable because the model was not identified or its optimizer did not converge.');
        } else {
          probabilities = fitted.filtered[fitted.filtered.length - 1].slice();
          if (regimeIndex == null) regimeIndex = probabilities.indexOf(Math.max(...probabilities));
          warnings.push('Regime probabilities are filtered estimates from the selected monthly series. Confirm that this series represents an inflation rate, not a price index.');
        }
      }

      if (probabilities.length > 0) {
        const sum = probabilities.reduce((a, b) => a + b, 0);
        if (probabilities.length < 2 || probabilities.length > 4 ||
            probabilities.some(p => p < 0 || p > 1) || Math.abs(sum - 1) > 0.02) {
          throw new Error('Regime probabilities must contain 2–4 values in [0,1] summing to 1 (±0.02).');
        }
        if (regimeIndex == null) regimeIndex = probabilities.indexOf(Math.max(...probabilities));
        if (!Number.isInteger(regimeIndex) || regimeIndex < 0 || regimeIndex >= probabilities.length) {
          throw new Error('Current regime index must be a valid zero-based index for the supplied probabilities.');
        }
      }

      let plus = optionalNumber(ptPlus, 'Positive pass-through');
      let minus = optionalNumber(ptMinus, 'Negative pass-through');
      if ((plus == null || minus == null) && exchangeRateSeriesId) {
        const dependent = dataset?.series.get(regimeSeriesId);
        const exchange = dataset?.series.get(exchangeRateSeriesId);
        if (!dependent || !exchange) throw new Error('Select valid inflation and exchange-rate series for automatic NARDL estimation.');
        if (dependent.frequency !== 'monthly' || exchange.frequency !== 'monthly') {
          throw new Error('Automatic NARDL risk estimation requires monthly series.');
        }
        if (regimeSeriesId === exchangeRateSeriesId) {
          throw new Error('Inflation and exchange-rate series must be different.');
        }
        const dependentByDate = new Map(dependent.dates.map((date, index) => [date, dependent.values[index]]));
        const exchangeByDate = new Map(exchange.dates.map((date, index) => [date, exchange.values[index]]));
        const commonDates = dependent.dates.filter(date => exchangeByDate.has(date));
        const alignedY = commonDates.map(date => dependentByDate.get(date) ?? null);
        const alignedX = commonDates.map(date => exchangeByDate.get(date) ?? null);
        const monthNumber = (date: string) => {
          const parts = date.split('-').map(Number);
          return parts.length >= 2 && parts.every(Number.isFinite) ? parts[0] * 12 + parts[1] : NaN;
        };
        const hasMonthlyGaps = commonDates.some((date, index) =>
          index > 0 && monthNumber(date) - monthNumber(commonDates[index - 1]) !== 1);
        if (hasMonthlyGaps) {
          throw new Error('The common monthly sample contains calendar gaps. Resolve missing months rather than treating separated months as adjacent observations.');
        }
        if (commonDates.length < 30 || alignedY.some(v => v == null || !Number.isFinite(v)) ||
            alignedX.some(v => v == null || !Number.isFinite(v))) {
          throw new Error('The selected series need at least 30 common, complete monthly observations for NARDL.');
        }
        const fittedNardl = nardlEstimate(alignedY as number[], alignedX as number[], { p: 1, q: 1, intercept: true });
        if (!fittedNardl.ols.identified || !fittedNardl.stable) {
          warnings.push('Automatic NARDL pass-through is unavailable: the ECM was not identified or its error-correction coefficient is not stable.');
        } else {
          if (plus == null) plus = fittedNardl.longRunPlus ?? undefined;
          if (minus == null) minus = fittedNardl.longRunMinus ?? undefined;
          warnings.push('Pass-through values were estimated from the selected monthly inflation and exchange-rate series; verify their transformations and units.');
        }
      }
      const volatility = optionalNumber(vol, 'Inflation volatility');
      const persist = optionalNumber(persistence, 'Inflation persistence');
      const latest = optionalNumber(latestInfl, 'Latest monthly inflation');
      const threshold = optionalNumber(crisisThresh, 'Crisis threshold');
      const median = numberList(forecastMed, 'Forecast median');

      if (threshold != null && threshold <= 0) throw new Error('Crisis threshold must be greater than zero.');
      if (persist != null && (persist < -1 || persist > 1)) {
        throw new Error('Inflation persistence must be between -1 and 1.');
      }

      const inputs: RiskInputs = {
        regimeProbabilities: probabilities.length ? probabilities : undefined,
        currentRegimeIndex: regimeIndex,
        passThroughPlus: plus,
        passThroughMinus: minus,
        inflationVolatility: volatility,
        inflationPersistence: persist,
        latestMonthlyInflation: latest,
        crisisThresholdMonthly: threshold,
        forecastMedian: median,
      };
      const res = computeRiskIndicators(inputs);
      const lines = [
        'Inflation Risk Indicators (heuristic — not a calibrated probability)',
        '',
        `Regime: ${res.regimeLabel} (${res.regime})`,
        `Regime probabilities: ${probabilities.length ? probabilities.map(fmt).join(', ') : 'unavailable'}`,
        `Probability of high-inflation regime: ${fmt(res.probabilityHighInflation)}`,
        `Probability of crisis regime: ${fmt(res.probabilityCrisis)}`,
        `Latest monthly inflation: ${fmt(res.latestMonthlyInflation)}`,
        `Crisis threshold: ${fmt(res.crisisThresholdMonthly)}% monthly (~${compoundMonthlyToAnnual(res.crisisThresholdMonthly ?? 50).toFixed(0)}% annualized)`,
        `Inflation volatility: ${fmt(res.inflationVolatility)}`,
        `Inflation persistence: ${fmt(res.inflationPersistence)}`,
        `Exchange-rate pass-through +: ${fmt(res.passThroughPlus)}  -: ${fmt(res.passThroughMinus)}`,
        `Pass-through asymmetric: ${res.passThroughAsymmetric}`,
        `Heuristic risk score (0-1): ${fmt(res.heuristicRiskScore)}`,
        `Risk trend: ${res.riskTrend}`,
        '',
        res.summary,
        ...warnings.map(w => `Warning: ${w}`),
        ...res.warnings.map(w => `Warning: ${w}`),
      ];
      setResult(lines.join('\n'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className="econ-card">
      <h2>Hyperinflation Risk Engine</h2>
      <p>Risk indicators can estimate Markov regime probabilities and NARDL exchange-rate pass-through from selected monthly series. Composite scores are heuristics, not calibrated probabilities. Choose an inflation-rate series, not a CPI price index, and verify all variable transformations and units.</p>
      <div className="row">
        <label>Monthly inflation-rate series for automatic Markov estimation
          <select value={regimeSeriesId} onChange={e => setRegimeSeriesId(e.target.value)}>
            <option value="">Do not estimate automatically</option>
            {availableSeries.map(([id, series]) => <option key={id} value={id}>{series.metadata.name || id}</option>)}
          </select>
        </label>
        <label>Exchange-rate series for automatic NARDL pass-through
          <select value={exchangeRateSeriesId} onChange={e => setExchangeRateSeriesId(e.target.value)}>
            <option value="">Do not estimate pass-through automatically</option>
            {availableSeries.filter(([id]) => id !== regimeSeriesId).map(([id, series]) => <option key={id} value={id}>{series.metadata.name || id}</option>)}
          </select>
        </label>
        <label>Override regime probabilities (comma-separated, low→high)
          <input value={regimeProbs} onChange={e => setRegimeProbs(e.target.value)} placeholder="Leave blank to estimate from selected series" />
        </label>
        <label>Current regime index (optional, zero-based)
          <input value={currentRegime} onChange={e => setCurrentRegime(e.target.value)} />
        </label>
      </div>
      <div className="row">
        <label>Pass-through + <input value={ptPlus} onChange={e => setPtPlus(e.target.value)} /></label>
        <label>Pass-through - <input value={ptMinus} onChange={e => setPtMinus(e.target.value)} /></label>
        <label>Inflation volatility <input value={vol} onChange={e => setVol(e.target.value)} /></label>
        <label>Inflation persistence <input value={persistence} onChange={e => setPersistence(e.target.value)} /></label>
      </div>
      <div className="row">
        <label>Latest monthly inflation (%) <input value={latestInfl} onChange={e => setLatestInfl(e.target.value)} /></label>
        <label>Crisis threshold (%) <input value={crisisThresh} onChange={e => setCrisisThresh(e.target.value)} /></label>
        <label>Forecast median (comma-separated) <input value={forecastMed} onChange={e => setForecastMed(e.target.value)} /></label>
        <button className="btn btn-primary" onClick={run}>Compute risk indicators</button>
      </div>
      {error && <div className="errors"><div>• {error}</div></div>}
      {result && <div className="result"><pre>{result}</pre></div>}
    </section>
  );
}
