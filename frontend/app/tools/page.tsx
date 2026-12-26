import type { Metadata } from "next";

import { ChallengeList } from "@/components/challenge-list";
import { ModuleFinder } from "@/components/module-finder";

export const metadata: Metadata = { title: "All modules" };

export default function ToolsPage() {
  return (
    <div className="page-shell">
      <header className="page-intro"><h1>All modules</h1><p>Search for a word, or pick the question you would like answered.</p></header>
      <ModuleFinder><ChallengeList /></ModuleFinder>
    </div>
  );
}
