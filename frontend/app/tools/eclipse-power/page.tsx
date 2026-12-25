import { LabPage, type LabGuide } from "@/components/lab-page";
import { EclipsePowerLab } from "@/components/labs/eclipse-power";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/eclipse-power");

const guide: LabGuide = {
  lead: "A satellite loses the Sun on almost every low orbit. Find each eclipse and check that the battery lasts until sunrise.",
  intro: "Geometry says when the Sun is visible. An energy balance then follows the battery through light and dark.",
  steps: [
    { title: "Locate the Sun", explanation: "Compute the direction and distance of the Sun at each moment, in the same axes as the orbit.", result: "A Sun vector for every sample." },
    { title: "Compare two discs", explanation: "Seen from the satellite, Earth and the Sun are two discs. When they overlap, part of the Sun is hidden. When Earth covers it completely, the satellite is in full shadow.", equation: "θ_Sun = asin(R_Sun/d_Sun)\nθ_Earth = asin(R_Earth/r)", result: "The visible fraction of the Sun, from 0 to 1." },
    { title: "Generate power", explanation: "Sunlight, array area and efficiency set the power. Panels that follow the Sun always face it. Fixed ones lose power with the angle.", equation: "P = S A η f cos α", result: "Solar power at each moment." },
    { title: "Follow the battery", explanation: "Extra power charges the battery, with some loss. A shortfall drains it. Charge stays between empty and full.", equation: "dE/dt = η_c (P − P_load) when charging", result: "Lowest charge and any energy the load did not get." },
    { title: "Size the panels and the battery", explanation: "Scale the panels until the energy stored in sunlight equals the energy used in the dark. The battery then covers the deepest dip without going below the chosen limit.", equation: "∮ (η_c P⁺ − P⁻) dt = 0\nE_battery = deepest dip / allowed depth", result: "The smallest sizes that work on this date, without margin." },
    { title: "Look at a whole year", explanation: "Earth’s bulge slowly turns the orbit, so the Sun angle keeps changing. High angles can mean weeks without any eclipse.", equation: "sin β = ŝ · ĥ", result: "The seasons with the longest eclipses." },
  ],
  symbols: [
    { symbol: "β", meaning: "Angle between the Sun and the orbit plane" },
    { symbol: "f", meaning: "Visible fraction of the Sun" },
    { symbol: "S", meaning: "Solar flux at the satellite’s distance from the Sun (W/m²)" },
    { symbol: "η, η_c", meaning: "Array and charging efficiency" },
    { symbol: "α", meaning: "Angle between the panel and the Sun" },
    { symbol: "ŝ, ĥ", meaning: "Directions to the Sun and normal to the orbit" },
  ],
  sources: [
    ["NASA small spacecraft power", "https://www.nasa.gov/smallsat-institute/sst-soa/power-subsystems/"],
    ["Astropy Sun position", "https://docs.astropy.org/en/stable/coordinates/solarsystem.html"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/eclipse-power" guide={guide}><EclipsePowerLab /></LabPage>;
}
