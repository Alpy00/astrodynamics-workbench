import { LabPage, type LabGuide } from "@/components/lab-page";
import { GravityAssistLab } from "@/components/labs/gravity-assist";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/gravity-assist");

const guide: LabGuide = {
  lead: "Fly from Earth to Mars by way of Venus. Search every launch date in a window and see when the detour is worth it. Venus moves around the Sun, so a bend that keeps the speed relative to Venus still changes the speed around the Sun. The energy comes from Venus’s own motion.",
  intro: "Each leg is a Lambert arc around the Sun. The flyby joins them, and the cheapest valid pair wins.",
  steps: [
    { title: "Solve two Lambert arcs", explanation: "For each set of dates, find the orbit that links Earth to Venus and Venus to Mars in the chosen flight times. The planet positions come from the ephemeris.", equation: [tex`(\bm{r}_1,\ \bm{r}_2,\ \Delta t) \to (\bm{v}_1,\ \bm{v}_2)`], result: "Departure and arrival velocities for both legs." },
    { title: "Move into Venus’s frame", explanation: "Subtract Venus’s velocity from the spacecraft’s. The result is the speed at which it approaches and leaves the planet.", equation: [tex`\bm{v}_\infty = \bm{v}_{\text{spacecraft}} - \bm{v}_{\text{Venus}}`], result: "Two velocity vectors, in and out." },
    { title: "Bend the path", explanation: "A closer pass bends the path more. Find the single closest-approach distance that turns the incoming direction into the outgoing one.", equation: [tex`\delta = \arcsin\frac{1}{1 + r_p\,v_{\infty,\text{in}}^2/\mu} + \arcsin\frac{1}{1 + r_p\,v_{\infty,\text{out}}^2/\mu}`], result: "The flyby altitude. Dates that would need a pass below your limit are rejected." },
    { title: "Match the speeds", explanation: "Gravity alone cannot change the speed relative to Venus. If the two speeds differ, a small burn at the closest point makes up the difference.", equation: [tex`\Delta v = \left|\sqrt{v_{\infty,\text{out}}^2 + \frac{2\mu}{r_p}} - \sqrt{v_{\infty,\text{in}}^2 + \frac{2\mu}{r_p}}\right|`], result: "The burn needed at Venus, often close to zero on good dates." },
    { title: "Add up the whole trip", explanation: "Add the burn that leaves a 300 km Earth orbit and the burn that enters a 400 km Mars orbit. Then refine the best grid point to whole days.", equation: [tex`\Delta v_{\text{total}} = \Delta v_{\text{Earth}} + \Delta v_{\text{Venus}} + \Delta v_{\text{Mars}}`], result: "The cheapest route through Venus and the cheapest direct flight, each on its own best date in the window." },
  ],
  symbols: [
    { symbol: tex`$v_\infty$`, meaning: "Speed relative to a planet, far from it (km/s)" },
    { symbol: tex`$C_3$`, meaning: tex`Launch energy, the square of departure $v_\infty$ (km²/s²)` },
    { symbol: tex`$r_p$`, meaning: "Distance from Venus’s centre at closest approach (km)" },
    { symbol: tex`$\delta$`, meaning: "Angle the flyby turns the path through" },
    { symbol: tex`$\mu$`, meaning: "Gravitational parameter of Venus (km³/s²)" },
  ],
  sources: [
    ["NASA gravity-assist primer", "https://science.nasa.gov/learn/basics-of-space-flight/chapter4-1/"],
    ["Izzo’s Lambert solver", "https://arxiv.org/abs/1403.2705"],
    ["Astropy ephemerides", "https://docs.astropy.org/en/stable/coordinates/solarsystem.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/gravity-assist" guide={guide}><GravityAssistLab /></LabPage>;
}
