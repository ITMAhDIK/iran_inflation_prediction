import { VAR_IDS, type VarId, type Values } from '../types/economicVariables';

/**
 * Global output mode. A single source of truth consumed by the presentation
 * layer. The canonical economic data layer (levels) is never altered by this;
 * percentage representations are derived from the canonical levels at render time.
 */
export type OutputMode = 'absolute' | 'percentage';

export const DEFAULT_MODE: OutputMode = 'absolute';

/**
 * Reference period used for percentage-change calculations.
 *
 * This is a static single-period model with no time series, so there is no
 * "previous month" or "value 12 months earlier" stored in the application.
 * The reference period is therefore the application's initial/default state,
 * which acts as a fixed baseline. Percentage change is computed as:
 *
 *   ((currentValue / baselineValue) - 1) × 100
 *
 * This keeps the canonical levels intact and derives percentage
 * representations from them, without retraining or altering the model.
 */
export interface Baseline {
  /** Absolute level per variable at the reference period. */
  values: Values;
}

export const DEFAULT_BASELINE: Baseline = {
  values: { M: 1500, V: 2.5, P: 3, Y: 1250 },
};

/**
 * Percentage change from a reference value.
 *
 * Safe for zero and non-finite denominators: returns NaN instead of throwing
 * or producing Infinity, so the presentation layer can render a fallback.
 * Negative current/reference values are handled by the same formula.
 */
export function pctChange(current: number, reference: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(reference)) return NaN;
  if (reference === 0) return NaN;
  return ((current / reference) - 1) * 100;
}

/**
 * Convert a canonical absolute level into its display value for the active mode.
 *
 * - absolute: the level is returned unchanged.
 *   percentage: the percentage change from the baseline for that variable.
 */
export function toOutput(
  value: number,
  id: VarId,
  mode: OutputMode,
  baseline: Values,
): number {
  if (mode === 'absolute') return value;
  return pctChange(value, baseline[id] ?? NaN);
}

/** Convert an entire Values record to its display form for the active mode. */
export function toOutputValues(
  values: Values,
  mode: OutputMode,
  baseline: Values,
): Values {
  const out: Partial<Values> = {};
  for (const id of VAR_IDS) out[id] = toOutput(values[id], id, mode, baseline);
  return out as Values;
}

/**
 * Format a signed percentage for display. Preserves full precision of the
 * underlying percentage value; rounding happens only at presentation.
 */
export function formatPct(change: number): string {
  if (!Number.isFinite(change)) return '—';
  const sign = change >= 0 ? '+' : '−';
  return `${sign}${Math.abs(change).toFixed(2)}%`;
}
