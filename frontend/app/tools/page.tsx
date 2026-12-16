import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LabArt } from "@/components/lab-art";
import { LAB_GROUPS } from "@/lib/labs";

export const metadata: Metadata = { title: "All laboratories" };

export default function ToolsPage() {
  return (
    <div className="page-shell">
      <header className="lab-intro"><h1>All laboratories</h1><p className="lead">Pick a question, change the inputs and watch the answer move. Every page explains its equations, units and limits.</p></header>
      <Link href="/mission-builder" className="builder-banner">
        <div><h2>Mission Builder</h2><p>Plan an Earth–Mars flight from start to finish, then replay it on one timeline.</p></div>
        <span className="button">Open the builder <ArrowRight size={16} /></span>
      </Link>
      {LAB_GROUPS.map((group) => (
        <section className="lab-index" key={group.name}>
          <h2>{group.name}</h2>
          <div>{group.labs.map((lab) => (
            <Link className="lab-card" href={lab.href} key={lab.href}><LabArt href={lab.href} /><h3>{lab.title}</h3><p>{lab.summary}</p></Link>
          ))}</div>
        </section>
      ))}
    </div>
  );
}
