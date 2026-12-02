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
 * This is a static single-period model, so the application's initial/default
 * state acts as a fixed baseline:
 *   ((currentValue / baselineValue) - 1) × 100
 */
export interface Baseline {
  /** Absolute level per variable at the reference period. */
  values: Values;
}

export const DEFAULT_BASELINE: Baseline = {
  values: { M: 1500, V: 2.5, P: 3, Y: 1250 },
};

export function pctChange(current: number, reference: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(reference) || reference === 0) return NaN;
  return ((current / reference) - 1) * 100;
}

/** Convert a displayed percentage change back to its canonical absolute level. */
export function fromPctChange(change: number, reference: number): number {
  if (!Number.isFinite(change) || !Number.isFinite(reference) || reference <= 0 || change < -100) return NaN;
  return reference * (1 + change / 100);
}

/** Convert a canonical absolute level into the active display representation. */
export function toOutput(value: number, id: VarId, mode: OutputMode, baseline: Values): number {
  if (mode === 'absolute') return value;
  return pctChange(value, baseline[id] ?? NaN);
}

/** Convert a display value back to the canonical absolute level. */
export function fromOutput(value: number, id: VarId, mode: OutputMode, baseline: Values): number {
  if (mode === 'absolute') return value;
  return fromPctChange(value, baseline[id] ?? NaN);
}

export function toOutputValues(values: Values, mode: OutputMode, baseline: Values): Values {
  const out: Partial<Values> = {};
  for (const id of VAR_IDS) out[id] = toOutput(values[id], id, mode, baseline);
  return out as Values;
}

export function formatPct(change: number): string {
  if (!Number.isFinite(change)) return '—';
  const sign = change >= 0 ? '+' : '−';
  return `${sign}${Math.abs(change).toFixed(2)}%`;
}
