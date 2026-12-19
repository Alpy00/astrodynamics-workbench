import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarLandingLab } from "@/components/labs/lunar-landing";

export const metadata: Metadata = { title: "Lunar landing", description: "Fly a powered descent from lunar orbit to the surface, see what a wrong altitude estimate does, and check the Sun and Earth from the landing site." };

const guide: LabGuide = {
  title: "Lunar landing",
  lead: "Fly a powered descent from lunar orbit to the surface, see what a wrong altitude estimate does, and check the Sun and Earth from the landing site.",
  intro: "A lander in a 100 km orbit moves at about 1.6 km/s. To land, it lowers its orbit, then fires its engine for several minutes to cancel that speed while gravity pulls it down. The guidance recalculates the burn every step, so it always knows where it is going. It only knows where it is from its own estimate, though.",
  steps: [
    { title: "Lower the orbit", explanation: "A short retrograde burn turns the circular orbit into an ellipse whose lowest point, perilune, is 15 km above the surface. Half an orbit later the lander is there, moving fastest.", equation: "Δv_DOI = √(μ/r₀) − √(μ(2/r₀ − 1/a))\na = (r₀ + r_p)/2", result: "About 20 m/s for 100 km → 15 km." },
    { title: "Choose where to stop", explanation: "The braking phase ends at a gate above the landing site: 100 m high, moving straight down at touchdown speed. The guidance law flies there with the smallest total acceleration, recomputed every 1–4 s.", equation: "a = 6(r_f − r − v t_go)/t_go² − 2(v_f − v)/t_go\nthrust = a − g", result: "A thrust direction and size at every step." },
    { title: "Respect the engine", explanation: "Real engines have a maximum thrust and a minimum throttle. The lab searches over braking times and landing distances and keeps the trajectory that reaches the gate with the least propellant while staying within those limits.", equation: "T_min ≤ |m(a − g)| ≤ T_max", result: "Full throttle at first, then throttling down." },
    { title: "Pay for gravity", explanation: "Cancelling the orbital speed alone would need about 1.7 km/s. The engine also holds the lander up the whole time, which adds gravity losses. The last 100 m are flown straight down at constant speed with thrust equal to weight.", equation: "Δv_terminal = g h_gate / v_td\nm_prop = m₀(1 − e^(−Δv/(Isp g₀)))", result: "About 1.9–2.1 km/s in total." },
    { title: "Trust the altimeter?", explanation: "Give the guidance a wrong altitude. If it thinks it is lower than it is, it reaches “zero” in the air, keeps descending slowly until the propellant runs out, and falls. If it thinks it is higher, it meets the ground before it has stopped.", equation: "free fall: v = √(v_td² + 2 g h)", result: "The touchdown speed for each altitude error." },
    { title: "Check sunlight and Earth", explanation: "Turn the Moon with the IAU orientation model and look from the site at the Sun and Earth. A lunar day lasts about 29.5 Earth days, so a solar-powered lander has at most about two weeks of light.", equation: "elevation = asin(û · (r_target − r_site)/|r_target − r_site|)", result: "Time to sunset and whether Earth is above the horizon." },
  ],
  symbols: [
    { symbol: "μ", meaning: "Moon’s gravitational parameter, 4902.8 km³/s²" },
    { symbol: "r₀, r_p", meaning: "Orbit radius and descent perilune radius" },
    { symbol: "t_go", meaning: "Time left until the gate" },
    { symbol: "r_f, v_f", meaning: "Gate position and velocity" },
    { symbol: "g", meaning: "Lunar gravity, 1.62 m/s² at the surface" },
    { symbol: "v_td", meaning: "Touchdown speed" },
  ],
  sources: [
    ["D’Souza, An optimal guidance law for planetary landing (AIAA 1997)", "https://doi.org/10.2514/6.1997-3709"],
    ["Wilhite et al., Lunar module descent mission design (AIAA 2008-6939)", "https://www.ssdl1.gatech.edu/sites/default/files/ssdl-files/papers/conferencePapers/AIAA-2008-6939.pdf"],
    ["Apollo 11 Lunar Surface Journal: the landing", "https://www.nasa.gov/history/alsj/a11/a11.landing.html"],
    ["ispace: HAKUTO-R Mission 1 landing analysis (May 2023)", "https://www.japantimes.co.jp/news/2023/05/27/business/ispace-failure-altitude-miscalculation"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><LunarLandingLab /></LabPage>;
}
