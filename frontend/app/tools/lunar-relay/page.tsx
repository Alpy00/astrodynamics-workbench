import { Suspense } from "react";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { LunarRelayLab } from "@/components/labs/lunar-relay";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/lunar-relay");

const guide: LabGuide = {
  lead: "Follow every relay for up to a month, intersect the contact times of both legs, and repeat the result for every combination of working relays.",
  intro: "A message passes when one relay sees the team and a station at the same moment. The page finds these moments for each relay, joins them, and gives every silence one cause.",
  steps: [
    { title: "Move the relays", explanation: "Each relay starts on the ellipse you describe. From then on the Moon pulls as a point, and so does the Earth, which slowly reshapes the orbit.", equation: "r″ = −μ r/r³ + μ_E [ (s − r)/|s − r|³ − s/s³ ]", result: "Positions around the Moon, integrated with an eighth-order method." },
    { title: "First leg: team to relay", explanation: "The relay must stand higher than the team’s lowest angle. With the radio check it must also be close enough: four times the data speed halves the reach.", equation: "elevation ≥ lowest angle\nEIRP − 20 log(4πd/λ) + G/T − k − 10 log R ≥ Eb/N₀ + margin", result: "Windows T for each relay, solved to 0.005 s." },
    { title: "Second leg: relay to Earth", explanation: "The line to the station must pass beside the Moon, and the relay must stand high enough in the station’s sky. One station is enough.", equation: "angle(Earth, Moon’s centre) ≥ asin(R/r)\nE = ⋃ over stations (clear ∩ risen)", result: "Windows E for each relay." },
    { title: "Join both legs", explanation: "A relay counts only while its own two windows overlap. If one relay sees only the team and another only the Earth, nothing gets through, because relays do not talk to each other.", equation: "service = ⋃ over relays (Tᵢ ∩ Eᵢ)", result: "Contact time and the longest silence. Two relays at once count once." },
    { title: "Name the cause", explanation: "Each silent moment is checked along the path: is a relay up, is it close enough, is it clear of the Moon, does a station see it? The first “no” is the cause.", equation: "silence = no relay + too far + behind the Moon + no station", result: "Four parts that add up to all of the silence." },
    { title: "Break something", explanation: "The same sum is repeated for every combination of working relays, and with each station closed. The least contact and the longest silence can come from different breakdowns, so both are searched on their own.", equation: "worst service = min over i (service without relay i)", result: "What is left after one breakdown." },
  ],
  symbols: [
    { symbol: "r, s", meaning: "Position of the relay and of the Earth, seen from the Moon’s centre (km)" },
    { symbol: "μ, μ_E", meaning: "Gravitational parameters of the Moon and the Earth (km³/s²)" },
    { symbol: "R", meaning: "Radius of the Moon, 1737.4 km. In the radio equation, the data speed (bit/s)" },
    { symbol: "d, λ", meaning: "Distance from the team to the relay, and the wavelength (m)" },
    { symbol: "EIRP, G/T", meaning: "Power sent toward the relay (dBW), and how well it hears (dB/K)" },
    { symbol: "Tᵢ, Eᵢ", meaning: "Times in which relay i sees the team, and reaches a station" },
  ],
  sources: [
    ["SSTL, Lunar Pathfinder Service Guide V004: orbit, radio and coverage", "https://www.sstl.co.uk/getmedia/edaaa697-405c-458d-8394-97f83130d54a/Lunar-Pathfinder-Service-Guide-V2-2.pdf"],
    ["Ely, Stable constellations of frozen elliptical inclined lunar orbits (2005)", "https://doi.org/10.1007/BF03546355"],
    ["Moon orientation, IAU WGCCRE 2009 report", "https://doi.org/10.1007/s10569-010-9320-4"],
    ["ERFA Earth rotation", "https://github.com/liberfa/erfa"],
    ["NASA CGI Moon Kit: colour map from Lunar Reconnaissance Orbiter", "https://svs.gsfc.nasa.gov/4720"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/lunar-relay" guide={guide}><Suspense fallback={<p role="status">Loading the relays…</p>}><LunarRelayLab /></Suspense></LabPage>;
}
