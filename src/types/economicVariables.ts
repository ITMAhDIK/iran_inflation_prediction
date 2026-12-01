export type VarId = 'M' | 'V' | 'P' | 'Y';
export const VAR_IDS: VarId[] = ['M', 'V', 'P', 'Y'];
export interface Range { min: number; max: number }
export type Values = Record<VarId, number>;

export interface VarMeta {
  id: VarId; name: string; short: string; definition: string;
  convention: string; interpretation: string; decimals: number;
}

export const VARS: Record<VarId, VarMeta> = {
  M: {
    id: 'M', name: 'Money Supply', decimals: 2,
    short: 'Stock of money circulating in the economy.',
    definition: 'The quantity of money available for transactions. Which monetary aggregate it represents (M1, M2, …) is a modeling choice.',
    convention: 'Currency units, measured at one point or averaged over the period.',
    interpretation: 'More money chasing the same transactions raises nominal spending, other things equal.',
  },
  V: {
    id: 'V', name: 'Velocity of Money', decimals: 4,
    short: 'How often a unit of money is spent per period.',
    definition: 'The average number of times a unit of money is used for final transactions in a period.',
    convention: 'Dimensionless turnover per period (per year, per quarter…). The period must match Y.',
    interpretation: 'Higher velocity means each unit of money supports more spending.',
  },
  P: {
    id: 'P', name: 'Price Level', decimals: 4,
    short: 'General level of prices, as an index.',
    definition: 'A measure of the general price level of final goods and services, such as a deflator or CPI level.',
    convention: 'Index value (e.g. base year = 1 or 100). It is a level, not an inflation rate.',
    interpretation: 'Inflation is the percentage change in P between periods.',
  },
  Y: {
    id: 'Y', name: 'Real Output', decimals: 2,
    short: 'Volume of final goods and services produced.',
    definition: 'The inflation-adjusted quantity of final goods and services produced over a period.',
    convention: 'Constant-price units per period. Not nominal GDP, which equals P × Y.',
    interpretation: 'Output growth can absorb money growth without raising prices, under fixed M and V.',
  },
};
