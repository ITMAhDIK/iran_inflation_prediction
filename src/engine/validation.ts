import type { Range } from '../types/economicVariables';

export type Parsed = { ok: true; value: number } | { ok: false; error: string };

const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

export function parseNumeric(raw: string): Parsed {
  const s = raw.trim();
  if (s === '') return { ok: false, error: 'Enter a number.' };
  if (!NUMERIC.test(s)) return { ok: false, error: 'Not a valid number. Use digits and a decimal point only.' };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, error: 'Number is too large.' };
  return { ok: true, value: n };
}

export function validateRange(min: number, max: number): string | null {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 'Range bounds must be finite numbers.';
  if (min < 0 || max < 0) return 'Values cannot be negative.';
  if (min === max) return 'Minimum and maximum must differ.';
  if (min > max) return 'Minimum must be less than maximum.';
  return null;
}

export function validateValue(v: number, r: Range): string | null {
  if (!Number.isFinite(v)) return 'Value must be a finite number.';
  if (v < 0) return 'Values cannot be negative.';
  if (v < r.min || v > r.max) return `Value must stay between ${r.min} and ${r.max}.`;
  return null;
}

export const clamp = (v: number, r: Range) => Math.min(r.max, Math.max(r.min, v));
