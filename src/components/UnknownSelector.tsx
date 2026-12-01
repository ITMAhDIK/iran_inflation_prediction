import { VARS, VAR_IDS, type VarId } from '../types/economicVariables';

export function UnknownSelector({ unknown, onChange }: { unknown: VarId; onChange: (id: VarId) => void }) {
  return (
    <section className="sel" aria-labelledby="sel-h">
      <h2 id="sel-h">Solve for</h2>
      <div role="radiogroup" aria-labelledby="sel-h" className="seg">
        {VAR_IDS.map((id) => (
          <button
            key={id} type="button" role="radio" aria-checked={unknown === id}
            className={unknown === id ? 'on' : ''} onClick={() => onChange(id)}
          >
            <span className="sym">{id}</span><small>{VARS[id].name}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
