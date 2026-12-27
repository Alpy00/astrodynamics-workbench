import katex from "katex";
import "katex/dist/katex.min.css";

/*
 * Formulas are drawn while the page is built, so no maths code reaches the reader.
 * Vectors are \bm{r}, matrices \mathbf{R}, words \text{...}. A mistake in a formula stops the build.
 */
const MACROS = { "\\Isp": "I_{\\text{sp}}", "\\dd": "\\mathrm{d}", "\\T": "\\mathsf{T}" };

function draw(source: string, displayMode: boolean) {
  return { __html: katex.renderToString(source, { displayMode, throwOnError: true, strict: "error", macros: { ...MACROS } }) };
}

/** One or more formulas, each on its own line. */
export function Equation({ lines }: { lines: readonly string[] }) {
  return <div className="equation">{lines.map((line) => <div key={line} dangerouslySetInnerHTML={draw(line, true)} />)}</div>;
}

/** A sentence in which $...$ is maths. */
export function MathText({ children }: { children: string }) {
  return children.split(/\$([^$]+)\$/).map((part, index) => index % 2 ? <span key={index} dangerouslySetInnerHTML={draw(part, false)} /> : part);
}
