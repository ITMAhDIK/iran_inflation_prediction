import { VAR_IDS, VARS } from '../types/economicVariables';

export function VariableExplanations() {
  return (
    <section aria-labelledby="intro-h" className="intro">
      <h1 id="intro-h">Quantity Theory of Money</h1>
      <p className="lede">
        The equation of exchange links nominal spending on both sides: the money stock times how often it turns over
        equals the price level times real output. Pick one variable to solve for and move the other three.
      </p>
      <div className="vgrid">
        {VAR_IDS.map((id) => {
          const v = VARS[id];
          return (
            <article key={id} className="vdef">
              <h2><span className="sym">{id}</span> {v.name}</h2>
              <p>{v.definition}</p>
              <dl>
                <dt>Measured as</dt><dd>{v.convention}</dd>
                <dt>Reads as</dt><dd>{v.interpretation}</dd>
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
}
