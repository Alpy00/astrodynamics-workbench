import type { Metadata } from "next";
import { Suspense } from "react";
import { MissionBuilder } from "./builder";

export const metadata: Metadata = { title: "Mission Builder" };

export default function MissionBuilderPage() {
  return (
    <div className="page-shell">
      <Suspense fallback={<p role="status">Loading Mission Builder…</p>}>
        <MissionBuilder />
      </Suspense>
    </div>
  );
}
