import type { AlignedSeries, TransformedSeries } from '../../../types/econometrics/data';

/**
 * All transformations are display/estimation-ready derivations. They never
 * mutate the source AlignedSeries; they return a new TransformedSeries
 * whose `values` array is aligned to the same `dates` as the source.
 */

export type TransformationKind =
  | 'none'
  | 'log'
  | 'diff'
  | 'logDiff'
  | 'pctChange'
  | 'yoy'
  | 'annualizedMonthly'
  | 'positivePartialSum'
  | 'negativePartialSum'
  | 'standardize';

export interface TransformationSpec {
  kind: TransformationKind;
  /** For yoy: number of periods back (12 for monthly, 4 for quarterly). Default 12. */
  periods?: number;
}

export interface TransformResult {
  series: TransformedSeries;
  droppedLeadingObs: number; // leading nulls introduced by the transformation
}

/** Natural logarithm. Undefined (null) for non-positive values. */
function logTransform(values: (number | null)[]): (number | null)[] {
  return values.map(v => (v === null || v <= 0 ? null : Math.log(v)));
}

/** First difference: v[t] - v[t-1]. Leading value becomes null. */
function diffTransform(values: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i === 0 || values[i] === null || values[i - 1] === null) out.push(null);
    else out.push(values[i]! - values[i - 1]!);
  }
  return out;
}

/** Log difference: log(v[t]) - log(v[t-1]). Approximates pct change. */
function logDiffTransform(values: (number | null)[]): (number | null)[] {
  const logged = logTransform(values);
  return diffTransform(logged);
}

/** Percentage change: (v[t]/v[t-1] - 1) * 100. Null for zero/negative base. */
function pctChangeTransform(values: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    const cur = values[i];
    const prev = values[i - 1];
    if (i === 0 || cur === null || prev === null || prev === 0) out.push(null);
    else out.push(((cur / prev) - 1) * 100);
  }
  return out;
}

/** Year-over-year change: (v[t]/v[t-k] - 1) * 100. */
function yoyTransform(values: (number | null)[], periods: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    const cur = values[i];
    const prev = values[i - periods];
    if (i < periods || cur === null || prev === null || prev === 0) out.push(null);
    else out.push(((cur / prev) - 1) * 100);
  }
  return out;
}

/** Annualized monthly change: 100 * ((v[t]/v[t-1])^12 - 1). */
function annualizedMonthlyTransform(values: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    const cur = values[i];
    const prev = values[i - 1];
    if (i === 0 || cur === null || prev === null || prev <= 0) out.push(null);
    else out.push(100 * (Math.pow(cur / prev, 12) - 1));
  }
  return out;
}

/** Cumulative positive partial sums of the change series. Negative changes contribute 0. */
function positivePartialSumTransform(values: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  let started = false;
  for (let i = 0; i < values.length; i++) {
    if (i === 0 || values[i] === null || values[i - 1] === null) {
      out.push(null);
      continue;
    }
    const change = values[i]! - values[i - 1]!;
    if (change > 0) sum += change;
    started = true;
    out.push(started ? sum : null);
  }
  return out;
}

/** Cumulative negative partial sums of the change series. Preserves negative sign. */
function negativePartialSumTransform(values: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  let started = false;
  for (let i = 0; i < values.length; i++) {
    if (i === 0 || values[i] === null || values[i - 1] === null) {
      out.push(null);
      continue;
    }
    const change = values[i]! - values[i - 1]!;
    if (change < 0) sum += change; // preserves negative sign
    started = true;
    out.push(started ? sum : null);
  }
  return out;
}

/** Standardize: (v - mean) / sd, computed over non-null values. */
function standardizeTransform(values: (number | null)[]): (number | null)[] {
  const finite = values.filter((v): v is number => v !== null);
  if (finite.length === 0) return values.map(() => null);
  const mean = finite.reduce((a, b) => a + b, 0) / finite.length;
  const sd = Math.sqrt(finite.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / finite.length);
  if (sd === 0) return values.map(() => 0);
  return values.map(v => (v === null ? null : (v - mean) / sd));
}

/**
 * Apply a transformation spec to a series. Returns a new aligned series
 * sharing the source dates, plus the count of leading nulls introduced.
 */
export function applyTransformation(
  source: AlignedSeries,
  spec: TransformationSpec,
): TransformResult {
  const values = source.values;
  let transformed: (number | null)[];
  let droppedLeadingObs = 0;

  switch (spec.kind) {
    case 'none':
      transformed = [...values];
      droppedLeadingObs = 0;
      break;
    case 'log':
      transformed = logTransform(values);
      droppedLeadingObs = 0;
      break;
    case 'diff':
      transformed = diffTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'logDiff':
      transformed = logDiffTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'pctChange':
      transformed = pctChangeTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'yoy':
      transformed = yoyTransform(values, spec.periods ?? 12);
      droppedLeadingObs = spec.periods ?? 12;
      break;
    case 'annualizedMonthly':
      transformed = annualizedMonthlyTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'positivePartialSum':
      transformed = positivePartialSumTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'negativePartialSum':
      transformed = negativePartialSumTransform(values);
      droppedLeadingObs = 1;
      break;
    case 'standardize':
      transformed = standardizeTransform(values);
      droppedLeadingObs = 0;
      break;
    default:
      transformed = [...values];
      droppedLeadingObs = 0;
  }

  const series: TransformedSeries = {
    id: `${source.id}__${spec.kind}`,
    dates: [...source.dates],
    values: transformed,
    frequency: source.frequency,
    kind: source.kind,
    metadata: { ...source.metadata, id: `${source.id}__${spec.kind}`, transformationHistory: [
      ...source.metadata.transformationHistory,
      `${spec.kind}${spec.periods ? `(${spec.periods})` : ''}`,
    ] },
    transformation: spec.kind,
    sourceSeriesId: source.id,
  };

  return { series, droppedLeadingObs };
}
