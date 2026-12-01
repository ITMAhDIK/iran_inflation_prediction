# Data schema

## Core types (`src/types/econometrics/data.ts`)
- `Frequency`: 'daily' | 'monthly' | 'quarterly' | 'annual'
- `DateKind`: 'gregorian' | 'jalali'
- `Observation`: { date (ISO), kind, value (number|null) }
- `SeriesMetadata`: id, name, source, unit, currency ('IRR'|'IRT'|'USD'|'OTHER'), frequency, kind, startDate, endDate, observationCount, missingCount, lastUpdate, transformationHistory
- `TimeSeries`: id + observations + metadata
- `AlignedSeries`: gap-free dates/values (missing = explicit null), frequency, kind, metadata
- `Dataset`: id, name, series (Map), frequency, createdAt, sourceInfo

## Calendar (`src/engine/econometrics/data/calendar.ts`)
- Gregorian <-> Jalali (33-year arithmetic approximation, anchored at Gregorian 2020-03-20 = Jalali 1399-01-01). Documented approximation; not used for estimation.
- `parseDate`: ISO gregorian or `jYYYY/MM/DD` jalali; Persian digits supported in numeric values.
- `detectFrequency`: infers monthly/quarterly/annual from median month gap.

## Validation (`src/engine/econometrics/data/validation.ts`)
- Duplicate dates, missing periods, invalid/non-finite values, non-monotonic ordering are reported as validation problems, never silently dropped.
- Raw imported observations are preserved separately from transformed series.
- `normalizeObservations` converts Persian digits and comma thousands separators.

## Transformations (`src/engine/econometrics/data/transformations.ts`)
- log, diff, logDiff, pctChange, yoy, annualizedMonthly, positivePartialSum, negativePartialSum, standardize.
- All return new series; source series never mutated. Nulls propagated; zero/negative base guarded.
