import { useCallback, useReducer, useRef, useState } from 'react';
import type { VarId } from './types/economicVariables';
import { reducer, initialState } from './state/modelState';
import { computeModel, independentsOf } from './engine/calculations';
import { DEFAULT_BASELINE } from './engine/transform';
import type { OutputMode } from './engine/transform';
import { Header } from './components/Header';
import { VariableExplanations } from './components/VariableExplanations';
import { EquationDisplay } from './components/EquationDisplay';
import { UnknownSelector } from './components/UnknownSelector';
import { VariableControlRow } from './components/VariableControlRow';
import { CalculatedResult } from './components/CalculatedResult';
import { EconomicInterpretation } from './components/EconomicInterpretation';

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [flashId, setFlashId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const mode: OutputMode = state.outputMode;
  const baseline = DEFAULT_BASELINE.values;
  const model = computeModel(state.unknown, state.values);

  const navigate = useCallback((id: VarId) => {
    const isUnknown = id === state.unknown;
    const targetId = isUnknown ? 'result' : `row-${id}`;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(targetId)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    if (!isUnknown) document.getElementById(`slider-${id}`)?.focus({ preventScroll: true });
    setFlashId(targetId);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFlashId(null), 1600);
  }, [state.unknown]);

  const onModeChange = (next: OutputMode) => dispatch({ type: 'setOutputMode', mode: next });

  return (
    <>
      <Header mode={mode} onModeChange={onModeChange} />
      <main>
        <VariableExplanations />
        <EquationDisplay unknown={state.unknown} values={model.values} ranges={state.ranges} result={model.result} onNavigate={navigate} mode={mode} baseline={baseline} />
        <UnknownSelector unknown={state.unknown} onChange={(id) => dispatch({ type: 'setUnknown', id })} />
        <section aria-label="Independent variables" className="rows">
          {independentsOf(state.unknown).map((id) => (
            <VariableControlRow
              key={id} id={id} value={state.values[id]} range={state.ranges[id]} flash={flashId === `row-${id}`}
              mode={mode} baseline={baseline}
              onValue={(value) => dispatch({ type: 'setValue', id, value })}
              onMin={(value) => dispatch({ type: 'setMin', id, value })}
              onMax={(value) => dispatch({ type: 'setMax', id, value })}
            />
          ))}
        </section>
        <CalculatedResult unknown={state.unknown} values={model.values} result={model.result} flash={flashId === 'result'} mode={mode} baseline={baseline} />
        <EconomicInterpretation />
      </main>
    </>
  );
}

// Production Pages bundle is rebuilt by the build-pages-assets workflow.

// Percentage-mode inputs display transformed values while state remains in absolute levels.
