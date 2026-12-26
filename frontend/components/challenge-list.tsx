import Link from "next/link";

import { CHALLENGES } from "@/lib/challenges";

/** Every challenge with its link. `text` adds a line under the heading. */
export function ChallengeList({ className, text }: { className?: string; text?: string }) {
  return <section id="challenges" className={className} aria-labelledby="challenges-name">
    <div><h2 id="challenges-name">Challenges</h2>{text ? <p>{text}</p> : null}</div>
    <ul>{Object.values(CHALLENGES).map((item) => <li key={item.href}><Link href={item.href}><strong>{item.name}</strong><span>{item.short}</span></Link></li>)}</ul>
  </section>;
}
