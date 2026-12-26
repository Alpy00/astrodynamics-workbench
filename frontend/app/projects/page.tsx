import type { Metadata } from "next";
import Link from "next/link";

import { findModule } from "@/lib/labs";

export const metadata: Metadata = { title: "Technical notes" };
const studies = [
 ["State vectors → orbital geometry", "Recover the orbit’s size, shape, and orientation from one position and velocity. Inspect singular angle conventions and compare the reconstructed Cartesian state.", "/tools/orbital-elements", "Two-body invariants · Conic geometry"],
 ["The 2033 Earth–Mars window", "Evaluate a departure-date and time-of-flight grid. Compare departure C3 with arrival hyperbolic-excess speed, then inspect a selected heliocentric transfer.", "/tools/earth-mars", "Astropy ephemerides · Izzo Lambert solver"],
 ["Circular-orbit transfer trade-offs", "Compare a two-burn Hohmann transfer with a three-burn bi-elliptic transfer. Study the cost of plane changes and how splitting them between burns affects total Δv.", "/tools/maneuver-analysis", "Vis-viva equation · Finite vector plane changes"],
 ["Kepler versus numerical integration", "Compare independently computed trajectories, inspect position error, and monitor energy and angular momentum over time.", "/tools/orbit-propagation", "Elliptic Kepler equation · DOP853"],
 ["Beyond the two-body orbit", "Switch individual forces on and off. Compare nodal precession with the first-order J₂ estimate and explore atmospheric sensitivity.", "/tools/perturbations", "J₂ · Drag · Third-body gravity"],
 ["From orbit to ground contact", "Transform the orbit to an Earth-fixed frame, follow its ground track, and refine station access times independently of display resolution.", "/tools/ground-tracks", "IAU 2006/2000A · WGS84 · Geometric access"],
 ["How long is the silence?", "Join the pass windows of up to six stations, find the longest gap for every combination, and search the globe for the place where one more station helps most.", "/tools/ground-stations", "Interval union · Geometric access · Site search"],
 ["Does the data get through?", "Add up a radio link along every pass, with real hills, rain and a limited radio channel. Solve for the moments the margin is lost, and find the data rate, dish or power that uses the passes best.", "/tools/link-budget", "Friis equation · ITU rain model · Skyline from height maps"],
 ["Living through the eclipse", "Compare the apparent discs of Earth and the Sun, then follow battery charge through every shadow pass. Survey a year of Sun angles to find the worst season.", "/tools/eclipse-power", "Conical shadow · Energy balance"],
 ["Approaching another spacecraft", "Estimate two burns with the linear relative-motion equations, correct them with exact two-body motion, and check the drift after a missed burn.", "/tools/rendezvous", "Clohessy-Wiltshire · Differential correction"],
 ["Mars by way of Venus", "Join two Lambert arcs with a Venus flyby. Reject passes that are too low and compare each launch date with the direct route.", "/tools/gravity-assist", "Patched conics · Powered flyby"],
 ["Months of gentle thrust", "Split an ion-engine flight into small impulses, close the path from both ends, and minimize propellant.", "/tools/low-thrust", "Sims-Flanagan · SLSQP"],
 ["Arriving at Mars", "Convert the approach into B-plane targets and compare a full capture burn with repeated passes through an illustrative atmosphere.", "/tools/mars-arrival", "B-plane · Orbit-by-orbit drag"],
 ["How accurate is accurate enough?", "Fly a seeded random sample with launch, burn and tracking errors. Read the corridor success rate and the correction budget.", "/tools/dispersion", "Monte Carlo · Two corrections"],
 ["Orbits that need both Earth and Moon", "Close halo and Lyapunov orbits with differential correction, follow them to the near-rectilinear orbits by continuation, and measure how fast an error grows.", "/tools/cislunar", "CR3BP · Monodromy · Invariant manifolds"],
 ["Where are the Earth and Moon now?", "Read the Sun, Earth and Moon from an ephemeris, turn each globe with IAU rotation models, and find the lunar phases and overhead points for any instant.", "/tools/sun-earth-moon", "Ephemeris · IAU orientation · Phases"],
 ["Reaching the Moon, fast or cheap", "Correct a direct transfer and a Sun-assisted ballistic transfer onto the same lunar orbit in a four-body model, starting from a survey of thousands of departures.", "/tools/lunar-transfer", "Four-body model · Newton targeting · Ballistic capture"],
 ["Down to the surface", "Lower the orbit, brake with closed-loop energy-optimal guidance and descend vertically. Then give the lander a wrong idea of its altitude and see why that ends missions.", "/tools/lunar-landing", "D’Souza guidance · Rocket equation · Site light"],
 ["Phoning home from the south pole", "Integrate relays under the Moon’s and the Earth’s pull, intersect the windows of both legs for every combination of working relays, and give each silence its cause.", "/tools/lunar-relay", "Third-body propagation · Window intersection · N−1 service"],
 ["Closing the Moon budget", "Run the transfer and the guided landing for one vehicle, size its stages and iterate until the budget agrees with its own landing.", "/tools/moon-mission", "Staged rocket equation · Coupled solves"],
 ["Will they collide?", "Find the closest approach, project both uncertainty clouds onto the encounter plane, integrate the collision probability and size the smallest avoidance burn.", "/tools/conjunction", "Encounter plane · Pc · STM targeting"],
 ["Measuring an orbit", "Simulate range and range-rate from real station sites, fit the epoch state by batch least squares and compare the covariance with the true error.", "/tools/orbit-determination", "Batch least squares · Levenberg–Marquardt · Covariance"],
 ["Leaving low orbit on time", "Average drag over each orbit to follow decades of decay, then find the smallest perigee-lowering burn that meets the 5- or 25-year rule.", "/tools/orbit-lifetime", "Exponential atmosphere · Gauss equations · Disposal"],
 ["Special orbits, and why they work", "Design orbits whose drift under the Earth’s bulge cancels or follows the Sun, close their ground tracks, and correct periodic three-body orbits onto themselves.", "/tools/orbit-gallery", "Secular J₂ rates · Differential correction · CR3BP"],
 ["Real flights, recomputed", "Restart from a tracked state after each burn and let gravity do the rest. Solve Voyager’s planet-to-planet legs from the encounter dates alone, and Apollo 11 from its published flight record.", "/tools/mission-replay", "Earth, Moon and Sun with J₂ · Lambert legs · JPL Horizons"],
 ["Flying a lander by hand", "Integrate a lander with real thrust, fuel use and lunar gravity in short steps. An energy-optimal guidance law shows one way to do it.", "/tools/landing-simulator", "Variable-mass dynamics · E-guidance"],
];
export default function ProjectsPage() {
  return (
    <div className="page-shell">
      <header className="page-intro"><h1>Technical notes</h1><p>For readers who know the subject: what each module computes and which method it uses. The full derivation is under “Go deeper” on every page.</p></header>
      <ul className="notes">{studies.map(([title, description, href, method]) => (
        <li key={href} data-group={findModule(href)!.group.id}><Link href={href}><h2>{title}</h2><p>{description}</p><p>{method}</p></Link></li>
      ))}</ul>
      <section className="prose"><h2>Study tip</h2><p>Track units at every step and sketch the vectors before using the equations. Most mistakes come from mixing frames, dates, radii with altitudes, degrees with radians, or speeds with velocity vectors.</p></section>
    </div>
  );
}
