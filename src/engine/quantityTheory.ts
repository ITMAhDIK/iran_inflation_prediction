import type { VarId, Values } from '../types/economicVariables';

export type SolveResult =
  | { ok: true; value: number }
  | { ok: false; reason: string; fix: string };

/** Single source of truth for the rearrangements of M × V = P × Y. */
export const FORMULAS: Record<VarId, { num: [VarId, VarId]; den: VarId }> = {
  M: { num: ['P', 'Y'], den: 'V' },
  V: { num: ['P', 'Y'], den: 'M' },
  P: { num: ['M', 'V'], den: 'Y' },
  Y: { num: ['M', 'V'], den: 'P' },
};

export const MIN_DENOMINATOR = 1e-12;

export function rearrangement(unknown: VarId): string {
  const { num, den } = FORMULAS[unknown];
  return `${unknown} = (${num[0]} × ${num[1]}) ÷ ${den}`;
}

export function solve(unknown: VarId, values: Values): SolveResult {
  const { num, den } = FORMULAS[unknown];
  for (const id of [...num, den]) {
    const v = values[id];
    if (typeof v !== 'number' || Number.isNaN(v) || !Number.isFinite(v)) {
      return { ok: false, reason: `${id} is not a finite number.`, fix: `Enter a valid number for ${id}.` };
    }
    if (v < 0) {
      return { ok: false, reason: `${id} is negative.`, fix: `${id} must be zero or greater.` };
    }
  }
  const d = values[den];
  if (d === 0) {
    return { ok: false, reason: `Division by zero: ${den} = 0.`, fix: `Raise the minimum of ${den} above 0 or move its slider off zero.` };
  }
  if (d < MIN_DENOMINATOR) {
    return { ok: false, reason: `${den} is too close to zero (below ${MIN_DENOMINATOR}).`, fix: `Increase ${den}; the result would be numerically unreliable.` };
  }
  const n = values[num[0]] * values[num[1]];
  const result = n / d;
  if (!Number.isFinite(n) || !Number.isFinite(result)) {
    return { ok: false, reason: 'The result overflows the numeric range.', fix: 'Use smaller values or a smaller range.' };
  }
  return { ok: true, value: result };
}

/** Relative gap between M×V and P×Y — ~0 when the identity holds. */
export function identityGap(values: Values): number {
  const lhs = values.M * values.V;
  const rhs = values.P * values.Y;
  const scale = Math.max(Math.abs(lhs), Math.abs(rhs));
  return scale === 0 ? 0 : Math.abs(lhs - rhs) / scale;
}
