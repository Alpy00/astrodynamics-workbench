import type { Metadata } from "next";

import { LabPage, type LabGuide } from "@/components/lab-page";
import { SunEarthMoonLab } from "@/components/labs/sun-earth-moon";

export const metadata: Metadata = { title: "Sun, Earth and Moon", description: "See where the Earth and the Moon are right now, or on any date, with their true orientation and sunlight." };

const guide: LabGuide = {
  title: "Sun, Earth and Moon",
  lead: "See where the Earth and the Moon are right now, or on any date between 1972 and 2099, with their true orientation and sunlight.",
  intro: "Every frame starts from a planetary ephemeris: tables of where the Sun, Earth and Moon are at any instant. Rotation models then turn each globe to face the right way, and the Sun’s direction lights it.",
  steps: [
    { title: "Convert the clock", explanation: "Civil time (UTC) has leap seconds and follows Earth’s uneven spin. Orbits are computed in Barycentric Dynamical Time (TDB), which ticks evenly.", equation: "TDB = UTC + leap seconds + 32.184 s + periodic terms (≤ 1.7 ms)", result: "The instant at which the ephemeris is read." },
    { title: "Find the positions", explanation: "Read Earth, Moon and Sun positions relative to the solar-system barycentre, then subtract to get the Moon and Sun as seen from Earth, and Earth as seen from the Sun.", equation: "r_Moon,geo = r_Moon − r_Earth\nr_Earth,helio = r_Earth − r_Sun", result: "Positions in kilometres along the ICRS axes." },
    { title: "Tilt to the ecliptic", explanation: "Turn the axes about the March-equinox direction by the obliquity, so the plane of Earth’s orbit becomes the reference plane.", equation: "r_ecl = R₁(ε₀) r_ICRS,  ε₀ = 84381.406″ = 23.4393°", result: "Earth’s orbit lies flat and its spin axis leans 23.4°." },
    { title: "Turn the Earth", explanation: "Precession and nutation move the pole; the Earth rotation angle spins the globe once a sidereal day.", equation: "r_ecl = R₁(ε₀) · C2Iᵀ(t) · R₃(−θ) · r_body\nθ = 2π(0.7790572732640 + 1.00273781191135448 D_UT1)", result: "The day side, night side and sub-solar point." },
    { title: "Turn the Moon", explanation: "The IAU model gives the Moon’s pole and prime meridian, including the periodic terms behind libration.", equation: "α₀, δ₀, W = f(d, T) from 13 lunar arguments E₁…E₁₃\nr_ICRF = R₃(−90°−α₀) R₁(−90°+δ₀) R₃(−W) r_body", result: "The face of the Moon as seen from Earth, nodding by up to 8°." },
    { title: "Light the scene", explanation: "The phase angle between the Sun and Earth seen from the Moon sets how much of the disc is lit. Principal phases happen when the Moon’s ecliptic longitude is 0°, 90°, 180° or 270° ahead of the Sun’s.", equation: "k = (1 + cos φ) / 2\nλ_Moon − λ_Sun = 0°, 90°, 180°, 270°", result: "Moon phase, lit fraction and the dates of the next phases." },
  ],
  symbols: [
    { symbol: "ε₀", meaning: "Obliquity of the ecliptic at J2000" },
    { symbol: "C2I", meaning: "Celestial-to-intermediate matrix (precession and nutation)" },
    { symbol: "θ", meaning: "Earth rotation angle" },
    { symbol: "α₀, δ₀, W", meaning: "Moon pole right ascension, declination and prime meridian" },
    { symbol: "φ, k", meaning: "Phase angle and illuminated fraction of the Moon" },
    { symbol: "λ", meaning: "Ecliptic longitude" },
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
  return <LabPage guide={guide}><SunEarthMoonLab /></LabPage>;
}
