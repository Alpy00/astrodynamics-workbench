import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarTransferLab } from "@/components/labs/lunar-transfer";

export const metadata: Metadata = { title: "Earth–Moon transfers", description: "Design a fast direct transfer and a low-energy ballistic transfer to the same lunar orbit, then compare their burns, flight times and sensitivity." };

const guide: LabGuide = {
  title: "Earth–Moon transfers",
  lead: "Design a fast direct transfer and a low-energy ballistic transfer to the same lunar orbit, then compare their burns, flight times and sensitivity.",
  intro: "Both routes start with the same burn from a low parking orbit and end with a braking burn into a circular lunar orbit. The direct route takes a few days. The low-energy route goes about four times farther than the Moon, lets the Sun’s pull reshape the orbit, and returns months later moving almost with the Moon.",
  steps: [
    { title: "Write down the forces", explanation: "Work around Earth’s centre. The Moon and the Sun pull on the spacecraft and on Earth itself, so each adds the difference between the two. Their positions come from the ephemeris at every instant.", equation: "r̈ = −μ⊕ r/r³ + Σ μb (db/db³ − rb/rb³)\ndb = rb − r,  b = Moon, Sun", result: "A four-body model with the real Moon and Sun." },
    { title: "Leave the parking orbit", explanation: "The trans-lunar injection (TLI) burn adds speed along the circular parking orbit, so the departure point becomes perigee. Three numbers fix the departure: the parking orbit’s node, the burn point along it and the speed after the burn.", equation: "v_c = √(μ⊕/r₀),  Δv_TLI = v₀ − v_c\nC3 = v₀² − 2μ⊕/r₀", result: "x = (Ω, u, v₀) with the date and inclination held fixed." },
    { title: "Survey many departures", explanation: "Fly a grid of thousands of departures, each with its own adaptive step size. When a path comes within 40,000 km of the Moon, read its Moon-centred conic: where its perilune would be and how fast it would pass.", equation: "E = v²/2 − μ☾/r\nr_p = a(1 − e),  v_p = √(2(E + μ☾/r_target))", result: "A short list of promising departures." },
    { title: "Correct with Newton’s method", explanation: "Move the departure until perilune has the right altitude and inclination and, for the direct route, the right time. Neighbouring trajectories integrated with shared steps give the Jacobian. The low-energy route has one condition fewer than unknowns, so the smallest change is taken.", equation: "F(x) = [r_p − r*, i − i*, t_p − T]\nΔx = −J⁺ F,  J = ∂F/∂x", result: "Perilune within 50 m and 0.001°." },
    { title: "See why the long route is cheap", explanation: "At about 1.5 million km the Sun’s tide is as strong as Earth’s own pull. In the right quarter of the Sun–Earth frame it adds angular momentum, raising perigee from Earth up to the Moon’s orbit. The spacecraft then meets the Moon slowly and can even arrive already bound to it: ballistic capture.", equation: "a_tide ≈ (μ☉/d☉³)(3(r·ŝ)ŝ − r)\nat r = 1.5×10⁶ km: ≈ μ⊕/r²", result: "A slower arrival, so a smaller braking burn." },
    { title: "Brake into lunar orbit", explanation: "At perilune the lunar orbit insertion (LOI) burn slows the spacecraft to circular speed. The rocket equation turns that burn into propellant.", equation: "Δv_LOI = v_p − √(μ☾/r_p)\nm_prop = m₀(1 − e^(−Δv/(Isp g₀)))", result: "The propellant each route needs." },
  ],
  symbols: [
    { symbol: "μ⊕, μ☾, μ☉", meaning: "Gravitational parameters of Earth, Moon and Sun" },
    { symbol: "Ω, u, v₀", meaning: "Parking-orbit node, burn point and TLI speed" },
    { symbol: "C3", meaning: "Departure energy, twice the orbital energy" },
    { symbol: "r_p, v_p", meaning: "Perilune radius and speed" },
    { symbol: "J⁺", meaning: "Pseudo-inverse of the Jacobian" },
    { symbol: "Isp, g₀", meaning: "Specific impulse and standard gravity" },
  ],
  sources: [
    ["Parker & Anderson, Low-Energy Lunar Trajectory Design (2014)", "https://doi.org/10.1002/9781118855065"],
    ["Belbruno & Miller, Sun-perturbed Earth-to-Moon transfers with ballistic capture (1993)", "https://doi.org/10.2514/3.21079"],
    ["Low-energy transfer", "https://en.wikipedia.org/wiki/Low-energy_transfer"],
    ["Trans-lunar injection", "https://en.wikipedia.org/wiki/Trans-lunar_injection"],
    ["Ballistic capture", "https://en.wikipedia.org/wiki/Ballistic_capture"],
  ],
};

export default function Page() {
  return <LabPage guide={guide}><LunarTransferLab /></LabPage>;
}
