import { useEffect, useRef, useState } from 'react';
import { VARS, type Range, type VarId } from '../types/economicVariables';
import { formatValue, rawValue } from '../engine/formatting';
import { parseNumeric, validateRange, validateValue } from '../engine/validation';
import type { OutputMode } from '../engine/transform';

interface FieldProps {
  label: string; value: number; validate: (n: number) => string | null;
  onCommit: (n: number) => void; onError: (msg: string | null) => void;
  id: string; invalid: boolean; className?: string;
}

function NumberField({ label, value, validate, onCommit, onError, id, invalid, className }: FieldProps) {
  const [draft, setDraft] = useState(rawValue(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(rawValue(value)); }, [value]);

  const change = (s: string) => {
    setDraft(s);
    const p = parseNumeric(s);
    if (!p.ok) return onError(p.error);
    const e = validate(p.value);
    if (e) return onError(e);
    onError(null);
    onCommit(p.value);
  };
  return (
    <label className={`fld ${className ?? ''}`}>
      <span>{label}</span>
      <input
        id={id} inputMode="decimal" autoComplete="off" value={draft} aria-invalid={invalid}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; setDraft(rawValue(value)); onError(null); }}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

interface Props {
  id: VarId; value: number; range: Range; flash: boolean;
  onValue: (n: number) => void; onMin: (n: number) => void; onMax: (n: number) => void;
  mode: OutputMode; baseline: Record<VarId, number>;
}

export function VariableControlRow({ id, value, range, flash, mode, baseline, onValue, onMin, onMax }: Props) {
  const meta = VARS[id];
  const [errors, setErrors] = useState<{ min?: string; max?: string; value?: string }>({});
  const set = (k: 'min' | 'max' | 'value') => (m: string | null) => setErrors((e) => ({ ...e, [k]: m ?? undefined }));
  const err = errors.min ?? errors.max ?? errors.value;
  const pct = ((value - range.min) / (range.max - range.min)) * 100;

  return (
    <div id={`row-${id}`} className={`row${flash ? ' flash' : ''}`} role="group" aria-label={`${meta.name} control`}>
      <div className="row-top">
        <div className="row-name">
          <span className="sym">{id}</span>
          <div><h3>{meta.name}</h3><p>{meta.short}</p></div>
        </div>
        <div className="row-fields">
          <NumberField id={`min-${id}`} label="Min" value={range.min} invalid={!!errors.min}
            validate={(n) => validateRange(n, range.max)} onCommit={onMin} onError={set('min')} />
          <NumberField id={`val-${id}`} label="Value" className="fld-main" value={value} invalid={!!errors.value}
            validate={(n) => validateValue(n, range)} onCommit={onValue} onError={set('value')} />
          <NumberField id={`max-${id}`} label="Max" value={range.max} invalid={!!errors.max}
            validate={(n) => validateRange(range.min, n)} onCommit={onMax} onError={set('max')} />
        </div>
      </div>
      <input
        id={`slider-${id}`} type="range" className="slider" min={range.min} max={range.max} step="any"
        value={value} style={{ ['--pct' as string]: `${Math.min(100, Math.max(0, pct))}%` }}
        aria-label={`${meta.name} (${id})`} aria-valuetext={formatValue(value, id, mode, baseline)}
        onChange={(e) => onValue(Number(e.target.value))}
      />
      <div className="row-ends"><span>{formatValue(range.min, id)}</span><span>{formatValue(range.max, id)}</span></div>
      <p className={`row-err${err ? ' on' : ''}`} role="alert">{err ?? ''}</p>
    </div>
  );
}
