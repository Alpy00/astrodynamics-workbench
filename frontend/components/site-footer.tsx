import Link from "next/link";

import { BRAND } from "@/lib/brand";
import { GROUPS } from "@/lib/labs";

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="foot-strip" aria-hidden="true">{GROUPS.map((group) => <i key={group.id} data-group={group.id} />)}</div>
      <div className="foot-inner">
        <p><strong>{BRAND}</strong>For learning and early design studies. Not for operating a real spacecraft.</p>
        <nav aria-label="More pages"><Link href="/tools">All modules</Link><Link href="/projects">Technical notes</Link><Link href="/about">Models and references</Link></nav>
      </div>
    </footer>
  );
}
