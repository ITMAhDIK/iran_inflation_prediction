import { VARS, type VarId } from '../types/economicVariables';
import type { OutputMode } from './transform';
import { pctChange, formatPct } from './transform';

export type VarKind = 'monetary' | 'plain';

/**
 * Semantic kind of each variable. Monetary variables receive a currency
 * symbol and automatic K/M/B/T/Q unit scaling; non-monetary indicators
 * (indexes, rates, dimensionless ratios) never receive monetary units.
 */
const KIND: Record<VarId, VarKind> = {
  M: 'monetary',
  V: 'plain',
  P: 'plain',
  Y: 'plain',
};

export const CURRENCY = 'USD';

const UNIT_SCALE = [
  { threshold: 1e15, suffix: 'Q', scale: 1e15 },
  { threshold: 1e12, suffix: 'T', scale: 1e12 },
  { threshold: 1e9,  suffix: 'B', scale: 1e9 },
  { threshold: 1e6,  suffix: 'M', scale: 1e6 },
  { threshold: 1e3,  suffix: 'K', scale: 1e3 },
] as const;

/** Monetary presentation: currency symbol + automatic K/M/B/T/Q scaling. */
export function formatMoney(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  let scale = 1;
  let suffix = '';
  for (const { threshold, suffix: s, scale: sc } of UNIT_SCALE) {
    if (abs >= threshold) { scale = sc; suffix = s; break; }
  }
  const scaled = abs / scale;
  const formatted = scaled.toFixed(2).replace(/\.?0+$/, '');
  const sign = v < 0 ? '−' : '';
  return `${sign}$${formatted}${suffix}`;
}

/**
 * Display-only rounding; internal values keep full precision.
 *
 * `mode` selects absolute levels or percentage-change-from-baseline.
 * `baseline` is the reference period (required for percentage mode).
 * Formatting happens only at the presentation layer; calculations are unaffected.
 */
export function formatValue(
  v: number,
  id: VarId,
  mode: OutputMode = 'absolute',
  baseline?: Record<VarId, number>,
): string {
  if (!Number.isFinite(v)) return '—';

  let display = v;
  if (mode === 'percentage' && baseline) {
    display = pctChange(v, baseline[id] ?? NaN);
    return formatPct(display);
  }

  if (KIND[id] === 'monetary') return formatMoney(v);

  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e12 || a < 1e-4)) return v.toExponential(3);
  if (a !== 0 && a < 1) return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(v);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: VARS[id].decimals }).format(v);
}

/** Editable text form with floating-point noise removed. */
export const rawValue = (v: number) => String(Number(v.toPrecision(12)));
