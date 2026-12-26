import { LabPage, type LabGuide } from "@/components/lab-page";
import { LinkBudgetLab } from "@/components/labs/link-budget";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/link-budget");

const guide: LabGuide = {
  lead: "Add up every gain and loss of the signal, compare the rest with the noise, and count only the seconds in which enough is left.",
  intro: "Engineers write these numbers in decibels, so that multiplying becomes adding. 3 dB is twice as much, 10 dB ten times and 20 dB a hundred times. The passes come from the same search as in Ground stations.",
  steps: [
    { title: "Send the signal", explanation: "The transmitter makes the power P. The antenna sends more of it towards the station than an even glow would. That is its gain G.", equation: "EIRP = 10 log₁₀ P + G", result: "How strong the satellite looks from the station." },
    { title: "Let it spread out", explanation: "The power spreads over a sphere that grows with the distance r. Twice the distance costs 6 dB. λ is the wavelength.", equation: "Lspread = 20 log₁₀(4π r / λ)", result: "Usually the largest loss of all." },
    { title: "Pass through the air", explanation: "Straight up, the air takes a small loss A. At a lower angle the path through it is longer. This simple rule holds above about 5°, so the page does not go lower.", equation: "Lair = A / sin(elevation)", result: "The loss in clear air. Rain is not included." },
    { title: "Catch it with a dish", explanation: "A dish of width D collects the signal. η is the share it really uses. A wide dish also has a narrow beam, so it must follow the satellite more exactly.", equation: "Gdish = 10 log₁₀(η (π D / λ)²)\nbeam width ≈ 70° λ / D", result: "The power C at the receiver." },
    { title: "Compare it with the noise", explanation: "Everything warm makes radio noise. T stands for the noise of the receiver, the sky and the ground together. k is Boltzmann’s constant.", equation: "C/N₀ = C − 10 log₁₀(k T)", result: "Signal against noise in a band of one hertz." },
    { title: "Share it between the bits", explanation: "At the data rate R, each bit gets the energy Eb = C / R. The receiver needs a certain amount to read it without mistakes. What is left over is the margin.", equation: "margin = C/N₀ − 10 log₁₀ R − (Eb/N₀)needed", result: "How many decibels are to spare." },
    { title: "Count the data", explanation: "The page solves for the moments at which the margin reaches the wanted safety margin. Data counts only between them. Seconds that two stations share count once.", equation: "data = R × (seconds with enough margin)", result: "What really arrives." },
  ],
  symbols: [
    { symbol: "P", meaning: "Radio power of the transmitter (W)" },
    { symbol: "G", meaning: "Gain of an antenna (dBi): how many times stronger than an even glow" },
    { symbol: "r, λ", meaning: "Distance and wavelength, in the same unit" },
    { symbol: "D, η", meaning: "Width (m) and efficiency of the dish" },
    { symbol: "T", meaning: "Noise temperature of the whole receiving system (K)" },
    { symbol: "R", meaning: "Useful data rate (bit/s)" },
    { symbol: "Eb/N₀", meaning: "Energy per bit against the noise. About 9.6 dB without error correction, much less with it" },
  ],
  sources: [
    ["JPL: Voyager Telecommunications. The formulas reproduce its table 5-3 to 0.1 dB", "https://descanso.jpl.nasa.gov/DPSummary/Descanso4--Voyager_new.pdf"],
    ["NASA Small Spacecraft State of the Art: Communications", "https://www.nasa.gov/smallsat-institute/sst-soa/soa-communications/"],
    ["ITU-R P.676: loss of radio waves in air", "https://www.itu.int/rec/R-REC-P.676/en"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/link-budget" guide={guide}><LinkBudgetLab /></LabPage>;
}
