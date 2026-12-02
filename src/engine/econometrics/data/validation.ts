import type {
  AlignedSeries,
  Observation,
  SeriesMetadata,
  Frequency,
  DateKind,
} from '../../../types/econometrics/data';
import { detectFrequency, parseDate, toGregorianISO } from './calendar';

export interface ValidationProblem {
  field: string;
  message: string;
  row?: number;
  value?: string;
}

export interface ValidationResult {
  valid: boolean;
  problems: ValidationProblem[];
}

/** Validate a single numeric value (finite, not null). */
export function validateNumeric(value: unknown, field: string, row?: number): ValidationProblem | null {
  if (value === null || value === undefined || value === '') {
    return { field, message: 'Missing or empty value.', row, value: String(value) };
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return { field, message: 'Not a finite number.', row, value: String(value) };
  }
  return null;
}

/** Validate a list of observations: duplicates, missing periods, invalid values, ordering. */
export function validateObservations(
  obs: Observation[],
  frequency: Frequency,
  kind: DateKind,
): ValidationResult {
  const problems: ValidationProblem[] = [];

  // Parse and normalize every date to ISO.
  const validParsed: { index: number; iso: string }[] = [];
  for (const [i, o] of obs.entries()) {
    const p = parseDate(o.date);
    if (!p) {
      problems.push({ field: 'date', message: `Unparseable date: ${o.date}`, row: i + 1, value: o.date });
      continue;
    }
    validParsed.push({ index: i, iso: p.iso });
  }

  const isos = validParsed.map(p => p.iso);

  // Duplicate dates.
  const seen = new Set<string>();
  for (const p of validParsed) {
    if (seen.has(p.iso)) {
      problems.push({ field: 'date', message: `Duplicate observation date: ${p.iso}`, row: p.index + 1, value: p.iso });
    }
    seen.add(p.iso);
  }

  // Non-monotonic dates.
  for (let i = 1; i < validParsed.length; i++) {
    if (validParsed[i].iso < validParsed[i - 1].iso) {
      problems.push({
        field: 'date',
        message: 'Dates are not in chronological order.',
        row: validParsed[i].index + 1,
        value: validParsed[i].iso,
      });
      break;
    }
  }

  // Missing periods: detect gaps larger than one frequency step between consecutive observations.
  const gapProblems = detectMissingPeriods(validParsed.map(p => p.iso), frequency);
  for (const gp of gapProblems) problems.push(gp);

  // Null is an explicit missing observation, not an invalid number.
  for (const p of validParsed) {
    const o = obs[p.index];
    if (o.value === null) continue;
    const v = validateNumeric(o.value, 'value', p.index + 1);
    if (v) problems.push({ ...v, row: v.row ?? p.index + 1, value: v.value ?? String(o.value) });
  }

  return { valid: problems.length === 0, problems };
}

function detectMissingPeriods(isos: string[], frequency: Frequency): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (isos.length < 2) return problems;
  // Build Gregorian {y,m,d} for gap measurement.
  const parsed = isos.map(iso => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { year: parseInt(m[1], 10), month: parseInt(m[2], 10), day: parseInt(m[3], 10) };
  });
  const monthsBetween = (a: { year: number; month: number }, b: { year: number; month: number }) =>
    (b.year - a.year) * 12 + (b.month - a.month);

  let expectedStep: number;
  switch (frequency) {
    case 'monthly': expectedStep = 1; break;
    case 'quarterly': expectedStep = 3; break;
    case 'annual': expectedStep = 12; break;
    case 'daily': expectedStep = 0; break; // daily: no month-step expectation
    default: expectedStep = 1;
  }
  if (expectedStep === 0) return problems;

  for (let i = 1; i < parsed.length; i++) {
    const a = parsed[i - 1]!;
    const b = parsed[i]!;
    const gap = monthsBetween({ year: a.year, month: a.month }, { year: b.year, month: b.month });
    if (gap > expectedStep) {
      problems.push({
        field: 'date',
        message: `Missing period(s) between ${isos[i - 1]} and ${isos[i]} (gap of ${gap} months, expected ${expectedStep}).`,
        row: i + 1,
      });
    }
  }
  return problems;
}

/** Validate metadata completeness. */
export function validateMetadata(meta: Partial<SeriesMetadata>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!meta.id) problems.push({ field: 'id', message: 'Series id is required.' });
  if (!meta.name) problems.push({ field: 'name', message: 'Series name is required.' });
  if (!meta.frequency) problems.push({ field: 'frequency', message: 'Frequency is required.' });
  if (!meta.unit) problems.push({ field: 'unit', message: 'Unit is recommended.' });
  if (!meta.currency && (meta.unit ?? '').toLowerCase().includes('currency')) {
    problems.push({ field: 'currency', message: 'Currency is recommended for monetary series.' });
  }
  return problems;
}

const PERSIAN_DIGITS: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

function normalizePersianDigits(s: string): string {
  return s.replace(/[۰-۹]/g, ch => PERSIAN_DIGITS[ch] ?? ch);
}

/** Normalize raw observations into ISO-dated observations while preserving source row order for validation. */
export function normalizeObservations(
  raw: { date: string; value: number | null | string }[],
  kind: DateKind,
): Observation[] {
  return raw
    .map((r, i) => {
      const p = parseDate(String(r.date));
      const iso = p ? p.iso : String(r.date);
      let v: number | null = null;
      if (r.value === null || r.value === undefined || String(r.value).trim() === '') {
        v = null;
      } else {
        const numericText = normalizePersianDigits(String(r.value).trim());
        const validNumericSyntax = /^[+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?$/.test(numericText);
        const n = validNumericSyntax ? Number(numericText.replace(/,/g, '')) : NaN;
        if (!Number.isFinite(n)) {
          throw new Error(`Invalid numeric value at source row ${i + 1}: "${String(r.value)}".`);
        }
        v = n;
      }
      const sourceDate = String(r.date).trim();
      return { date: iso, kind: sourceDate.startsWith('j') ? 'jalali' : kind, value: v };
    });
}

export function buildMetadata(
  id: string,
  name: string,
  frequency: Frequency,
  kind: DateKind,
  observations: Observation[],
  source?: string,
  unit?: string,
  currency?: SeriesMetadata['currency'],
): SeriesMetadata {
  const sorted = [...observations].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const missing = sorted.filter(o => o.value === null).length;
  return {
    id,
    name,
    source,
    unit,
    currency,
    frequency,
    kind,
    startDate: sorted[0]?.date ?? '',
    endDate: sorted[sorted.length - 1]?.date ?? '',
    observationCount: sorted.length,
    missingCount: missing,
    lastUpdate: new Date().toISOString(),
    transformationHistory: ['raw import'],
  };
}
