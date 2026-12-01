import { VARS, type VarId } from '../types/economicVariables';

/** Display-only rounding; internal values keep full precision. */
export function formatValue(v: number, id: VarId): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e12 || a < 1e-4)) return v.toExponential(3);
  if (a !== 0 && a < 1) return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(v);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: VARS[id].decimals }).format(v);
}

/** Editable text form with floating-point noise removed. */
export const rawValue = (v: number) => String(Number(v.toPrecision(12)));
