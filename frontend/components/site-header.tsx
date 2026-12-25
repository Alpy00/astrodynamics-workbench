"use client";

import { ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { BrandMark } from "@/components/brand-mark";
import { LabArt } from "@/components/lab-art";
import { ThemeToggle } from "@/components/theme-toggle";
import { BRAND } from "@/lib/brand";
import { findModule, GROUPS, pathOf, type GroupId } from "@/lib/labs";

export function SiteHeader() {
  const path = usePathname().replace(/\/$/, "") || "/";
  const current = findModule(path)?.group.id;
  const [open, setOpen] = useState<{ path: string; group: GroupId | "all" } | null>(null);
  // Leaving the page closes the panel.
  const shown = open?.path === path ? open.group : null;
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!shown) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(null); };
    const press = (event: PointerEvent) => { if (!bar.current?.contains(event.target as Node)) setOpen(null); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press); };
  }, [shown]);

  const toggle = (group: GroupId | "all") => setOpen(shown === group ? null : { path, group });
  const groups = shown === "all" ? GROUPS : GROUPS.filter((group) => group.id === shown);
  return (
    <header className="bar" ref={bar}>
      <div className="bar-inner">
        <Link href="/" className="brand" aria-label={`${BRAND} home`}><BrandMark />{BRAND}</Link>
        <nav className="bar-groups" aria-label="Module groups">{GROUPS.map((group) => (
          <button type="button" key={group.id} data-group={group.id} data-current={group.id === current || undefined}
            aria-expanded={shown === group.id} aria-controls="module-panel" onClick={() => toggle(group.id)}>
            {group.short}<ChevronDown size={14} aria-hidden="true" />
          </button>
        ))}</nav>
        <div className="bar-links">
          <Link href="/tools" aria-current={path === "/tools" ? "page" : undefined}>All modules</Link>
          <Link href="/about" aria-current={path === "/about" ? "page" : undefined}>About</Link>
          <ThemeToggle />
          <button type="button" className="icon-button bar-menu" aria-expanded={shown === "all"} aria-controls="module-panel" aria-label={shown === "all" ? "Close menu" : "Open menu"} onClick={() => toggle("all")}>{shown === "all" ? <X size={18} /> : <Menu size={18} />}</button>
        </div>
      </div>
      <div id="module-panel" className="bar-panel" hidden={!shown}>{groups.map((group) => (
        <section key={group.id} data-group={group.id}>
          <header><h2>{group.name}</h2><p>{group.tagline}</p></header>
          <ul>{group.labs.map((lab) => (
            <li key={lab.href}><Link href={lab.href} onClick={() => setOpen(null)} aria-current={path === lab.href ? "page" : undefined}>
              {group.id === "missions" ? null : <LabArt href={pathOf(lab.href)} />}<span><strong>{lab.title}</strong><small>{lab.question}</small></span>
            </Link></li>
          ))}</ul>
        </section>
      ))}
        <p className="bar-panel-links"><Link href="/tools">All modules</Link><Link href="/projects">Technical notes</Link><Link href="/about">About</Link></p>
      </div>
    </header>
  );
}
