import { LabPage, type LabGuide } from "@/components/lab-page";
import { LinkBudgetLab } from "@/components/labs/link-budget";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/link-budget");

const guide: LabGuide = {
  lead: "Add up every gain and loss of the signal, compare the rest with the noise, and count only the seconds in which enough is left. Hills, rain, the direction of the antenna and the width of the channel join in when you switch them on.",
  intro: "Engineers write these numbers in decibels, so that multiplying becomes adding. 3 dB is twice as much, 10 dB ten times and 20 dB a hundred times. The passes come from the same search as in Ground stations.",
  steps: [
    { title: "Send the signal", explanation: "The transmitter makes the power P. The antenna sends more of it towards the station than an even glow would. That is its gain G.", equation: "EIRP = 10 log₁₀ P + G", result: "How strong the satellite looks from the station." },
    { title: "Aim the antenna", explanation: "Beside the middle of its beam an antenna is weaker. ψ is the angle to the station. ψb is the angle at which half of the power is left, and it follows from the gain. An antenna that only looks down sees a satellite pass at the horizon from its weak side.", equation: "Laim = 3 (ψ / ψb)² up to 20 dB\nψb ≈ 110° √(0.55 / 10^(G / 10))", result: "The loss of an antenna that does not follow the station. Farther out the ITU pattern falls more slowly." },
    { title: "Let it spread out", explanation: "The power spreads over a sphere that grows with the distance r. Twice the distance costs 6 dB. λ is the wavelength.", equation: "Lspread = 20 log₁₀(4π r / λ)", result: "Usually the largest loss of all." },
    { title: "Pass through the air", explanation: "Straight up, the air takes a small loss A. At a lower angle the path through it is longer. This simple rule holds above about 5°, so the page does not go lower.", equation: "Lair = A / sin(elevation)", result: "The loss in clear air." },
    { title: "Cross the rain", explanation: "Every kilometre of rain with the rate Rr takes γ decibels. k and α depend on the frequency, and grow quickly with it. Rain falls from a few kilometres up, so a low path is longer. L is its length, and v corrects for showers that do not fill the whole path.", equation: "γ = k Rr^α\nLrain = γ · L · v", result: "The loss in rain. The rain also glows, which adds up to 275 K of noise." },
    { title: "Catch it with a dish", explanation: "A dish of width D collects the signal. η is the share it really uses. A wide dish also has a narrow beam, so it must follow the satellite more exactly.", equation: "Gdish = 10 log₁₀(η (π D / λ)²)\nbeam width ≈ 70° λ / D", result: "The power C at the receiver." },
    { title: "Compare it with the noise", explanation: "Everything warm makes radio noise. T stands for the noise of the receiver, the sky and the ground together. k is Boltzmann’s constant.", equation: "C/N₀ = C − 10 log₁₀(k T)", result: "Signal against noise in a band of one hertz." },
    { title: "Share it between the bits", explanation: "At the data rate R, each bit gets the energy Eb = C / R. The receiver needs a certain amount to read it without mistakes. What is left over is the margin.", equation: "margin = C/N₀ − 10 log₁₀ R − (Eb/N₀)needed", result: "How many decibels are to spare." },
    { title: "Fit into the channel", explanation: "A radio wave carries bits in steps called symbols. A channel of width B has room for only so many steps each second. β = 0.25 is the soft edge of the channel. A denser coding carries more bits m per symbol, but needs a higher Eb/N₀.", equation: "R ≤ m B / (1 + β)", result: "The highest speed, however strong the signal is." },
    { title: "Look over the hills", explanation: "A height map gives the height h of the ground along 720 lines around the station, out to 90 km. h₀ is the height of the antenna, 10 m above the ground. The Earth curves away with the distance d, and radio waves bend a little after it, so its radius counts as 4/3 of the real one.", equation: "angle = arctan((h − h₀ − d² / (2 · 4/3 · RE)) / d)", result: "The highest angle in each direction is the skyline. Data counts only while the satellite stands above it. The picture of the land uses the same height map, with a point every 175 m." },
    { title: "Count the data", explanation: "The page solves for the moments at which the margin reaches the wanted safety margin. Data counts only between them. Seconds that two stations share count once.", equation: "data = R × (seconds with enough margin)", result: "What really arrives." },
  ],
  symbols: [
    { symbol: "P", meaning: "Radio power of the transmitter (W)" },
    { symbol: "G", meaning: "Gain of an antenna (dBi): how many times stronger than an even glow" },
    { symbol: "r, λ", meaning: "Distance and wavelength, in the same unit" },
    { symbol: "D, η", meaning: "Width (m) and efficiency of the dish" },
    { symbol: "T", meaning: "Noise temperature of the whole receiving system (K)" },
    { symbol: "ψ, ψb", meaning: "Angle beside the beam, and the angle at which half of the power is left (deg)" },
    { symbol: "Rr, γ", meaning: "Rain rate (mm/h) and loss per kilometre of rain (dB/km)" },
    { symbol: "B, m", meaning: "Channel width (Hz) and useful bits per symbol" },
    { symbol: "R", meaning: "Useful data rate (bit/s)" },
    { symbol: "Eb/N₀", meaning: "Energy per bit against the noise. About 9.6 dB without error correction, much less with it" },
  ],
  sources: [
    ["JPL: Voyager Telecommunications. The formulas reproduce its table 5-3 to 0.1 dB", "https://descanso.jpl.nasa.gov/DPSummary/Descanso4--Voyager_new.pdf"],
    ["NASA Small Spacecraft State of the Art: Communications", "https://www.nasa.gov/smallsat-institute/sst-soa/soa-communications/"],
    ["ITU-R P.838: loss in each kilometre of rain", "https://www.itu.int/rec/R-REC-P.838/en"],
    ["ITU-R P.618: the slanted path through rain. The page matches its published examples", "https://www.itu.int/rec/R-REC-P.618/en"],
    ["ITU-R S.672: pattern of a satellite antenna", "https://www.itu.int/rec/R-REC-S.672/en"],
    ["ETSI EN 302 307-1: codings of the DVB-S2 standard, table 13", "https://www.etsi.org/deliver/etsi_en/302300_302399/30230701/"],
    ["Terrain Tiles on the Registry of Open Data on AWS: the height map", "https://registry.opendata.aws/terrain-tiles/"],
    ["Who made the height map: USGS, EU-DEM, Kartverket, LINZ, Geoscience Australia and others", "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"],
    ["ITU-R P.676: loss of radio waves in air", "https://www.itu.int/rec/R-REC-P.676/en"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/link-budget" guide={guide}><LinkBudgetLab /></LabPage>;
}
