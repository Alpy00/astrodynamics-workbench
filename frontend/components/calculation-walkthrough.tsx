import { Equation, MathText } from "@/components/math";

/** Sentences may hold $...$ maths. Every line of an equation is LaTeX. */
export interface WalkthroughStep { title: string; explanation: string; equation?: string[]; result: string }
export interface SymbolDefinition { symbol: string; meaning: string }

export function CalculationWalkthrough({ title = "How it is calculated", intro, steps, symbols }: { title?: string; intro: string; steps: WalkthroughStep[]; symbols: SymbolDefinition[] }) {
  return (
    <section className="walkthrough">
      <h3>{title}</h3>
      <p><MathText>{intro}</MathText></p>
      <ol>{steps.map((step) => (
        <li key={step.title}>
          <div><h4>{step.title}</h4><p><MathText>{step.explanation}</MathText></p><p className="walkthrough-result"><strong>You get</strong> <MathText>{step.result}</MathText></p></div>
          {step.equation ? <Equation lines={step.equation} /> : null}
        </li>
      ))}</ol>
      <h3>Symbols and units</h3>
      <dl className="symbols">{symbols.map(({ symbol, meaning }) => <div key={symbol}><dt><MathText>{symbol}</MathText></dt><dd><MathText>{meaning}</MathText></dd></div>)}</dl>
    </section>
  );
}
