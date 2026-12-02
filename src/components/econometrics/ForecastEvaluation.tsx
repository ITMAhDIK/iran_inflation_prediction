import { useState } from 'react';
import type { AlignedSeries, Dataset, Frequency } from '../../types/econometrics/data';
import { forecastMarkov, forecastNardl, evaluateMarkovRolling, evaluateNardlRolling, evaluateBenchmarksRolling } from '../../engine/econometrics/forecasting/adapters';
import type { ForecastResult } from '../../engine/econometrics/forecasting/common';
import type { EvaluationResult } from '../../engine/econometrics/evaluation';

interface Props { dataset: Dataset; }

function align(dataset: Dataset, ids: string[]): { dates: string[]; columns: number[][]; frequency: Frequency } {
  const selected = ids.map(id => dataset.series.get(id)).filter((s): s is AlignedSeries => Boolean(s));
  if (selected.length !== ids.length) throw new Error('یک یا چند سری انتخاب‌شده در داده وجود ندارد.');
  if (selected.some(s => s.frequency !== selected[0].frequency)) {
    throw new Error('تناوب سری‌ها یکسان نیست؛ قبل از تخمین، آن‌ها را هم‌تناوب کنید.');
  }
  const maps = selected.map(s => new Map(s.dates.map((date, i) => [date, s.values[i]])));
  const dates = selected[0].dates.filter(date => maps.every(m => m.has(date)));
  if (dates.length < 30) throw new Error('حداقل ۳۰ مشاهده‌ی تاریخ‌دار مشترک لازم است.');
  const columns = maps.map(m => dates.map(date => m.get(date) ?? null));
  if (columns.some(col => col.some(v => v == null || !Number.isFinite(v)))) {
    throw new Error('در بازه‌ی مشترک داده‌ی گمشده یا نامتناهی وجود دارد؛ حذف ردیف‌ها باعث فشرده‌شدن محور زمان می‌شود.');
  }
  return { dates, columns: columns as number[][], frequency: selected[0].frequency };
}

function fmt(value: number | null | undefined, digits = 4): string {
  return value == null || !Number.isFinite(value) ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function forecastText(result: ForecastResult): string {
  const lines = [
    `مدل: ${result.metadata.modelName}`,
    `متغیر: ${result.variable} | مبدأ: ${result.originDate || 'آخرین مشاهده'} | تناوب: ${result.frequency}`,
    `مشاهدات: ${result.metadata.observations} | افق: ${result.horizon}`,
    '',
    'پیش‌بینی نقطه‌ای:',
    ...result.forecast.map((value, i) => `گام ${i + 1}: ${fmt(value)}`),
    '',
    'فرض‌ها و محدودیت‌ها:',
    ...result.diagnostics.warnings.map(w => '• ' + w),
  ];
  return lines.join('\n');
}

function evaluationText(result: EvaluationResult, modelLabel: string, benchmarks: ReturnType<typeof evaluateBenchmarksRolling>): string {
  const header = 'Model | Horizon | N | MAE | RMSE | MASE | sMAPE (%) | Direction';
  const rows: string[] = [];
  for (const h of result.horizons) {
    const item = result.byHorizon.get(h);
    const m = item?.metrics;
    rows.push(`${modelLabel} | H+${h} | ${item?.n ?? 0} | ${fmt(m?.mae)} | ${fmt(m?.rmse)} | ${fmt(m?.mase)} | ${fmt(m?.smape, 2)} | ${m?.directionalAccuracy == null ? '—' : fmt(m.directionalAccuracy * 100, 1) + '%'}`);
    for (const benchmark of benchmarks) {
      const b = benchmark.result.byHorizon.get(h);
      const bm = b?.metrics;
      rows.push(`${benchmark.label} | H+${h} | ${b?.n ?? 0} | ${fmt(bm?.mae)} | ${fmt(bm?.rmse)} | ${fmt(bm?.mase)} | ${fmt(bm?.smape, 2)} | ${bm?.directionalAccuracy == null ? '—' : fmt(bm.directionalAccuracy * 100, 1) + '%'}`);
    }
  }
  return [
    'ارزیابی Rolling-Origin؛ همه‌ی مدل‌ها در هر مبدأ فقط داده‌های گذشته را می‌بینند:',
    header,
    ...rows,
    '',
    `مدل ${modelLabel} — MAE کل: ${fmt(result.overall.mae)} | RMSE کل: ${fmt(result.overall.rmse)} | sMAPE کل: ${fmt(result.overall.smape, 2)}`,
    'Benchmarkها: Naive آخرین مقدار، Drift با میانگین تغییرات گذشته، Historical Mean و AR(1) با عرض از مبدأ. هر Benchmark در هر مبدأ فقط با داده‌های آموزشی همان مبدأ محاسبه می‌شود.',
    'MASE برای هر پیش‌بینی با مقیاس naive درون‌نمونه‌ای همان مبدأ محاسبه و سپس میانگین گرفته می‌شود. Direction نسبت به مقدار واقعی در مبدأ سنجیده می‌شود.',
    'بازه‌ی پیش‌بینی و CRPS گزارش نشده‌اند؛ عدم‌قطعیت پیش‌بینی هنوز به‌طور کامل مدل‌سازی نشده است.',
  ].join('\n');
}

export function ForecastEvaluation({ dataset }: Props) {
  const series = Array.from(dataset.series.entries());
  const [model, setModel] = useState<'markov' | 'nardl'>('markov');
  const [depVar, setDepVar] = useState<string>(series[0]?.[0] ?? '');
  const [indVar, setIndVar] = useState<string>(series[1]?.[0] ?? '');
  const [horizon, setHorizon] = useState(12);
  const [forecast, setForecast] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = () => {
    setBusy(true); setError(null); setForecast(null); setEvaluation(null);
    try {
      if (!depVar) throw new Error('یک متغیر وابسته انتخاب کنید.');
      const ids = model === 'nardl' ? [depVar, indVar] : [depVar];
      if (model === 'nardl' && (!indVar || indVar === depVar)) throw new Error('برای NARDL یک متغیر مستقل متفاوت انتخاب کنید.');
      const aligned = align(dataset, ids);
      const y = aligned.columns[0];
      const originDate = aligned.dates[aligned.dates.length - 1];
      const result = model === 'markov'
        ? forecastMarkov(y, { horizon, variable: depVar, frequency: aligned.frequency, originDate, maxIter: 1000 })
        : forecastNardl(y, aligned.columns[1], { horizon, variable: depVar, frequency: aligned.frequency, originDate, p: 1, q: 1, intercept: true });
      if (!result.diagnostics.converged || result.diagnostics.estimationStatus !== 'estimated') {
        throw new Error(result.diagnostics.warnings.join(' '));
      }
      setForecast(forecastText(result));

      if (y.length < 50) {
        setEvaluation('برای ارزیابی چندافقی با حداقل ۵ مبدأ قابل‌استفاده، حداقل ۵۰ مشاهده‌ی مشترک لازم است. پیش‌بینی نقطه‌ای بالا محاسبه شد.');
      } else {
        const horizons = [1, 3, 6, 12];
        const originStart = Math.max(30, y.length - 48);
        const originEnd = y.length - 13;
        const evaluated = model === 'markov'
          ? evaluateMarkovRolling(y, horizons, originStart, originEnd, 500)
          : evaluateNardlRolling(y, aligned.columns[1], horizons, originStart, originEnd);
        const benchmarks = evaluateBenchmarksRolling(y, horizons, originStart, originEnd);
        setEvaluation(evaluationText(evaluated, model === 'markov' ? 'Markov-Switching AR(1)' : 'NARDL(1,1)', benchmarks));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="econ-card">
      <h2>Forecasting &amp; Out-of-Sample Evaluation</h2>
      <p>این بخش پیش‌بینی مدل را به ارزیابی Rolling-Origin متصل می‌کند. در هر مبدأ، مدل از نو و فقط با داده‌های در دسترس همان زمان تخمین زده می‌شود؛ پیش‌بینی هر افق با مقدار واقعی همان افق مقایسه می‌شود.</p>
      <div className="row">
        <label>مدل
          <select value={model} onChange={e => setModel(e.target.value as 'markov' | 'nardl')}>
            <option value="markov">Markov-Switching AR(1)</option>
            <option value="nardl">NARDL asymmetric ECM</option>
          </select>
        </label>
        <label>متغیر وابسته
          <select value={depVar} onChange={e => setDepVar(e.target.value)}>
            {series.map(([id]) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        {model === 'nardl' && <label>متغیر مستقل
          <select value={indVar} onChange={e => setIndVar(e.target.value)}>
            {series.map(([id]) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>}
        <label>افق پیش‌بینی
          <select value={horizon} onChange={e => setHorizon(Number(e.target.value))}>
            {[1, 3, 6, 12, 24].map(h => <option key={h} value={h}>{h} گام</option>)}
          </select>
        </label>
        <button className="btn btn-primary" type="button" disabled={busy} onClick={run}>{busy ? 'در حال محاسبه…' : 'پیش‌بینی و ارزیابی'}</button>
      </div>
      {error && <div className="errors"><div>• {error}</div></div>}
      {forecast && <div className="result"><pre>{forecast}</pre></div>}
      {evaluation && <div className="result"><pre>{evaluation}</pre></div>}
      <p className="muted">نکته: پیش‌بینی NARDL در حالت فعلی، مسیر متغیر مستقل را ثابت و برابر آخرین مقدار مشاهده‌شده فرض می‌کند. نتایج، عدم‌قطعیت پارامترها و شوک‌ها را به بازه‌ی پیش‌بینی منتقل نمی‌کنند. این ابزار جایگزین اعتبارسنجی با داده‌ی واقعی و انتخاب مشخصات اقتصادی مناسب نیست.</p>
    </section>
  );
}
