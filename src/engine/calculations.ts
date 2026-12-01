import { VAR_IDS, type VarId, type Values } from '../types/economicVariables';
import { solve, type SolveResult } from './quantityTheory';

export const independentsOf = (unknown: VarId): VarId[] => VAR_IDS.filter((id) => id !== unknown);

export interface Model { values: Values; result: SolveResult }

/** Full variable set: stored independents plus the solved unknown. */
export function computeModel(unknown: VarId, stored: Values): Model {
  const result = solve(unknown, stored);
  const values = { ...stored };
  if (result.ok) values[unknown] = result.value;
  return { values, result };
}
