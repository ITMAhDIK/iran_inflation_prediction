import type { OutputMode } from '../engine/transform';

interface Props {
  mode: OutputMode;
  onModeChange: (mode: OutputMode) => void;
}

const MODES: { id: OutputMode; label: string }[] = [
  { id: 'absolute', label: 'Absolute Numbers' },
  { id: 'percentage', label: 'Percentage Changes' },
];

export function Header({ mode, onModeChange }: Props) {
  return (
    <header className="hdr">
      <div className="hdr-id">
        <strong>Economic Modeling</strong>
        <span className="hdr-model">Quantity Theory of Money</span>
        <span className="chip">QTM v1.0</span>
      </div>
      <div className="mode-picker" role="radiogroup" aria-label="Output mode">
        <span className="mode-picker-label">Output mode</span>
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mode === m.id}
            className={`mode-btn${mode === m.id ? ' on' : ''}`}
            onClick={() => onModeChange(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <span className="hdr-local"><i aria-hidden /> Calculated locally in your browser</span>
    </header>
  );
}
