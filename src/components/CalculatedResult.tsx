import { VARS, type Values, type VarId } from '../types/economicVariables';
import { formatValue } from '../engine/formatting';
import { FORMULAS, identityGap, rearrangement, type SolveResult } from '../engine/quantityTheory';
import type { OutputMode } from '../engine/transform';

interface Props { unknown: VarId; values: Values; result: SolveResult; flash: boolean; mode: OutputMode; baseline: Record<VarId, number> }

export function CalculatedResult({ unknown, values, result, flash, mode, baseline }: Props) {
  const { num, den } = FORMULAS[unknown];
  const f = (id: VarId) => formatValue(values[id], id, mode, baseline);
  const gap = result.ok ? identityGap(values) : null;
  return (
    <section id="result" className={`result${flash ? ' flash' : ''}${result.ok ? '' : ' bad'}`} aria-labelledby="res-h">
      <h2 id="res-h"><span className="sym">{unknown}</span> {VARS[unknown].name} <small>(calculated)</small></h2>
      {result.ok ? (
        <>
          <p className="res-val" aria-live="polite">{f(unknown)}</p>
          <p className="res-form">{rearrangement(unknown)}</p>
          <p className="res-form">{unknown} = ({f(num[0])} × {f(num[1])}) ÷ {f(den)} = {f(unknown)}</p>
          <p className="res-check">
            Check: M × V = {formatValue(values.M * values.V, 'M', mode, baseline)} and P × Y = {formatValue(values.P * values.Y, 'M', mode, baseline)}
            {' '}— {gap! < 1e-9 ? 'the identity balances.' : `relative gap ${gap!.toExponential(2)}.`}
          </p>
          {mode === 'percentage' && <p className="eq-note">Result shown as percentage change from the reference period (baseline).</p>}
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
