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

const fmt = (v: number | null, _mode: 'absolute' | 'percentage'): string => {
  if (v == null || !Number.isFinite(v)) return '—';
  // Coefficients, standard deviations and test statistics are not percentages.
  return v.toLocaleString(undefined, { maximumFractionDigits: 4 });
};

function alignedCompleteRows(dataset: Dataset, ids: string[]): { dates: string[]; columns: number[][] } {
  const selected = ids.map(id => dataset.series.get(id)).filter((s): s is AlignedSeries => Boolean(s));
  if (selected.length !== ids.length) throw new Error('One or more selected series are unavailable.');
  if (selected.some(s => s.frequency !== selected[0].frequency)) {
    throw new Error('Selected series have different frequencies; resample them before estimation.');
  }
  const maps = selected.map(s => new Map(s.dates.map((date, i) => [date, s.values[i]])));
  const dates = selected[0].dates.filter(date => maps.every(m => m.has(date)));
  if (dates.length === 0) throw new Error('Selected series have no common observation dates.');
  const columns = maps.map(m => dates.map(date => m.get(date) ?? null));
  if (columns.some(col => col.some(v => v == null || !Number.isFinite(v)))) {
    throw new Error('Selected series contain missing or non-finite values on common dates. Resolve missing observations rather than compressing time.');
  }
  return { dates, columns: columns as number[][] };
}

export function ModelRunner({ dataset, mode }: Props) {
  const series = Array.from(dataset.series.entries());
  const [model, setModel] = useState<ModelId>('markov');
  const [depVar, setDepVar] = useState<string | null>(series.length ? series[0][0] : null);
  const [indVar, setIndVar] = useState<string | null>(series.length > 1 ? series[1][0] : null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setError(null); setResult(null);
    if (model === 'tvpvar') {
      setError('TVP-VAR-SV is not enabled for user-facing estimation yet: multi-chain convergence diagnostics and fully propagated predictive uncertainty are still missing.');
      return;
    }
    try {
      if (!depVar) throw new Error('Select a dependent variable.');
      const yRows = alignedCompleteRows(dataset, [depVar]);
      const y = yRows.columns[0];
      if (y.length < 20) throw new Error('Not enough aligned observations (need >= 20).');
      if (model === 'markov') {
        const res = msArxEstimate(y, [], { p: 1, nRegimes: 2 });
        if (!res.identified) { setError('Markov-Switching not identified: ' + res.warnings.join('; ')); return; }
        if (!res.optimization.converged) {
          setError('Markov-Switching optimizer did not converge; estimates are not reported as a successful fit. ' + res.optimization.message);
          return;
        }
        const lines = [
          'Markov-Switching AR(1) (2 regimes, ordered by estimated dependent-variable mean)',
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
        if (!indVar || indVar === depVar) throw new Error('Select a distinct independent variable.');
        const aligned = alignedCompleteRows(dataset, [depVar, indVar]);
        const [alignedY, x] = aligned.columns;
        if (alignedY.length < 20) throw new Error('Independent and dependent series need at least 20 common dated observations.');
        const res = nardlEstimate(alignedY, x, { p: 1, q: 1, intercept: false });
        if (!res.ols.identified) { setError('NARDL not identified: ' + res.ols.warnings.join('; ')); return; }
        const lines = [
          'NARDL Error Correction Model (asymmetric)',
          `Rho (error correction): ${fmt(res.rho, mode)}  Stable: ${res.stable}`,
          `Theta+: ${fmt(res.thetaPlus, mode)}  Theta-: ${fmt(res.thetaMinus, mode)}`,
          `Long-run multiplier +: ${fmt(res.longRunPlus, mode)}  -: ${fmt(res.longRunMinus, mode)}`,
          `Long-run asymmetry significant: ${res.longRunAsymmetry?.significantAt5 ?? false}`,
          `Short-run impact +: ${fmt(res.shortRunPlus, mode)}  -: ${fmt(res.shortRunMinus, mode)}`,
          `R^2: ${res.ols.rSquared.toFixed(3)}`,
        ];
        setResult(lines.join('\n'));
      } else {
        // TVP-VAR: multivariate, use all series as Y, X = [1, Y_{t-1}]
        const ids = series.map(([id]) => id);
        const aligned = alignedCompleteRows(dataset, ids);
        const mat = aligned.columns;
        const T = aligned.dates.length;
        if (T < 50) throw new Error('TVP-VAR needs >= 50 common dated observations per series.');
        const Y: number[][] = [];
        const X: number[][] = [];
        for (let t = 1; t < T; t++) {
          Y.push(ids.map(id => mat[ids.indexOf(id)][t]));
          X.push([1, ...ids.map(id => mat[ids.indexOf(id)][t - 1])]);
        }
        const res = tvpVarEstimate(Y, X, { nEq: ids.length, lags: 1, nBurn: 100, nKeep: 40, seed: 1 });
        if (!res.converged) {
          setError('TVP-VAR posterior draws are exploratory only: convergence diagnostics (multi-chain R-hat/ESS) are not implemented, so estimates are withheld. ' + res.warnings.join('; '));
          return;
        }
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
      <p>Estimation uses observations aligned by their actual dates. Missing values are not dropped because doing so would compress time. Coefficients and diagnostics retain their native units; the main calculator output mode does not turn them into percentages. TVP-VAR-SV remains disabled until its MCMC convergence and predictive-uncertainty diagnostics are complete.</p>
      <div className="row">
        <label>Model
          <select value={model} onChange={e => setModel(e.target.value as ModelId)}>
            <option value="markov">Markov-Switching (regimes)</option>
            <option value="nardl">NARDL (asymmetric pass-through)</option>
            <option value="tvpvar" disabled>TVP-VAR-SV (disabled pending convergence diagnostics)</option>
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
