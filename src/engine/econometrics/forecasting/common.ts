/**
 * Common forecasting interface for all econometric models.
 *
 * Every model exposes forecasts through this standardized structure so the
 * frontend, evaluation, and scenario modules can treat them uniformly
 * without knowing model internals.
 */

export type ForecastStatus = 'estimated' | 'failed' | 'insufficientData' | 'unavailable';

export interface ForecastDiagnostics {
  converged: boolean;
  warnings: string[];
  estimationStatus: ForecastStatus;
}

export interface ForecastMetadata {
  modelId: string;
  modelName: string;
  specification: string;
  variable: string;
  frequency: string;
  originDate: string;
  observations: number;
  estimationMethod: string;
}

export interface ForecastResult {
  modelId: string;
  variable: string;
  frequency: string;
  originDate: string;
  horizon: number;

  /** Point forecasts, length = horizon. */
  forecast: number[];
  /** Lower predictive bound, length = horizon (null if unavailable). */
  lowerBound: number[] | null;
  /** Upper predictive bound, length = horizon (null if unavailable). */
  upperBound: number[] | null;
  confidenceLevel: number | null;

  diagnostics: ForecastDiagnostics;
  metadata: ForecastMetadata;
}

/** Build a ForecastResult from a model-specific forecast object. */
export function buildForecastResult(params: {
  modelId: string;
  modelName: string;
  specification: string;
  variable: string;
  frequency: string;
  originDate: string;
  horizon: number;
  forecast: number[];
  lowerBound?: number[] | null;
  upperBound?: number[] | null;
  confidenceLevel?: number | null;
  converged: boolean;
  warnings: string[];
  estimationStatus: ForecastStatus;
  observations: number;
  estimationMethod: string;
}): ForecastResult {
  const { horizon, forecast } = params;
  const lower = params.lowerBound ?? null;
  const upper = params.upperBound ?? null;
  const confidenceLevel = params.confidenceLevel ?? null;

  return {
    modelId: params.modelId,
    variable: params.variable,
    frequency: params.frequency,
    originDate: params.originDate,
    horizon,
    forecast,
    lowerBound: lower,
    upperBound: upper,
    confidenceLevel,
    diagnostics: {
      converged: params.converged,
      warnings: params.warnings,
      estimationStatus: params.estimationStatus,
    },
    metadata: {
      modelId: params.modelId,
      modelName: params.modelName,
      specification: params.specification,
      variable: params.variable,
      frequency: params.frequency,
      originDate: params.originDate,
      observations: params.observations,
      estimationMethod: params.estimationMethod,
    },
  };
}

/** Failed/unavailable result builder (never presented as successful). */
export function failedForecastResult(params: {
  modelId: string; modelName: string; specification: string; variable: string;
  frequency: string; originDate: string; horizon: number;
  reason: string; observations: number; estimationMethod: string;
}): ForecastResult {
  const h = params.horizon;
  const empty = Array(h).fill(NaN);
  return {
    modelId: params.modelId,
    variable: params.variable,
    frequency: params.frequency,
    originDate: params.originDate,
    horizon: h,
    forecast: empty,
    lowerBound: empty,
    upperBound: empty,
    confidenceLevel: null,
    diagnostics: {
      converged: false,
      warnings: [params.reason],
      estimationStatus: 'failed',
    },
    metadata: {
      modelId: params.modelId,
      modelName: params.modelName,
      specification: params.specification,
      variable: params.variable,
      frequency: params.frequency,
      originDate: params.originDate,
      observations: params.observations,
      estimationMethod: params.estimationMethod,
    },
  };
}

export const STANDARD_HORIZONS = [1, 3, 6, 12];

export function isStandardHorizon(h: number): boolean {
  return STANDARD_HORIZONS.includes(h);
}
