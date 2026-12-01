import { VARS, type Values, type VarId } from '../types/economicVariables';
import { formatValue } from '../engine/formatting';
import { FORMULAS, identityGap, rearrangement, type SolveResult } from '../engine/quantityTheory';

interface Props { unknown: VarId; values: Values; result: SolveResult; flash: boolean }

export function CalculatedResult({ unknown, values, result, flash }: Props) {
  const { num, den } = FORMULAS[unknown];
  const f = (id: VarId) => formatValue(values[id], id);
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
            Check: M × V = {formatValue(values.M * values.V, 'M')} and P × Y = {formatValue(values.P * values.Y, 'M')}
            {' '}— {gap! < 1e-9 ? 'the identity balances.' : `relative gap ${gap!.toExponential(2)}.`}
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
