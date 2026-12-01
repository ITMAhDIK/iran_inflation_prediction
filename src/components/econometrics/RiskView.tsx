import { useState } from 'react';
import { computeRiskIndicators, compoundMonthlyToAnnual, type RiskInputs } from '../../engine/econometrics/risk/index';

const fmt = (v: number | null): string => v == null || !Number.isFinite(v) ? '—' : v.toFixed(2);

interface Props {
  mode: 'absolute' | 'percentage';
}

export function RiskView({ mode }: Props) {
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

  const run = () => {
    const probs = regimeProbs.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n));
    const cur = currentRegime.trim() === '' ? null : Number(currentRegime);
    const inputs: RiskInputs = {
      regimeProbabilities: probs.length ? probs : undefined,
      currentRegimeIndex: cur ?? undefined,
      passThroughPlus: Number(ptPlus) || undefined,
      passThroughMinus: Number(ptMinus) || undefined,
      inflationVolatility: Number(vol) || undefined,
      inflationPersistence: Number(persistence) || undefined,
      latestMonthlyInflation: Number(latestInfl) || undefined,
      crisisThresholdMonthly: Number(crisisThresh) || undefined,
      forecastMedian: forecastMed.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n)),
    };
    const res = computeRiskIndicators(inputs);
    const lines = [
      'Hyperinflation Risk Indicators (heuristic — not a calibrated probability)',
      '',
      `Regime: ${res.regimeLabel} (${res.regime})`,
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
      ...res.warnings.map(w => `Warning: ${w}`),
    ];
    setResult(lines.join('\n'));
  };

  return (
    <section className="econ-card">
      <h2>Hyperinflation Risk Engine</h2>
      <p>Combines model outputs into risk indicators. Composite scores are heuristics, not calibrated probabilities. Provide estimated values from the model pages (or leave blank).</p>
      <div className="row">
        <label>Regime probabilities (comma-separated, low→high) <input value={regimeProbs} onChange={e => setRegimeProbs(e.target.value)} /></label>
        <label>Current regime index <input value={currentRegime} onChange={e => setCurrentRegime(e.target.value)} /></label>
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
      {result && <div className="result"><pre>{result}</pre></div>}
    </section>
  );
}
