import { LabPage, type LabGuide } from "@/components/lab-page";
import { AtmosphericEntryLab } from "@/components/labs/atmospheric-entry";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/atmospheric-entry");

const guide: LabGuide = {
  lead: "Integrate a capsule through the standard atmosphere at three entry angles, find the load and the heating along the way, and search for the angles between skipping out and breaking the load limit.",
  intro: "A capsule from low orbit carries about seven times the energy of the same mass of TNT. The air must take all of it. The entry angle decides how fast this happens.",
  steps: [
    { title: "Know the air", explanation: "Up to 86 km the density follows from seven layers of the U.S. Standard Atmosphere, in which the weight of the air balances its pressure. From there to 150 km the published table is interpolated.", equation: [tex`\frac{\dd p}{\dd h} = -d\,g`, tex`d = \frac{p}{R\,T}`], result: "Up to 86 km the standard is matched to better than 0.1%. Above that our table is good to about 1%." },
    { title: "Add up the forces", explanation: tex`Drag acts against the motion. It grows with the density of the air and with the square of the speed. What counts for the capsule is its mass per drag area $B$.`, equation: [tex`a = \frac{d\,v^2}{2B}`, tex`B = \frac{m}{C_D\,A}`], result: tex`A heavy, narrow capsule has a large $B$ and brakes deeper in the air.` },
    { title: "Follow the path", explanation: "Four numbers describe the flight: distance from the Earth’s centre, angle along the ground, speed and path angle. A fourth-order Runge-Kutta method advances them in steps of half a second.", equation: [tex`\frac{\dd v}{\dd t} = -a - g\sin\gamma`, tex`v\,\frac{\dd\gamma}{\dd t} = \frac{L}{D}\,a + \left(\frac{v^2}{r} - g\right)\cos\gamma`], result: "The flight ends at 10 km, or when the capsule climbs back above 125 km." },
    { title: "Find the load", explanation: "A passenger feels drag and lift together, but not gravity. Far from skipping, the simple formula of Allen and Eggers gives nearly the same peak. It does not contain the mass at all.", equation: [tex`\text{peak} \approx \frac{v^2\sin\gamma}{2\,\mathrm{e}\,H\,g_0}`], result: "The page compares the full calculation with this rule in its tests." },
    { title: "Find the heating", explanation: tex`The first term is the hot air that touches the nose. A larger nose radius $r$ makes it smaller. Above 9 km/s the second term counts the light of the glowing air, and there a large nose makes it worse.`, equation: [tex`q = k\,\sqrt{\frac{d}{r}}\;v^3 + C\,r^a\,d^{1.22}\,f(v)`], result: "Heating peaks before the load does, because it depends more on speed." },
    { title: "Search for the safe angles", explanation: "The page flies 59 angles. Then it narrows down the angle where the capsule no longer skips out, and the angle where the load reaches your limit. With steering, the shallow edge is flown with the lift down and the steep edge with the lift up.", result: "The width between both edges is the entry corridor." },
  ],
  symbols: [
    { symbol: tex`$v$, $\gamma$`, meaning: "Speed through the air, and path angle against the horizon" },
    { symbol: tex`$d$, $p$, $T$`, meaning: "Density (kg/m³), pressure (Pa) and temperature (K) of the air" },
    { symbol: tex`$B$`, meaning: "Mass per drag area (kg/m²)" },
    { symbol: tex`$L/D$`, meaning: "Lift over drag" },
    { symbol: tex`$r$`, meaning: "Distance from the Earth’s centre, or nose radius in the heating formula" },
    { symbol: tex`$H$`, meaning: tex`Height in which the air gets $\mathrm{e}$ times thinner, 7.1 km here` },
    { symbol: tex`$k$, $C$, $a$, $f$`, meaning: "Constants and table of the two heating formulas" },
  ],
  sources: [
    ["U.S. Standard Atmosphere 1976, tables by Public Domain Aeronautical Software", "https://www.pdas.com/bigtables.html"],
    ["Allen and Eggers, A study of the motion and aerodynamic heating of ballistic missiles entering the Earth’s atmosphere, NACA Report 1381 (1958)", "https://ntrs.nasa.gov/citations/19930091020"],
    ["Tauber and Sutton, Stagnation-point radiative heating relations for Earth and Mars entries (1991)", "https://ntrs.nasa.gov/citations/19910048758"],
    ["Both heating formulas with their table, as used for Hayabusa2 (2026)", "https://arxiv.org/abs/2611.16291"],
    ["Desai and Qualls, Stardust entry reconstruction, AIAA 2008-1198: entry speed, angle and 32.9 g measured in flight, used as a test", "https://ntrs.nasa.gov/citations/20080008567"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/atmospheric-entry" guide={guide}><AtmosphericEntryLab /></LabPage>;
}
