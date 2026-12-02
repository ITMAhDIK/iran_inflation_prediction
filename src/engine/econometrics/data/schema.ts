import type { AlignedSeries, Dataset, Frequency, Observation, SeriesMetadata } from '../../../types/econometrics/data';
import { toGregorianISO } from './calendar';

/**
 * Build a gap-free AlignedSeries from sorted observations.
 *
 * Missing periods (gaps between consecutive observations) are filled with
 * explicit null values so that missingness is never mistaken for a real
 * zero observation. The original observations are preserved; the aligned
 * series is a derived, presentation/estimation-ready structure.
 */
export function buildAlignedSeries(
  id: string,
  observations: Observation[],
  metadata: SeriesMetadata,
): AlignedSeries {
  const sorted = [...observations].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const dates: string[] = [];
  const values: (number | null)[] = [];

  let cursor = isoToGregorian(sorted[0]?.date ?? '');
  let i = 0;
  const stepMonths = stepForFrequency(metadata.frequency);
  const toIso = (g: { year: number; month: number; day: number } | null) =>
    g ? toGregorianISO(g) : '';

  while (i < sorted.length) {
    const o = sorted[i];
    const oG = isoToGregorian(o.date);
    // Advance the cursor, inserting nulls, until we reach o.date.
    while (cursor !== null && toIso(cursor) < o.date) {
      dates.push(toIso(cursor)!);
      values.push(null);
      cursor = advancePeriod(cursor, metadata.frequency);
    }
    if (cursor === null) cursor = oG;
    dates.push(o.date);
    values.push(o.value);
    cursor = advancePeriod(cursor, metadata.frequency);
    i++;
  }

  return {
    id,
    dates,
    values,
    frequency: metadata.frequency,
    kind: metadata.kind,
    metadata,
  };
}

function stepForFrequency(frequency: Frequency): number {
  switch (frequency) {
    case 'monthly': return 1;
    case 'quarterly': return 3;
    case 'annual': return 12;
    case 'daily': return 0;
    default: return 1;
  }
}

function advancePeriod(
  g: { year: number; month: number; day: number } | null,
  frequency: Frequency,
): { year: number; month: number; day: number } | null {
  if (!g) return null;
  if (frequency !== 'daily') return addMonth(g, stepForFrequency(frequency));
  const date = new Date(Date.UTC(g.year, g.month - 1, g.day + 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function isoToGregorian(iso: string): { year: number; month: number; day: number } | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { year: parseInt(m[1], 10), month: parseInt(m[2], 10), day: parseInt(m[3], 10) };
}

function addMonth(g: { year: number; month: number; day: number } | null, n: number): { year: number; month: number; day: number } | null {
  if (!g || n <= 0) return g;
  let year = g.year;
  let month = g.month + n;
  while (month > 12) { month -= 12; year++; }
  const daysInMonth = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const day = Math.min(g.day, daysInMonth[month - 1]);
  return { year, month, day };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Build a Dataset from a map of aligned series. */
export function buildDataset(
  id: string,
  name: string,
  series: Map<string, AlignedSeries>,
): Dataset {
  const frequencies = new FrequencySet();
  for (const s of series.values()) frequencies.add(s.frequency);
  return {
    id,
    name,
    series,
    frequency: frequencies.dominant() ?? 'monthly',
    createdAt: new Date().toISOString(),
  };
}

class FrequencySet {
  private counts = new Map<Frequency, number>();
  add(f: Frequency) { this.counts.set(f, (this.counts.get(f) ?? 0) + 1); }
  dominant(): Frequency | undefined {
    let best: Frequency | undefined;
    let bestN = 0;
    for (const [f, n] of this.counts) {
      if (n > bestN) { bestN = n; best = f; }
    }
    return best;
  }
}
