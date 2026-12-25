import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarAscentLab } from "@/components/labs/lunar-ascent";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/lunar-ascent");

const guide: LabGuide = {
  lead: "Fly from any point on the Moon’s surface to a circular orbit: launch direction, steering, engine time, propellant and the right launch day.",
  intro: "Geometry decides the plane of the orbit. A numerical search then finds the steering that ends in that plane at the right height and speed. The method follows NASA’s report on the Apollo ascent, and its planned Apollo 11 numbers serve as a test.",
  steps: [
    { title: "Choose the launch direction", explanation: "The orbit plane must contain the launch site and the Moon’s centre. The latitude of the site is the smallest tilt that can be reached directly.", equation: "sin(azimuth) = cos(i) / cos(latitude)\nneeds i ≥ |latitude|", result: "The compass direction at lift-off." },
    { title: "Rise, then tip over", explanation: "After a short vertical rise the thrust direction follows a linear-tangent law. It is the exact optimum over a flat body with constant gravity, and very close to it here.", equation: "tan θ(t) = a + b t\ntan ψ(t) = c + d t", result: "Pitch θ and yaw ψ for every moment." },
    { title: "Solve for the end of the burn", explanation: "Newton’s method adjusts a, b, c, d and the burn time until five conditions hold: height, distance from the plane, and the three parts of the speed.", equation: "r(T) = r_ins,  r · n = 0\nv_r = 0,  v_n = 0,  v_t = √(μ(2/r_ins − 1/a))", result: "The engine stops in an oval orbit that touches the target height." },
    { title: "Add up the losses", explanation: "The engine’s total speed change is larger than the speed gained. The difference is the time spent fighting gravity and pushing at an angle to the flight.", equation: "Δv = I_sp g₀ ln(m₀/m)\n= gained + ∫ g sin γ dt + ∫ (F/m)(1 − cos α) dt", result: "A check of the whole integration, and a hint of what to improve." },
    { title: "Make the orbit round", explanation: "Half a lap later the ship is at the target height, but too slow to stay there. A short burn fixes that.", equation: "Δv = √(μ/r) − √(μ(2/r − 1/a))", result: "A circular orbit." },
    { title: "Turn the orbit, or wait", explanation: "If the target plane does not contain the site, the orbit must be turned where the planes cross. The angle is the site’s distance from the plane. It changes as the Moon turns 13.2° per day, so waiting can bring it to zero.", equation: "sin β(t) = ŝ(t) · n_target\nΔv = 2 v sin(β/2)", result: "The price of not waiting, and the launch days." },
  ],
  symbols: [
    { symbol: "i", meaning: "Tilt of the orbit against the Moon’s equator (deg)" },
    { symbol: "μ", meaning: "The Moon’s gravitational parameter, 4902.800066 km³/s²" },
    { symbol: "r_ins, a", meaning: "Radius at engine cut-off and half the long axis of the oval orbit (km)" },
    { symbol: "γ, α", meaning: "Climb angle, and angle between thrust and flight direction" },
    { symbol: "β", meaning: "Angle between the launch site and the target plane (deg)" },
    { symbol: "F, m, I_sp", meaning: "Thrust (N), mass (kg), specific impulse (s)" },
  ],
  sources: [
    ["Bennett, Mission Planning for Lunar Module Descent and Ascent, NASA TN D-6846 (1972)", "https://ntrs.nasa.gov/citations/19720018205"],
    ["Apollo Lunar Module: ascent engine and masses", "https://en.wikipedia.org/wiki/Apollo_Lunar_Module"],
    ["NASA CGI Moon Kit: colour map from Lunar Reconnaissance Orbiter", "https://svs.gsfc.nasa.gov/4720"],
    ["Moon orientation, IAU WGCCRE 2009 report", "https://doi.org/10.1007/s10569-010-9320-4"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/lunar-ascent" guide={guide}><LunarAscentLab /></LabPage>;
}
