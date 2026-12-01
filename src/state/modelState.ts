import type { Range, Values, VarId } from '../types/economicVariables';
import { computeModel } from '../engine/calculations';
import { clamp, validateRange } from '../engine/validation';
import { DEFAULT_MODE, type OutputMode } from '../engine/transform';
import { DEFAULT_BASELINE } from '../engine/transform';

export interface ModelState {
  unknown: VarId;
  /** Last valid value per variable. The unknown's entry is its last valid value, not the live result. */
  values: Values;
  ranges: Record<VarId, Range>;
  /** Single source of truth for the selected output mode. */
  outputMode: OutputMode;
}

export type Action =
  | { type: 'setUnknown'; id: VarId }
  | { type: 'setValue'; id: VarId; value: number }
  | { type: 'setMin'; id: VarId; value: number }
  | { type: 'setMax'; id: VarId; value: number }
  | { type: 'setOutputMode'; mode: OutputMode };

/** Demonstration defaults: 1500 × 2.5 = 3 × 1250. */
export const initialState: ModelState = {
  unknown: 'P',
  values: { M: 1500, V: 2.5, P: 3, Y: 1250 },
  ranges: {
    M: { min: 500, max: 3000 },
    V: { min: 0.5, max: 10 },
    P: { min: 0.5, max: 10 },
    Y: { min: 500, max: 3000 },
  },
  outputMode: DEFAULT_MODE,
};

export function reducer(state: ModelState, action: Action): ModelState {
  switch (action.type) {
    case 'setUnknown': {
      if (action.id === state.unknown) return state;
      const { result } = computeModel(state.unknown, state.values);
      const values = { ...state.values };
      // Keep the old unknown's last valid value (clamped into its range) so the equation stays consistent.
      if (result.ok) values[state.unknown] = clamp(result.value, state.ranges[state.unknown]);
      return { ...state, unknown: action.id, values };
    }
    case 'setValue': {
      if (action.id === state.unknown || !Number.isFinite(action.value)) return state;
      return { ...state, values: { ...state.values, [action.id]: clamp(action.value, state.ranges[action.id]) } };
    }
    case 'setMin':
    case 'setMax': {
      const r = state.ranges[action.id];
      const next = action.type === 'setMin' ? { min: action.value, max: r.max } : { min: r.min, max: action.value };
      if (validateRange(next.min, next.max)) return state;
      return {
        ...state,
        ranges: { ...state.ranges, [action.id]: next },
        values: { ...state.values, [action.id]: clamp(state.values[action.id], next) },
      };
    }
    case 'setOutputMode': {
      return { ...state, outputMode: action.mode };
    }
  }
}
