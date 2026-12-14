"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Orbit, ArrowUpRight } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
const labs = [["01", "Orbital elements", "/tools/orbital-elements"], ["02", "Earth–Mars transfers", "/tools/earth-mars"], ["03", "Maneuver analysis", "/tools/maneuver-analysis"], ["04", "Orbit propagation", "/tools/orbit-propagation"], ["05", "Perturbations", "/tools/perturbations"], ["06", "Ground tracks", "/tools/ground-tracks"]] as const;
export function SiteHeader() {
 const path = usePathname().replace(/\/$/, "") || "/";
 return <header className="site-header">
  <div className="header-inner"><Link href="/" className="brand" aria-label="Astrodynamics Workbench home"><span className="brand-mark"><Orbit size={34} strokeWidth={1.3}/></span><span className="brand-name">Astrodynamics<small>Workbench</small></span></Link>
   <nav className="nav-links" aria-label="Primary navigation">
    <Link className="builder-link" href="/mission-builder" aria-current={path === "/mission-builder" ? "page" : undefined}>Mission Builder</Link>
    <Link href="/tools" aria-current={path === "/tools" ? "page" : undefined}>All laboratories</Link>
    <Link href="/about" aria-current={path === "/about" ? "page" : undefined}>About the workbench</Link>
    <Link href="/projects" aria-current={path === "/projects" ? "page" : undefined}>Technical notes <ArrowUpRight size={13}/></Link><ThemeToggle/>
   </nav>
  </div>
  <nav className="workbench-nav" aria-label="Laboratories"><span className="nav-label">Flight dynamics / Labs</span>{labs.map(([n,title,url]) => <Link key={url} href={url} aria-current={path === url || (path === "/" && n === "01") ? "page" : undefined}><span>{n}</span>{title}</Link>)}</nav>
 </header>;
}
