import { useEffect, useRef, useState } from 'react';
import { VARS, VAR_IDS, type Range, type Values, type VarId } from '../types/economicVariables';
import { formatValue } from '../engine/formatting';
import { rearrangement, type SolveResult } from '../engine/quantityTheory';

interface Props {
  unknown: VarId; values: Values; ranges: Record<VarId, Range>;
  result: SolveResult; onNavigate: (id: VarId) => void;
}

export function EquationDisplay({ unknown, values, ranges, result, onNavigate }: Props) {
  const [pinned, setPinned] = useState<VarId | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (id: VarId) => (id === unknown && !result.ok ? '?' : formatValue(values[id], id));
  const click = (id: VarId) => {
    setPinned(id); // keeps the tooltip readable on touch screens
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPinned(null), 2600);
    onNavigate(id);
  };

  const term = (id: VarId) => {
    const isU = id === unknown;
    const r = ranges[id];
    return (
      <span className="term" key={id}>
        <button
          type="button"
          className={`eq-btn${isU ? ' is-unknown' : ''}${!result.ok && isU ? ' is-error' : ''}`}
          aria-label={`${VARS[id].name} (${id}), ${show(id)}, ${isU ? 'calculated' : 'independent'}. Go to ${isU ? 'result' : 'control'}.`}
          aria-describedby={`tip-${id}`}
          onClick={() => click(id)}
        >
          <span className="eq-sym">{id}</span>
          <span className="eq-val">{show(id)}</span>
        </button>
        <span role="tooltip" id={`tip-${id}`} className={`tip${pinned === id ? ' pinned' : ''}`}>
          <b>{VARS[id].name} ({id})</b>
          <span>Current value: {show(id)}</span>
          {isU ? (
            <>
              <span>Status: Calculated (unknown)</span>
              <span>Formula: {rearrangement(id)}</span>
            </>
          ) : (
            <>
              <span>Minimum: {formatValue(r.min, id)}</span>
              <span>Maximum: {formatValue(r.max, id)}</span>
              <span>Status: Independent variable</span>
            </>
          )}
        </span>
      </span>
    );
  };

  const [a, b, c, d] = VAR_IDS;
  return (
    <section aria-label="Main equation" className="eq">
      <div className="eq-row" role="group" aria-label="M times V equals P times Y">
        {term(a)}<span className="op">×</span>{term(b)}<span className="op">=</span>{term(c)}<span className="op">×</span>{term(d)}
      </div>
      <p className="eq-num" aria-live="polite">
        {show('M')} × {show('V')} = {show('P')} × {show('Y')}
      </p>
    </section>
  );
}
