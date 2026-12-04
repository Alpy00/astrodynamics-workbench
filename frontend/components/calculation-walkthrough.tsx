interface WalkthroughStep {
  title: string;
  explanation: string;
  equation?: string;
  result: string;
}

interface SymbolDefinition {
  symbol: string;
  meaning: string;
}

export function CalculationWalkthrough({
  title,
  intro,
  steps,
  symbols,
}: {
  title: string;
  intro: string;
  steps: WalkthroughStep[];
  symbols: SymbolDefinition[];
}) {
  return (
    <section className="calculation-walkthrough" aria-labelledby={`${title.toLowerCase().replaceAll(" ", "-")}-title`}>
      <div className="walkthrough-heading">
        <div>
          <p className="eyebrow">Calculation walkthrough</p>
          <h2 id={`${title.toLowerCase().replaceAll(" ", "-")}-title`}>{title}</h2>
        </div>
        <p>{intro}</p>
      </div>

      <div className="symbol-guide panel">
        <h3>Symbols and units</h3>
        <dl>
          {symbols.map(({ symbol, meaning }) => (
            <div key={symbol}><dt>{symbol}</dt><dd>{meaning}</dd></div>
          ))}
        </dl>
      </div>

      <ol className="walkthrough-steps">
        {steps.map((step, index) => (
          <li key={step.title}>
            <div className="walkthrough-step-number">Step {String(index + 1).padStart(2, "0")}</div>
            <div className="walkthrough-step-content">
              <h3>{step.title}</h3>
              <p>{step.explanation}</p>
              {step.equation ? <div className="walkthrough-equation">{step.equation}</div> : null}
              <p className="walkthrough-result"><strong>What you obtain:</strong> {step.result}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="student-note">
        <strong>Study tip</strong>
        <p>Track units at every step and sketch the vectors before using the equations. Most orbital-mechanics mistakes come from mixing frames, epochs, radii versus altitudes, degrees versus radians, or scalar speeds versus velocity vectors.</p>
      </div>
    </section>
  );
}
