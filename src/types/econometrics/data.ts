export type Frequency = 'daily' | 'monthly' | 'quarterly' | 'annual';

export type DateKind = 'gregorian' | 'jalali';

export interface Observation {
  /** ISO-8601 date string (YYYY-MM-DD) in the series' native calendar. */
  date: string;
  /** Original calendar kind of the input. */
  kind: DateKind;
  value: number | null; // null = missing
}

export interface SeriesMetadata {
  id: string;
  name: string;
  source?: string;
  unit?: string;
  currency?: 'IRR' | 'IRT' | 'USD' | 'OTHER';
  frequency: Frequency;
  kind: DateKind;
  startDate: string;
  endDate: string;
  observationCount: number;
  missingCount: number;
  lastUpdate?: string;
  transformationHistory: string[];
}

export interface TimeSeries {
  id: string;
  observations: Observation[];
  metadata: SeriesMetadata;
}

/**
 * Canonical in-memory representation: a dense, chronologically sorted,
 * gap-free index of observations keyed by ISO date. Missing values are
 * explicit nulls rather than absent keys, so they are never mistaken for
 * real observations.
 */
export interface AlignedSeries {
  id: string;
  /** ISO dates, sorted ascending, gap-free for the series' frequency. */
  dates: string[];
  /** Parallel array of values; null marks a missing observation. */
  values: (number | null)[];
  frequency: Frequency;
  kind: DateKind;
  metadata: SeriesMetadata;
}

export interface Dataset {
  id: string;
  name: string;
  series: Map<string, AlignedSeries>;
  frequency: Frequency; // dominant/common frequency of the dataset
  createdAt: string;
  sourceInfo?: string;
}

export interface ColumnMapping {
  csvColumn: string;
  variableId: string;
  /** User-provided override for the detected economic variable role. */
  role?: 'cpi' | 'm2' | 'exchangeRate' | 'monetaryBase' | 'budgetDeficit' | 'inflation' | 'interestRate' | 'gdp' | 'oilRevenue' | 'other';
}

export interface ImportResult {
  dataset: Dataset | null;
  mappings: ColumnMapping[];
  warnings: string[];
  errors: string[];
}

/**
 * Result of a transformation. Original series is never mutated.
 */
export interface TransformedSeries extends AlignedSeries {
  transformation: string; // e.g. 'log', 'diff', 'pctChange', 'yoy'
  sourceSeriesId: string;
}

export interface CrisisThreshold {
  kind: 'monthlyInflation' | 'annualInflation' | 'custom';
  value: number; // percentage threshold
  description: string;
}
