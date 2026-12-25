import { LabPage, type LabGuide } from "@/components/lab-page";
import { SatellitePassesLab } from "@/components/labs/satellite-passes";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/ground-tracks");

const guide: LabGuide = {
  lead: "Find when a satellite rises above your horizon, and whether it is bright against a dark sky at that moment.",
  intro: "Three questions, one after the other: where is the satellite, where is your place on the turning Earth, and where is the Sun.",
  steps: [
    { title: "Read the public orbit data", explanation: "CelesTrak publishes six orbit numbers and a drag term for every catalogued satellite. They only make sense together with the SGP4 model that produced them.", equation: "n, e, i, Ω, ω, M, B* at an epoch", result: "A description of the orbit that is hours old, not years." },
    { title: "Move the satellite with SGP4", explanation: "SGP4 adds the slow turning of the orbit caused by the Earth’s bulge, the shrinking caused by air drag, and small wobbles within each lap.", equation: "[r, v]TEME = SGP4(elements, t)", result: "Position to a few kilometres on the day of the data. The error grows by some kilometres a day." },
    { title: "Turn the Earth", explanation: "The Earth’s turning angle, sidereal time, converts the position to axes fixed to the ground. That also gives the line on the map.", equation: "rEarth-fixed = Rz(GMST) rTEME", result: "The point on the ground below the satellite. Each lap it lands further west." },
    { title: "Look from your place", explanation: "Subtract your own position and split the difference into east, north and up.", equation: "elevation = atan2(up, √(east² + north²))\nazimuth = atan2(east, north)", result: "Which way to look, how high, and how far away it is." },
    { title: "Check the light", explanation: "You can see it when the satellite is in sunlight and your sky is dark. The Sun must be at least 6° below your horizon, and the satellite outside the Earth’s shadow cone.", equation: "Sun elevation ≤ −6°  and  visible part of the Sun > ½", result: "Visible passes happen mostly after dusk and before dawn." },
  ],
  symbols: [
    { symbol: "TEME", meaning: "Axes used by SGP4: true equator, mean equinox of date" },
    { symbol: "GMST", meaning: "Greenwich mean sidereal time, the Earth’s turning angle" },
    { symbol: "B*", meaning: "Drag term of the public data (1/Earth radii)" },
    { symbol: "Elevation, azimuth", meaning: "Height above the horizon, and direction from north through east (deg)" },
  ],
  sources: [
    ["CelesTrak orbit data", "https://celestrak.org/NORAD/documentation/gp-data-formats.php"],
    ["Revisiting Spacetrack Report #3 (AIAA 2006-6753)", "https://celestrak.org/publications/AIAA/2006-6753/"],
    ["JPL Horizons, used to check the angles", "https://ssd.jpl.nasa.gov/horizons/"],
    ["ERFA Earth rotation", "https://github.com/liberfa/erfa"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/ground-tracks" guide={guide}><SatellitePassesLab /></LabPage>;
}
