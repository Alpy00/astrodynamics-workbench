import { LabPage, type LabGuide } from "@/components/lab-page";
import { SunEarthMoonLab } from "@/components/labs/sun-earth-moon";
import { moduleMetadata } from "@/lib/labs";
import { tex } from "@/lib/tex";

export const metadata = moduleMetadata("/tools/sun-earth-moon");

const guide: LabGuide = {
  lead: "See where the Earth and the Moon are right now, or on any date between 1972 and 2099, with their true orientation and sunlight.",
  intro: "Every frame starts from a planetary ephemeris: tables of where the Sun, Earth and Moon are at any instant. Rotation models then turn each globe to face the right way, and the Sun’s direction lights it.",
  steps: [
    { title: "Convert the clock", explanation: "Civil time (UTC) has leap seconds and follows Earth’s uneven spin. Orbits are computed in Barycentric Dynamical Time (TDB), which ticks evenly.", equation: [tex`\text{TDB} = \text{UTC} + \text{leap seconds} + 32.184\ \text{s} + \text{periodic terms}\ (\le 1.7\ \text{ms})`], result: "The instant at which the ephemeris is read." },
    { title: "Find the positions", explanation: "Read Earth, Moon and Sun positions relative to the solar-system barycentre, then subtract to get the Moon and Sun as seen from Earth, and Earth as seen from the Sun.", equation: [tex`\bm{r}_{\text{Moon, geo}} = \bm{r}_{\text{Moon}} - \bm{r}_{\text{Earth}}`, tex`\bm{r}_{\text{Earth, helio}} = \bm{r}_{\text{Earth}} - \bm{r}_{\text{Sun}}`], result: "Positions in kilometres along the ICRS axes." },
    { title: "Tilt to the ecliptic", explanation: "Turn the axes about the March-equinox direction by the obliquity, so the plane of Earth’s orbit becomes the reference plane.", equation: [tex`\bm{r}_{\text{ecl}} = \mathbf{R}_1(\varepsilon_0)\,\bm{r}_{\text{ICRS}}`, tex`\varepsilon_0 = 84\,381.406'' = 23.4393^\circ`], result: "Earth’s orbit lies flat and its spin axis leans 23.4°." },
    { title: "Turn the Earth", explanation: "Precession and nutation move the pole; the Earth rotation angle spins the globe once a sidereal day.", equation: [tex`\bm{r}_{\text{ecl}} = \mathbf{R}_1(\varepsilon_0)\,\mathbf{C2I}^{\T}(t)\,\mathbf{R}_3(-\theta)\,\bm{r}_{\text{body}}`, tex`\theta = 2\pi\,(0.7790572732640 + 1.00273781191135448\,D_{\text{UT1}})`], result: "The day side, night side and sub-solar point." },
    { title: "Turn the Moon", explanation: "The IAU model gives the Moon’s pole and prime meridian, including the periodic terms behind libration.", equation: [tex`\alpha_0,\ \delta_0,\ W = f(d,\ T)\allowbreak\ \ \text{from 13 lunar arguments}\allowbreak\ E_1 \dots E_{13}`, tex`\bm{r}_{\text{ICRF}} = \mathbf{R}_3(-90^\circ - \alpha_0)\,\mathbf{R}_1(-90^\circ + \delta_0)\,\mathbf{R}_3(-W)\,\bm{r}_{\text{body}}`], result: "The face of the Moon as seen from Earth, nodding by up to 8°." },
    { title: "Light the scene", explanation: "The phase angle between the Sun and Earth seen from the Moon sets how much of the disc is lit. Principal phases happen when the Moon’s ecliptic longitude is 0°, 90°, 180° or 270° ahead of the Sun’s.", equation: [tex`k = \frac{1 + \cos\varphi}{2}`, tex`\lambda_{\text{Moon}} - \lambda_{\text{Sun}} = 0^\circ,\ 90^\circ,\ 180^\circ,\ 270^\circ`], result: "Moon phase, lit fraction and the dates of the next phases." },
  ],
  symbols: [
    { symbol: tex`$\varepsilon_0$`, meaning: "Obliquity of the ecliptic at J2000" },
    { symbol: tex`$\mathbf{C2I}$`, meaning: "Celestial-to-intermediate matrix (precession and nutation)" },
    { symbol: tex`$\theta$`, meaning: "Earth rotation angle" },
    { symbol: tex`$\alpha_0$, $\delta_0$, $W$`, meaning: "Moon pole right ascension, declination and prime meridian" },
    { symbol: tex`$\varphi$, $k$`, meaning: "Phase angle and illuminated fraction of the Moon" },
    { symbol: tex`$\lambda$`, meaning: "Ecliptic longitude" },
  ],
  sources: [
    ["JPL Horizons", "https://ssd.jpl.nasa.gov/horizons/"],
    ["IAU WGCCRE report 2009 (Archinal et al. 2011)", "https://doi.org/10.1007/s10569-010-9320-4"],
    ["IERS Conventions 2010", "https://www.iers.org/IERS/EN/Publications/TechnicalNotes/tn36.html"],
    ["NASA Blue Marble", "https://svs.gsfc.nasa.gov/2915"],
    ["NASA CGI Moon Kit (LRO LROC)", "https://svs.gsfc.nasa.gov/4720"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/sun-earth-moon" guide={guide}><SunEarthMoonLab /></LabPage>;
}
