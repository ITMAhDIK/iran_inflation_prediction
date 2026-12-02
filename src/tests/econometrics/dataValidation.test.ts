import { describe, expect, it } from 'vitest';
import { normalizeObservations, validateObservations } from '../../engine/econometrics/data/validation';
import { buildAlignedSeries } from '../../engine/econometrics/data/schema';
import type { Observation, SeriesMetadata } from '../../types/econometrics/data';

describe('econometric data validation and alignment', () => {
  it('preserves and reports non-chronological source rows', () => {
    const observations: Observation[] = [
      { date: '2020-02-01', kind: 'gregorian', value: 2 },
      { date: '2020-01-01', kind: 'gregorian', value: 1 },
    ];
    const result = validateObservations(observations, 'monthly', 'gregorian');
    expect(result.valid).toBe(false);
    expect(result.problems.some(p => p.message.includes('not in chronological order'))).toBe(true);
  });

  it('parses valid grouped numbers and rejects malformed numeric cells', () => {
    expect(normalizeObservations([
      { date: '2020-01-01', value: '1,234.5' },
    ], 'gregorian')[0].value).toBe(1234.5);
    expect(() => normalizeObservations([
      { date: '2020-01-01', value: '12x' },
    ], 'gregorian')).toThrow('Invalid numeric value at source row 1');
    expect(() => normalizeObservations([
      { date: '2020-01-01', value: '1,23' },
    ], 'gregorian')).toThrow('Invalid numeric value at source row 1');
  });

  it('accepts explicit nulls as missing observations', () => {
    const observations: Observation[] = [
      { date: '2020-01-01', kind: 'gregorian', value: 1 },
      { date: '2020-02-01', kind: 'gregorian', value: null },
      { date: '2020-03-01', kind: 'gregorian', value: 3 },
    ];
    expect(validateObservations(observations, 'monthly', 'gregorian').valid).toBe(true);
  });

  it('fills daily calendar gaps and always advances the date cursor', () => {
    const metadata: SeriesMetadata = {
      id: 'daily-series',
      name: 'Daily series',
      frequency: 'daily',
      kind: 'gregorian',
      startDate: '2020-01-01',
      endDate: '2020-01-03',
      observationCount: 2,
      missingCount: 0,
      transformationHistory: [],
    };
    const aligned = buildAlignedSeries('daily-series', [
      { date: '2020-01-01', kind: 'gregorian', value: 1 },
      { date: '2020-01-03', kind: 'gregorian', value: 3 },
    ], metadata);
    expect(aligned.dates).toEqual(['2020-01-01', '2020-01-02', '2020-01-03']);
    expect(aligned.values).toEqual([1, null, 3]);
  });
});
