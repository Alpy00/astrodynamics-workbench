import { LabPage, type LabGuide } from "@/components/lab-page";
import { OrbitDeterminationLab } from "@/components/labs/orbit-determination";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/orbit-determination");

const guide: LabGuide = {
  lead: "Simulate range and range-rate tracking from real ground-station sites, fit the orbit by batch least squares and watch its uncertainty grow.",
  intro: "Every manoeuvre plan starts from an orbit that someone measured. Flight dynamics teams fit the orbit to tracking data and then rely on its covariance. This lab creates that data from a known truth, so you can see both the estimate and how wrong it really is.",
  steps: [
    { title: "Place the stations", explanation: "Each site is fixed on the WGS84 ellipsoid and turns with Earth. Its position in the inertial axes comes from the IAU 2006/2000A rotation.", equation: "r_st(t) = Pᵀ R_c2t(t)ᵀ r_ITRS", result: "Station position and velocity in the orbit’s axes." },
    { title: "Simulate measurements", explanation: "While the satellite is above the elevation mask, each station records the distance and how fast it changes. Gaussian noise from a fixed seed is added; the data are simulated, not real.", equation: "ρ = |r − r_st|\nρ̇ = (r − r_st)·(v − v_st) / ρ", result: "A list of noisy range and range-rate values." },
    { title: "Linearize", explanation: "The measurement partials with respect to the current state are chained with the two-body state transition matrix to give partials with respect to the epoch state.", equation: "H = (∂h/∂x(t)) Φ(t, t₀)", result: "One row of H per measurement." },
    { title: "Solve the normal equations", explanation: "Weight each row by one over its noise level and solve for the correction. A damping term keeps steps safe while the guess is far off, and the arc grows pass by pass.", equation: "(HᵀWH + λ D) δx = HᵀW (y − h(x))", result: "The best-fit epoch state after a few iterations." },
    { title: "Check the residuals", explanation: "Residuals divided by their noise should scatter in a band without structure and have an RMS near one. A pattern means the model is missing a force — try J2 in the truth.", equation: "RMS = √(Σ (r_i / σ_i)² / n)", result: "A judgement on whether the covariance can be trusted." },
    { title: "Know what each pass adds", explanation: "The animation repeats the covariance with only the measurements made so far. Before the first pass, the size of the first-guess error is all there is.", equation: "P(t) = Φ (P_guess⁻¹ + Σ HᵀWH up to t)⁻¹ Φᵀ", result: "The bubble that shrinks with every contact." },
    { title: "Carry the covariance forward", explanation: "The inverse of the information matrix is the uncertainty at epoch. The transition matrix maps it to any later time. Along-track error grows fastest.", equation: "P₀ = (HᵀWH)⁻¹,  P(t) = Φ P₀ Φᵀ", result: "How long the orbit stays good enough to plan with." },
  ],
  symbols: [
    { symbol: "ρ, ρ̇", meaning: "Range and range rate" },
    { symbol: "H", meaning: "Measurement partials with respect to the epoch state" },
    { symbol: "W", meaning: "Weights, 1/σ² for each measurement" },
    { symbol: "Φ", meaning: "State transition matrix" },
    { symbol: "λ, D", meaning: "Levenberg–Marquardt damping and the diagonal of HᵀWH" },
    { symbol: "P", meaning: "State covariance" },
  ],
  sources: [
    ["Tapley, Schutz and Born, Statistical Orbit Determination (2004)", "https://doi.org/10.1016/b978-012683630-1/50023-0"],
    ["ESA Estrack ground station network", "https://www.esa.int/Enabling_Support/Operations/ESA_Ground_Stations/Estrack_ESA_s_global_ground_station_network"],
    ["NASA Deep Space Network", "https://www.nasa.gov/communicating-with-missions/dsn/"],
    ["Orbit determination", "https://en.wikipedia.org/wiki/Orbit_determination"],
  ],
};

export default function Page() {
  return <LabPage path="/tools/orbit-determination" guide={guide}><OrbitDeterminationLab /></LabPage>;
}
