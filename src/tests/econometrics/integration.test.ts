import { describe, expect, it } from 'vitest';
import { normalizeObservations, buildMetadata } from '../../engine/econometrics/data/validation';
import { buildAlignedSeries, buildDataset } from '../../engine/econometrics/data/schema';
import { msArxEstimate } from '../../engine/econometrics/models/markovSwitching/msArx';
import { nardlEstimate } from '../../engine/econometrics/models/nardl/nardl';

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randn(rng: () => number): number {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

describe('integration — import → model pipeline', () => {
  it('imports a CSV dataset and estimates Markov-Switching and NARDL', () => {
    const rng = mulberry32(5);
    const n = 300;
    const dates: string[] = [];
    const cpi: number[] = [];
    const xrate: number[] = [];
    let c = 100, x = 13000;
    for (let t = 0; t < n; t++) {
      const year = 2020 + Math.floor(t / 12);
      const month = 1 + (t % 12);
      dates.push(`${year}-${String(month).padStart(2, '0')}-01`);
      c += 0.5 + 0.3 * randn(rng);
      cpi.push(c);
      x += 20 + 100 * randn(rng);
      xrate.push(x);
    }
    const cpiObs = dates.map((d, i) => ({ date: d, value: cpi[i], kind: 'gregorian' as const }));
    const xrateObs = dates.map((d, i) => ({ date: d, value: xrate[i], kind: 'gregorian' as const }));

    const cpiMeta = buildMetadata('cpi', 'CPI', 'monthly', 'gregorian', cpiObs);
    const xrateMeta = buildMetadata('xrate', 'Exchange rate', 'monthly', 'gregorian', xrateObs);
    const series = new Map<string, ReturnType<typeof buildAlignedSeries>>();
    series.set('cpi', buildAlignedSeries('cpi', cpiObs, cpiMeta));
    series.set('xrate', buildAlignedSeries('xrate', xrateObs, xrateMeta));
    const dataset = buildDataset('ds-1', 'Test dataset', series);
    expect(dataset.series.size).toBe(2);

    const cpiValues = dataset.series.get('cpi')!.values.filter((v): v is number => v !== null);
    const xrateValues = dataset.series.get('xrate')!.values.filter((v): v is number => v !== null);

    // Markov-Switching on CPI: should be identified with 300 observations.
    const ms = msArxEstimate(cpiValues, [], { p: 1, nRegimes: 2 });
    expect(ms.identified).toBe(true);
    expect(ms.regimes.length).toBe(2);
    expect(Number.isFinite(ms.logLik)).toBe(true);
    expect(ms.transition.length).toBe(2);

    // NARDL: CPI vs exchange rate.
    const m = Math.min(cpiValues.length, xrateValues.length);
    const nardl = nardlEstimate(cpiValues.slice(0, m), xrateValues.slice(0, m), { p: 1, q: 1, intercept: false });
    expect(nardl.ols.identified).toBe(true);
    if (nardl.stable) {
      expect(Number.isFinite(nardl.longRunPlus ?? NaN)).toBe(true);
      expect(Number.isFinite(nardl.longRunMinus ?? NaN)).toBe(true);
    }
  });
});
