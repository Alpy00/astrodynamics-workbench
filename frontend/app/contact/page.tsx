import type { Metadata } from "next";
import Link from "next/link";
export const metadata: Metadata = { title: "Contact" };
export default function ContactPage() { return <div className="page-shell"><header className="page-intro"><h1>Discuss a calculation.</h1><p className="lead">Contact details have not been published for this workbench.</p></header><section className="section content-narrow prose"><h2>Make a result reproducible</h2><p>When discussing a calculation, include the laboratory name, all input values and units, the central body or reference frame, and the result you expected. For a mission search, include both dates, the time of flight, and the optimization metric.</p><Link className="button secondary" href="/tools">Return to laboratories ↗</Link></section></div>; }
