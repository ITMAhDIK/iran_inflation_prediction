# Output modes (Absolute / Percentage)

The global output mode is the single source of truth for how numeric results are displayed throughout the application.

## State
`src/state/modelState.ts` — `ModelState.outputMode` is `'absolute' | 'percentage'`, default `'absolute'`. It is set via the `setOutputMode` reducer action and persists while navigating between application sections.

## Selector
`src/components/Header.tsx` — a single radiogroup "Output mode" with two buttons:
- Absolute Numbers
- Percentage Changes

There is exactly one selector; no per-component or per-chart mode selectors exist.

## Transformation
`src/engine/transform.ts` — `toOutput(value, id, mode, baseline)` returns the canonical level unchanged in absolute mode, or the percentage change from the reference baseline `((value / baseline[id]) - 1) * 100` in percentage mode. The canonical levels are never modified.

## Formatting
`src/engine/formatting.ts` — `formatValue(v, id, mode, baseline)` applies display-only rounding. Monetary variables (`M`) receive `$` with automatic K/M/B/T/Q scaling. Non-monetary indicators (`V`, `P`, `Y`) never receive monetary units. Percentage mode renders signed percentages (e.g. `+10.00%`, `−5.00%`).

## Time-series reference periods
For the new econometric (time-series) engine, percentage comparisons use an explicit basis (month-over-month, quarter-over-quarter, year-over-year, or user-selected base period), not the fixed calculator baseline. The same basis is used consistently within an analysis view.

## Estimation vs display
Switching display mode never retrains or alters a model. Models estimate on canonical (transformed) series; forecasts are derived from canonical levels and converted for display only.
