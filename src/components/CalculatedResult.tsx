import { VARS, type Values, type VarId } from '../types/economicVariables';
import { formatValue } from '../engine/formatting';
import { formatPct, pctChange } from '../engine/transform';
import { FORMULAS, identityGap, rearrangement, type SolveResult } from '../engine/quantityTheory';
import type { OutputMode } from '../engine/transform';

interface Props { unknown: VarId; values: Values; result: SolveResult; flash: boolean; mode: OutputMode; baseline: Record<VarId, number> }

export function CalculatedResult({ unknown, values, result, flash, mode, baseline }: Props) {
  const { num, den } = FORMULAS[unknown];
  const bodyMode: OutputMode = mode === 'percentage' ? 'absolute' : 'percentage';
  const f = (id: VarId) => formatValue(values[id], id, mode, baseline);
  const formulaValue = (id: VarId) => formatValue(values[id], id, bodyMode, baseline);
  const gap = result.ok ? identityGap(values) : null;
  const leftCheck = bodyMode === 'percentage'
    ? formatPct(pctChange(values.M * values.V, baseline.M * baseline.V))
    : formatValue(values.M * values.V, 'M', 'absolute', baseline);
  const rightCheck = bodyMode === 'percentage'
    ? formatPct(pctChange(values.P * values.Y, baseline.P * baseline.Y))
    : formatValue(values.P * values.Y, 'M', 'absolute', baseline);
  return (
    <section id="result" className={`result${flash ? ' flash' : ''}${result.ok ? '' : ' bad'}`} aria-labelledby="res-h">
      <h2 id="res-h"><span className="sym">{unknown}</span> {VARS[unknown].name} <small>(calculated)</small></h2>
      {result.ok ? (
        <>
          <p className="res-val" aria-live="polite">{f(unknown)}</p>
          <p className="res-form">{rearrangement(unknown)}</p>
          <p className="res-form">{unknown} = ({formulaValue(num[0])} × {formulaValue(num[1])}) ÷ {formulaValue(den)} = {formulaValue(unknown)}</p>
          <p className="res-check">
            Check: M × V = {leftCheck} and P × Y = {rightCheck}
            {' '}— {gap! < 1e-9 ? 'the identity balances.' : `relative gap ${gap!.toExponential(2)}.`}
          </p>
          <p className="eq-note">
            {mode === 'percentage'
              ? 'Calculated result is a percentage change; the calculation and identity check below use absolute levels.'
              : 'Calculated result is an absolute level; the calculation below shows percentage changes from baseline (display only, not a level identity).'}
          </p>
        </>
      ) : (
        <div role="alert">
          <p className="res-val">Cannot calculate</p>
          <p>{result.reason}</p>
          <p className="res-fix">{result.fix}</p>
        </div>
      )}
    </section>
  );
}
