import { LabPage, type LabGuide } from "@/components/lab-page";
import { GroundNetworkLab } from "@/components/labs/ground-network";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/ground-stations");

const guide: LabGuide = {
  lead: "Find every pass over every station, join them into one timeline, and measure what is left over.",
  intro: "Each station has its own list of contact windows. A network is the union of these lists. Its longest gap decides how long you may have to wait.",
  steps: [
    { title: "Move the satellite", explanation: "A two-body orbit gives the position at any moment. The Earth’s rotation then turns it into axes fixed to the ground.", equation: "r′(t) = R(t) r(t)", result: "Where the satellite stands above the turning Earth." },
    { title: "Find each pass", explanation: "The satellite is in contact while it stands higher than the lowest useful angle. The search steps through time in at most 20 s, refines the highest point of each pass and then solves for the exact rise and set.", equation: "elevation(t) = lowest angle", result: "A list of windows for each station, to 0.01 s." },
    { title: "Join the windows", explanation: "Windows that overlap or touch become one. A minute that two stations see at once is still one minute.", equation: "W = W₁ ∪ W₂ ∪ … ∪ Wₙ\navailability = |W| / T", result: "The contact time of the whole network." },
    { title: "Measure the silence", explanation: "Everything outside the joined windows is silence, including the pieces before the first and after the last contact.", equation: "longest silence = max(startᵢ₊₁ − endᵢ)", result: "The longest wait, and when it happens." },
    { title: "Try every other place", explanation: "The map adds one imaginary station to each 5° cell and repeats the search with 30 s samples. The result for a place you choose is then calculated exactly.", equation: "gap(place) = longest silence of W ∪ W(place)", result: "Where one more station helps most." },
  ],
  symbols: [
    { symbol: "T", meaning: "Length of the study (s)" },
    { symbol: "Wᵢ", meaning: "Contact windows of station i" },
    { symbol: "|W|", meaning: "Total length of the windows (s)" },
    { symbol: "Elevation", meaning: "Height of the satellite above the horizon (deg)" },
    { symbol: "r, r′", meaning: "Position in space, and in axes that turn with the Earth (km)" },
    { symbol: "R(t)", meaning: "Earth rotation, IAU 2006/2000A" },
  ],
  sources: [
    ["ERFA Earth rotation", "https://github.com/liberfa/erfa"],
    ["NASA Near Space Network", "https://www.nasa.gov/communicating-with-missions/nsn/"],
    ["NASA Small Spacecraft State of the Art: Ground Data Systems", "https://www.nasa.gov/smallsat-institute/sst-soa/ground-data-systems-and-mission-operations/"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/ground-stations" guide={guide}><GroundNetworkLab /></LabPage>;
}
