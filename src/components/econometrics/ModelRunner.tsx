import { useState } from 'react';
import type { AlignedSeries, Dataset } from '../../types/econometrics/data';
import { msArxEstimate } from '../../engine/econometrics/models/markovSwitching/msArx';
import { nardlEstimate } from '../../engine/econometrics/models/nardl/nardl';
import { tvpVarEstimate } from '../../engine/econometrics/models/tvpVar/tvpVar';

type ModelId = 'markov' | 'nardl' | 'tvpvar';

interface Props {
  dataset: Dataset;
  mode: 'absolute' | 'percentage';
}

const fmt = (v: number | null, mode: 'absolute' | 'percentage'): string => {
  if (v == null || !Number.isFinite(v)) return '—';
  return mode === 'percentage' ? `${(v >= 0 ? '+' : '−')}${Math.abs(v).toFixed(2)}%` : v.toLocaleString();
};

export function ModelRunner({ dataset, mode }: Props) {
  const series = Array.from(dataset.series.entries());
  const [model, setModel] = useState<ModelId>('markov');
  const [depVar, setDepVar] = useState<string | null>(series.length ? series[0][0] : null);
  const [indVar, setIndVar] = useState<string | null>(series.length > 1 ? series[1][0] : null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const valuesFor = (id: string | null): number[] => {
    if (!id) return [];
    const s = dataset.series.get(id);
    if (!s) return [];
    return s.values.filter((v): v is number => v !== null);
  };

  const run = () => {
    setError(null); setResult(null);
    const y = valuesFor(depVar);
    if (y.length < 20) { setError('Not enough non-missing observations (need >= 20).'); return; }
    try {
      if (model === 'markov') {
        const res = msArxEstimate(y, [], { p: 1, nRegimes: 2 });
        if (!res.identified) { setError('Markov-Switching not identified: ' + res.warnings.join('; ')); return; }
        const lines = [
          'Markov-Switching AR(1) (2 regimes, ordered low→high inflation)',
          `Log-likelihood: ${res.logLik.toFixed(3)}  AIC: ${res.aic.toFixed(3)}  BIC: ${res.bic.toFixed(3)}`,
          '',
          'Regime   Intercept   AR(1)     Sigma     Mean infl.  Duration',
          ...res.regimes.map((r, i) =>
            `${i}        ${fmt(r.c, mode).padStart(9)} ${fmt(r.phi[0], mode).padStart(7)} ${fmt(r.sigma, mode).padStart(7)} ${fmt(r.meanInflation, mode).padStart(10)} ${(res.expectedDuration?.[i] ?? 0).toFixed(1)}`,
          ),
          '',
          'Transition matrix P[s_t=j | s_{t-1}=i] (row i, col j):',
          ...res.transition.map(row => row.map(v => fmt(v, mode).padStart(9)).join('')),
          '',
          'Expected duration: ' + res.expectedDuration.map(d => fmt(d, mode)).join(', '),
        ];
        setResult(lines.join('\n'));
      } else if (model === 'nardl') {
        const x = valuesFor(indVar);
        if (x.length < 20) { setError('Independent series needs >= 20 observations.'); return; }
        const n = Math.min(y.length, x.length);
        const res = nardlEstimate(y.slice(0, n), x.slice(0, n), { p: 1, q: 1, intercept: false });
        if (!res.ols.identified) { setError('NARDL not identified: ' + res.ols.warnings.join('; ')); return; }
        const lines = [
          'NARDL Error Correction Model (asymmetric)',
          `Rho (error correction): ${fmt(res.rho, mode)}  Stable: ${res.stable}`,
          `Theta+: ${fmt(res.ols.coefficients[2] ?? 0, mode)}  Theta-: ${fmt(res.ols.coefficients[3] ?? 0, mode)}`,
          `Long-run multiplier +: ${fmt(res.longRunPlus, mode)}  -: ${fmt(res.longRunMinus, mode)}`,
          `Long-run asymmetry significant: ${res.longRunAsymmetry?.significantAt5 ?? false}`,
          `Short-run impact +: ${fmt(res.shortRunPlus, mode)}  -: ${fmt(res.shortRunMinus, mode)}`,
          `R^2: ${res.ols.rSquared.toFixed(3)}`,
        ];
        setResult(lines.join('\n'));
      } else {
        // TVP-VAR: multivariate, use all series as Y, X = [1, Y_{t-1}]
        const ids = series.map(([id]) => id);
        const mat: number[][] = ids.map(id => valuesFor(id));
        const T = Math.min(...mat.map(m => m.length));
        if (T < 50) { setError('TVP-VAR needs >= 50 observations per series.'); return; }
        const Y: number[][] = [];
        const X: number[][] = [];
        for (let t = 1; t < T; t++) {
          Y.push(ids.map(id => mat[ids.indexOf(id)][t]));
          X.push([1, ...ids.map(id => mat[ids.indexOf(id)][t - 1])]);
        }
        const res = tvpVarEstimate(Y, X, { nEq: ids.length, lags: 1, nBurn: 100, nKeep: 40, seed: 1 });
        if (!res.converged) { setError('TVP-VAR did not converge.'); return; }
        const lines = [
          `TVP-VAR-SV (${ids.length} equations, 1 lag, Gibbs sampler)`,
          `Posterior draws: ${res.nDraws}`,
          '',
          'Latest (most recent) posterior-mean coefficients (intercept + lags):',
          ...ids.map((id, i) => `  ${id}: ${res.coefficients.latest[i].map(v => fmt(v, mode)).join('  ')}`),
          '',
          'Latest volatility (std dev) per equation:',
          ...ids.map((id, i) => `  ${id}: ${fmt(res.volatility.posteriorMeanStd[T - 1][i], mode)}`),
        ];
        setResult(lines.join('\n'));
      }
    } catch (e) {
      setError(`Estimation error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <section className="econ-card">
      <h2>Econometric Models</h2>
      <p>Estimate on the imported dataset. All series shown use the selected output mode for display only; estimation is on canonical levels.</p>
      <div className="row">
        <label>Model
          <select value={model} onChange={e => setModel(e.target.value as ModelId)}>
            <option value="markov">Markov-Switching (regimes)</option>
            <option value="nardl">NARDL (asymmetric pass-through)</option>
            <option value="tvpvar">TVP-VAR-SV (time-varying)</option>
          </select>
        </label>
        <label>Dependent variable
          <select value={depVar ?? ''} onChange={e => setDepVar(e.target.value || null)}>
            {series.map(([id]) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        {model === 'nardl' && (
          <label>Independent variable
            <select value={indVar ?? ''} onChange={e => setIndVar(e.target.value || null)}>
              {series.map(([id]) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
        )}
        <button className="btn btn-primary" onClick={run}>Estimate</button>
      </div>
      {error && <div className="errors"><div>• {error}</div></div>}
      {result && <div className="result"><pre>{result}</pre></div>}
    </section>
  );
}
