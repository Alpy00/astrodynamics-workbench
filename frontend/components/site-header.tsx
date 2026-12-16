"use client";

import { Orbit } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { LAB_GROUPS } from "@/lib/labs";

export function SiteHeader() {
  const path = usePathname().replace(/\/$/, "") || "/";
  const here = path === "/" ? "/tools/orbital-elements" : path;
  const current = LAB_GROUPS.find((group) => group.labs.some((lab) => lab.href === here))?.name;
  // A group picked on one page does not carry over to the next.
  const [picked, setPicked] = useState({ path, group: "" });
  const open = (picked.path === path && picked.group) || current || LAB_GROUPS[0].name;
  const group = LAB_GROUPS.find((item) => item.name === open)!;
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="Astrodynamics Workbench home"><span className="brand-mark"><Orbit size={32} strokeWidth={1.4} /></span><span className="brand-name">Astrodynamics<small>Workbench</small></span></Link>
        <nav className="nav-links" aria-label="Primary navigation">
          <Link href="/tools" aria-current={path === "/tools" ? "page" : undefined}>All laboratories</Link>
          <Link href="/projects" aria-current={path === "/projects" ? "page" : undefined}>Technical notes</Link>
          <Link href="/about" aria-current={path === "/about" ? "page" : undefined}>About</Link>
          <Link className="builder-link" href="/mission-builder" aria-current={path === "/mission-builder" ? "page" : undefined}>Mission Builder</Link>
          <ThemeToggle />
        </nav>
      </div>
      <nav className="workbench-nav" aria-label="Laboratories">
        <div className="nav-groups" role="group" aria-label="Laboratory group">{LAB_GROUPS.map((item) => (
          <button type="button" key={item.name} aria-pressed={item.name === open} onClick={() => setPicked({ path, group: item.name })}>{item.name}</button>
        ))}</div>
        <div className="nav-labs">{group.labs.map((lab) => <Link key={lab.href} href={lab.href} aria-current={here === lab.href ? "page" : undefined}>{lab.title}</Link>)}</div>
      </nav>
    </header>
  );
}
