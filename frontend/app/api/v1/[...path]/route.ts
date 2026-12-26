import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const endpoints = new Set([
  "missions/earth-mars/cruise",
  "missions/earth-mars/search", "missions/earth-mars/trajectory", "missions/earth-mars/plan",
  "missions/earth-venus-mars/search", "missions/earth-mars/low-thrust",
  "missions/mars-arrival/plan", "missions/mars-arrival/dispersion",
  "rendezvous/plan", "rendezvous/docking", "ground-tracks/passes", "lunar-ascent/plan", "lunar-relay/analyze", "eclipse-power/analyze", "cislunar/analyze", "sun-earth-moon/analyze", "lunar-transfer/design",
  "orbital-elements/state-to-elements", "orbital-elements/elements-to-state",
  "maneuvers/analyze", "propagation/analyze", "perturbations/analyze", "ground-tracks/analyze", "ground-network/analyze", "ground-network/sites", "constellations/analyze", "link-budget/analyze", "terrain/land",
  "lunar-transfer/scan", "lunar-landing/plan", "lunar-mission/plan", "cislunar/station-keeping",
  "conjunction/assess", "orbit-determination/fit", "orbit-lifetime/plan", "asteroid-deflection/analyze", "launch/analyze", "earth-observation/analyze", "pointing/analyze", "spacecraft-budget/analyze", "mission-design/watch", "mission-design/watch/best", "mission-design/contact", "mission-design/contact/best", "atmospheric-entry/analyze",
  "orbit-gallery/explore", "missions/replay", "landing-simulator/prepare", "landing-simulator/step", "landing-simulator/shackleton", "landing-simulator/shackleton/step",
]);

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const endpoint = path.join("/");
  if (!endpoints.has(endpoint)) return NextResponse.json({ detail: "Unknown calculation." }, { status: 404 });
  try {
    const origin = process.env.API_URL ?? "http://127.0.0.1:8000";
    const response = await fetch(`${origin.replace(/\/$/, "")}/api/v1/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(175000),
    });
    return new Response(await response.text(), {
      status: response.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ detail: "The calculation service is unavailable. Restart Trajectarium and try again." }, { status: 503 });
  }
}
