import { useEffect, useRef, useState } from 'react';
import { VARS, type Range, type VarId } from '../types/economicVariables';
import { formatValue, rawValue } from '../engine/formatting';
import { parseNumeric, validateRange, validateValue } from '../engine/validation';
import { fromOutput, toOutput, type OutputMode } from '../engine/transform';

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

  // State and reducer always store absolute levels. Only the editable controls
  // are transformed, and percentage edits are converted back before dispatch.
  const displayValue = toOutput(value, id, mode, baseline);
  const displayMin = toOutput(range.min, id, mode, baseline);
  const displayMax = toOutput(range.max, id, mode, baseline);
  const displayRange = { min: Math.min(displayMin, displayMax), max: Math.max(displayMin, displayMax) };
  const displayToLevel = (n: number) => fromOutput(n, id, mode, baseline);

  const validateDisplayRange = (min: number, max: number) => {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return 'Range bounds must be finite numbers.';
    if (min < -100 && mode === 'percentage') return 'Percentage change cannot be below −100%.';
    if (min === max) return 'Minimum and maximum must differ.';
    if (min > max) return 'Minimum must be less than maximum.';
    return null;
  };
  const validateDisplayValue = (n: number) => {
    if (!Number.isFinite(n)) return 'Value must be a finite number.';
    if (mode === 'percentage' && n < -100) return 'Percentage change cannot be below −100%.';
    if (n < displayRange.min || n > displayRange.max) return `Value must stay between ${displayRange.min} and ${displayRange.max}.`;
    return null;
  };

  const pct = ((displayValue - displayRange.min) / (displayRange.max - displayRange.min)) * 100;
  const minLabel = mode === 'percentage' ? `${displayMin.toFixed(2)}%` : formatValue(range.min, id);
  const maxLabel = mode === 'percentage' ? `${displayMax.toFixed(2)}%` : formatValue(range.max, id);

  return (
    <div id={`row-${id}`} className={`row${flash ? ' flash' : ''}`} role="group" aria-label={`${meta.name} control`}>
      <div className="row-top">
        <div className="row-name">
          <span className="sym">{id}</span>
          <div><h3>{meta.name}</h3><p>{meta.short}</p></div>
        </div>
        <div className="row-fields">
          <NumberField id={`min-${id}`} label="Min" value={displayMin} invalid={!!errors.min}
            validate={(n) => mode === 'percentage' ? validateDisplayRange(n, displayMax) : validateRange(n, range.max)}
            onCommit={(n) => onMin(displayToLevel(n))} onError={set('min')} />
          <NumberField id={`val-${id}`} label={mode === 'percentage' ? 'Value (%)' : 'Value'} className="fld-main" value={displayValue} invalid={!!errors.value}
            validate={mode === 'percentage' ? validateDisplayValue : (n) => validateValue(n, range)}
            onCommit={(n) => onValue(displayToLevel(n))} onError={set('value')} />
          <NumberField id={`max-${id}`} label="Max" value={displayMax} invalid={!!errors.max}
            validate={(n) => mode === 'percentage' ? validateDisplayRange(displayMin, n) : validateRange(range.min, n)}
            onCommit={(n) => onMax(displayToLevel(n))} onError={set('max')} />
        </div>
      </div>
      <input
        id={`slider-${id}`} type="range" className="slider" min={displayRange.min} max={displayRange.max} step="any"
        value={displayValue} style={{ ['--pct' as string]: `${Math.min(100, Math.max(0, pct))}%` }}
        aria-label={`${meta.name} (${id})`} aria-valuetext={formatValue(value, id, mode, baseline)}
        onChange={(e) => onValue(displayToLevel(Number(e.target.value)))}
      />
      <div className="row-ends"><span>{minLabel}</span><span>{maxLabel}</span></div>
      <p className={`row-err${err ? ' on' : ''}`} role="alert">{err ?? ''}</p>
    </div>
  );
}
