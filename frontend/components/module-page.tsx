import Link from "next/link";
import type { ReactNode } from "react";

import { Deeper, DeeperLink } from "@/components/deeper";
import { LabArt } from "@/components/lab-art";
import { findModule } from "@/lib/labs";

/** The frame of every module: group band, plain words, the tool itself, then the optional depth. */
export function ModulePage({ path, deeper, children, className = "", tryIt }: { path: string; deeper: ReactNode; children: ReactNode; className?: string;
  /** Advice of a page with several views. Otherwise the one from the module list. */
  tryIt?: ReactNode }) {
  const { group, lab } = findModule(path)!;
  return (
    <div className="module" data-group={group.id}>
      <header className="module-band"><div>
        <Link href={`/#${group.id}`} className="module-crumb">{group.name}</Link>
        <h1>{lab.title}</h1>
        <p>{lab.question}</p>
        <LabArt href={path} />
      </div></header>
      <div className={`page-shell ${className}`}>
        <section className="plain" aria-label="In plain words">
          <div><h2>What it does</h2><p>{lab.what}</p></div>
          <div><h2>How it works</h2><p>{lab.how}</p><DeeperLink /></div>
          <div><h2>Try this</h2><p>{tryIt ?? lab.tryIt}</p></div>
        </section>
        {children}
        <Deeper>{deeper}</Deeper>
        <nav className="siblings" aria-label={`More in ${group.name}`}>
          <h2>More in {group.name}</h2>
          <ul>{group.labs.filter((item) => item.href !== path).map((item) => <li key={item.href}><Link href={item.href}><strong>{item.title}</strong><span>{item.question}</span></Link></li>)}</ul>
        </nav>
      </div>
    </div>
  );
}
