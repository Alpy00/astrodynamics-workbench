import { LabPage, type LabGuide } from "@/components/lab-page";
import { OrbitGallery } from "@/components/labs/orbit-gallery";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/orbit-gallery");

const guide: LabGuide = {
  lead: "Orbits near the Earth use point-mass gravity plus the Earth’s equatorial bulge (J₂). Orbits near the Moon add the Earth’s gravity. The five orbits that belong to neither world alone are periodic solutions of the circular restricted three-body problem.",
  intro: "A special orbit is one where a slow disturbance cancels, or is put to work. The steps show which condition fixes each family.",
  steps: [
    { title: "Let the bulge turn the orbit", explanation: "The Earth is 21 km wider at the equator. Averaged over a lap, that extra mass turns the orbital plane and slides the lowest point along the orbit.", equation: "Ω̇ = −(3/2) J₂ n (R/p)² cos i\nω̇ = (3/4) J₂ n (R/p)² (5 cos²i − 1)", result: "Two drift rates in radians per second, shown as degrees over a year." },
    { title: "Keep pace with the Sun", explanation: "A Sun-synchronous orbit asks the plane to turn once per year. The equation above then gives one inclination for each size, slightly more than 90°.", equation: "Ω̇ = 2π / 365.2422 days", result: "About 98° for the usual heights." },
    { title: "Freeze the lowest point", explanation: "The drift of the lowest point vanishes where the bracket is zero. That angle depends on nothing else, which is why Molniya and Tundra share it.", equation: "5 cos²i = 1  →  i = 63.43°", result: "A high point that stays over the north." },
    { title: "Close the path on the ground", explanation: "For orbits that repeat every day, the size is solved so that the orbit’s phase and the Earth’s spin line up again, with the drift included.", equation: "k (M + ω) laps = 1 turn of the Earth relative to the node", result: "The exact size of the navigation, geostationary, Molniya, Tundra and quasi-zenith orbits." },
    { title: "Balance the Earth’s pull at the Moon", explanation: "High lunar orbits are stretched and squeezed by the Earth. With the low point at 90° and a matching inclination, the averaged change of shape is zero. The page integrates that orbit and a twin turned by 45°.", equation: "r̈ = −μ_M r/r³ + μ_E [(r_E − r)/|r_E − r|³ − r_E/r_E³]", result: "Lowest height over 120 days for both." },
    { title: "Solve for closed paths between two worlds", explanation: "In the frame that turns with the Earth and the Moon, a guess is corrected with the state-transition matrix until the path returns to where it began.", equation: "ẍ − 2ẏ = ∂U/∂x,  ÿ + 2ẋ = ∂U/∂y,  z̈ = ∂U/∂z\nδx₀ = −(Φ − I)⁻¹ (x(T) − x₀)", result: "Halo, distant retrograde, figure-of-eight and triangle orbits." },
    { title: "Measure how touchy it is", explanation: "The transition matrix over one lap tells how small errors grow. Its largest eigenvalue is the growth factor per lap.", equation: "growth = max |eig Φ(T, 0)|", result: "1 means calm. Hundreds mean constant corrections." },
  ],
  symbols: [
    { symbol: "Ω, ω, i", meaning: "Node direction, place of the lowest point, inclination" }, { symbol: "n, p", meaning: "Mean motion (rad/s) and semi-latus rectum (km)" },
    { symbol: "J₂, R", meaning: "Earth’s bulge coefficient and equatorial radius (6378.137 km)" }, { symbol: "μ_E, μ_M", meaning: "Gravitational parameters of the Earth and the Moon (km³/s²)" },
    { symbol: "U", meaning: "Combined potential of gravity and rotation" }, { symbol: "Φ", meaning: "State-transition matrix" },
  ],
  limits: [
    "The yearly drift uses averaged first-order J₂ rates. Drag, sunlight pressure and higher gravity terms are left out.",
    "The Moon moves on a circle of 384,400 km in the gallery. The real distance varies by about 6% either way.",
    "Real satellites burn fuel to hold these orbits. The gallery shows the path before any correction.",
  ],
  sources: [
    ["ESA, types of orbits", "https://www.esa.int/Enabling_Support/Space_Transportation/Types_of_orbits"],
    ["JPL three-body periodic orbits", "https://ssd.jpl.nasa.gov/tools/periodic_orbits.html"],
    ["Ely (2005), frozen lunar orbits", "https://doi.org/10.1007/BF03546355"],
    ["MIT, gravitational perturbations", "https://ocw.mit.edu/courses/16-346-astrodynamics-fall-2008/resources/lec_30/"],
    ["Natural Earth coastlines", "https://www.naturalearthdata.com/about/terms-of-use/"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/orbit-gallery" guide={guide}><OrbitGallery /></LabPage>;
}
