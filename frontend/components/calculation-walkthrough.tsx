interface WalkthroughStep { title: string; explanation: string; equation?: string; result: string }
interface SymbolDefinition { symbol: string; meaning: string }

export function CalculationWalkthrough({ title = "How it is calculated", intro, steps, symbols }: { title?: string; intro: string; steps: WalkthroughStep[]; symbols: SymbolDefinition[] }) {
  return (
    <section className="walkthrough">
      <h3>{title}</h3>
      <p>{intro}</p>
      <ol>{steps.map((step) => (
        <li key={step.title}>
          <div><h4>{step.title}</h4><p>{step.explanation}</p><p className="walkthrough-result"><strong>You get</strong> {step.result}</p></div>
          {step.equation ? <div className="walkthrough-equation">{step.equation}</div> : null}
        </li>
      ))}</ol>
      <h3>Symbols and units</h3>
      <dl className="symbols">{symbols.map(({ symbol, meaning }) => <div key={symbol}><dt>{symbol}</dt><dd>{meaning}</dd></div>)}</dl>
    </section>
  );
}
