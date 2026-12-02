import { useEffect, useRef, useState } from 'react';
import { VARS, VAR_IDS, type Range, type Values, type VarId } from '../types/economicVariables';
import { formatValue } from '../engine/formatting';
import { rearrangement, type SolveResult } from '../engine/quantityTheory';
import type { OutputMode } from '../engine/transform';

interface Props {
  unknown: VarId; values: Values; ranges: Record<VarId, Range>;
  result: SolveResult; onNavigate: (id: VarId) => void;
  mode: OutputMode; baseline: Record<VarId, number>;
}

export function EquationDisplay({ unknown, values, ranges, result, onNavigate, mode, baseline }: Props) {
  const [pinned, setPinned] = useState<VarId | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (id: VarId, displayMode: OutputMode = mode) =>
    id === unknown && !result.ok ? '?' : formatValue(values[id], id, displayMode, baseline);
  const click = (id: VarId) => {
    setPinned(id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPinned(null), 2600);
    onNavigate(id);
  };

  const modeLabel = mode === 'percentage' ? '% change from baseline' : '';
  const term = (id: VarId) => {
    const isU = id === unknown;
    const r = ranges[id];
    const valueText = show(id);
    return (
      <span className="term" key={id}>
        <button
          type="button"
          className={`eq-btn${isU ? ' is-unknown' : ''}${!result.ok && isU ? ' is-error' : ''}`}
          aria-label={`${VARS[id].name} (${id}), ${valueText}${modeLabel ? `, ${modeLabel}` : ''}, ${isU ? 'calculated' : 'independent'}. Go to ${isU ? 'result' : 'control'}.`}
          aria-describedby={`tip-${id}`}
          onClick={() => click(id)}
        >
          <span className="eq-sym">{id}</span>
          <span className="eq-val">{valueText}</span>
        </button>
        <span role="tooltip" id={`tip-${id}`} className={`tip${pinned === id ? ' pinned' : ''}`}>
          <b>{VARS[id].name} ({id})</b>
          <span>Current value: {valueText}{modeLabel ? ` (${modeLabel})` : ''}</span>
          {isU ? (
            <>
              <span>Status: Calculated (unknown)</span>
              <span>Formula: {rearrangement(id)}</span>
            </>
          ) : (
            <>
              <span>Minimum: {formatValue(r.min, id, mode, baseline)}</span>
              <span>Maximum: {formatValue(r.max, id, mode, baseline)}</span>
              <span>Status: Independent variable</span>
            </>
          )}
        </span>
      </span>
    );
  };

  const [a, b, c, d] = VAR_IDS;
  const bodyMode: OutputMode = mode === 'percentage' ? 'absolute' : 'percentage';
  return (
    <section aria-label="Main equation" className={`eq${mode === 'percentage' ? ' eq-pct' : ''}`}>
      <div className="eq-row" role="group" aria-label="M times V equals P times Y">
        {term(a)}<span className="op">×</span>{term(b)}<span className="op">=</span>{term(c)}<span className="op">×</span>{term(d)}
      </div>
      <p className="eq-num" aria-live="polite">
        {show('M', bodyMode)} × {show('V', bodyMode)} = {show('P', bodyMode)} × {show('Y', bodyMode)}
      </p>
      <p className="eq-note">
        {mode === 'percentage'
          ? 'Controls and main equation show percentage changes from baseline; the equation detail below shows absolute levels. Percentage changes are displayed values, not multiplicative factors.'
          : 'Controls and main equation show absolute levels; the equation detail below shows percentage changes from baseline (display only, not a level identity).'}
      </p>
    </section>
  );
}
