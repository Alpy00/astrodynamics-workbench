import { API_URL, HOSTED } from "@/lib/brand";
import type { Judgement } from "@/lib/challenges";

export type OptimizationMetric = "c3" | "departure_v_inf" | "arrival_v_inf";

export interface MissionSearchRequest {
  departure_start_date: string;
  departure_end_date: string;
  minimum_tof_days: number;
  maximum_tof_days: number;
  departure_step_days: number;
  tof_step_days: number;
  optimization_metric: OptimizationMetric;
}

export interface Candidate {
  candidate_id: string;
  departure_date: string;
  arrival_date: string;
  tof_days: number;
  c3_km2_s2: number;
  departure_v_inf_km_s: number;
  arrival_v_inf_km_s: number;
}

export interface GridData {
  departure_dates: string[];
  tof_days: number[];
  arrival_dates: string[][];
  c3_km2_s2: (number | null)[][];
  departure_v_inf_km_s: (number | null)[][];
  arrival_v_inf_km_s: (number | null)[][];
}

export interface MissionSearchResult {
  attempted_solution_count: number;
  successful_solution_count: number;
  failed_solution_count: number;
  candidates: Candidate[];
  grid: GridData;
  best_candidate: Candidate | null;
  optimization_metric: OptimizationMetric;
  diagnostics: Record<string, string>;
  warnings: string[];
}

export interface TrajectorySeries {
  name: string;
  positions_km: number[][];
}

export interface TrajectoryData {
  departure_date: string;
  arrival_date: string;
  tof_days: number;
  elapsed_days: number[];
  spacecraft: TrajectorySeries;
  earth: TrajectorySeries;
  mars: TrajectorySeries;
  c3_km2_s2: number;
  departure_v_inf_km_s: number;
  arrival_v_inf_km_s: number;
  frame: string;
  assumptions: string[];
}

export interface MissionDesign {
  departure_date: string;
  arrival_start_date: string;
  arrival_end_date: string;
  selected_arrival_date: string | null;
  c3_limit_km2_s2: number;
  parking_altitude_km: number;
  dry_mass_kg: number;
  propellant_kg: number;
  specific_impulse_s: number;
  capture_altitude_km: number | null;
  /** Judge the plan as “Save the Mars mission”. */
  challenge?: boolean;
}

export interface ArrivalOption {
  candidate: Candidate;
  injection_delta_v_km_s: number;
  capture_delta_v_km_s: number;
  propellant_required_kg: number;
  c3_margin_km2_s2: number;
  delta_v_margin_km_s: number;
  fits_budgets: boolean;
}

export interface MissionPlan {
  selected: ArrivalOption;
  options: ArrivalOption[];
  available_delta_v_km_s: number;
  failed_arrivals: string[];
  reference_path_km: number[][] | null;
  trajectory: TrajectoryData & {
    epochs_utc: string[];
    spacecraft_speed_km_s: number[];
    endpoint_error_km: number;
  };
  challenge?: Judgement | null;
}

export interface CartesianState {
  position_km: number[];
  velocity_km_s: number[];
}

export interface ClassicalElements {
  semi_major_axis_km: number | null;
  semi_latus_rectum_km: number;
  eccentricity: number;
  inclination_rad: number;
  raan_rad: number;
  argument_of_periapsis_rad: number;
  true_anomaly_rad: number;
  inclination_deg: number;
  raan_deg: number;
  argument_of_periapsis_deg: number;
  true_anomaly_deg: number;
  specific_orbital_energy_km2_s2: number;
  specific_angular_momentum_km2_s: number[];
  specific_angular_momentum_magnitude_km2_s: number;
  eccentricity_vector: number[];
  periapsis_radius_km: number;
  apoapsis_radius_km: number | null;
  orbital_period_s: number | null;
  orbit_type: "circular" | "elliptic" | "parabolic" | "hyperbolic";
  singularity_convention: string;
}

export interface OrbitSample {
  true_anomaly_deg: number[];
  positions_km: number[][];
  closed: boolean;
}

export interface OrbitalElementsAnalysis {
  state: CartesianState;
  elements: ClassicalElements;
  orbit: OrbitSample;
  gravitational_parameter_km3_s2: number;
  central_body_radius_km: number | null;
  surface_intersection: boolean | null;
  frame: string;
  assumptions: string[];
}

export interface StateToElementsRequest {
  position_km: number[];
  velocity_km_s: number[];
  gravitational_parameter_km3_s2: number;
  central_body_radius_km: number | null;
  samples: number;
}

export interface ElementsToStateRequest {
  semi_major_axis_km: number;
  eccentricity: number;
  inclination_deg: number;
  raan_deg: number;
  argument_of_periapsis_deg: number;
  true_anomaly_deg: number;
  gravitational_parameter_km3_s2: number;
  central_body_radius_km: number | null;
  samples: number;
}

export interface ManeuverAnalysisRequest {
  initial_orbit_radius_km: number;
  final_orbit_radius_km: number;
  intermediate_apoapsis_km: number;
  inclination_change_deg: number;
  gravitational_parameter_km3_s2: number;
  central_body_radius_km: number | null;
  samples: number;
}

export interface TransferManeuver {
  burns_km_s: number[];
  total_delta_v_km_s: number;
  transfer_time_s: number;
  burn_events: BurnEvent[];
}

export interface BurnEvent {
  label: string;
  delta_v_km_s: number;
  direction: string;
  plane_change_deg: number;
}

export interface ManeuverGeometry {
  initial_orbit_positions_km: number[][];
  final_orbit_positions_km: number[][];
  hohmann_positions_km: number[][];
  bielliptic_first_positions_km: number[][];
  bielliptic_second_positions_km: number[][];
  plane_change_initial_positions_km: number[][];
  plane_change_final_positions_km: number[][];
  combined_transfer_positions_km: number[][];
  combined_final_orbit_positions_km: number[][];
}

export interface ManeuverAnalysis {
  hohmann: TransferManeuver;
  bielliptic: TransferManeuver;
  plane_change: {
    at_initial_orbit_km_s: number;
    at_final_orbit_km_s: number;
    at_hohmann_slowest_apsis_km_s: number;
    animation_radius_km: number;
    animation_burn_event: BurnEvent;
  };
  combined: {
    first_burn_plane_change_deg: number;
    second_burn_plane_change_deg: number;
    burns_km_s: number[];
    total_delta_v_km_s: number;
    separate_maneuvers_delta_v_km_s: number;
    savings_km_s: number;
    burn_events: BurnEvent[];
  };
  comparison: {
    lower_delta_v_transfer: "hohmann" | "bielliptic";
    delta_v_difference_km_s: number;
    bielliptic_time_ratio: number;
  };
  geometry: ManeuverGeometry;
  gravitational_parameter_km3_s2: number;
  central_body_radius_km: number | null;
  frame: string;
  assumptions: string[];
}

const WAKE_PAUSES_MS = [1000, 2000, 4000, 8000, 8000, 8000, 8000, 8000];
/** Sent to the window with the number of answers that have been awaited for more than a few seconds. */
export const LATE_EVENT = "trajectarium-late";
let late = 0;
const announce = (change: number) => {
  late += change;
  window.dispatchEvent(new CustomEvent<number>(LATE_EVENT, { detail: late }));
};

async function requestApi(url: string, options: RequestInit): Promise<Response> {
  if (!HOSTED) return reach(url, options);
  let told = false;
  const timer = setTimeout(() => { told = true; announce(1); }, 4000);
  try { return await reach(url, options); } finally {
    clearTimeout(timer);
    if (told) announce(-1);
  }
}

async function reach(url: string, options: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(180000) });
      // A hosted 503 comes from our own queue and says so. A 502 comes from a server that is still starting.
      if (response.status !== 502 && (HOSTED || response.status !== 503)) return response;
    } catch (reason) {
      if (HOSTED && reason instanceof DOMException && reason.name === "TimeoutError") throw new Error("This calculation took too long for the web version. Use a coarser grid, or the desktop application.");
    }
    if (!HOSTED) throw new Error("The calculation service is unavailable or timed out. Restart Trajectarium and try again; for a large mission search, use a coarser grid.");
    if (attempt === WAKE_PAUSES_MS.length) throw new Error("The calculation server cannot be reached. Try again in a few minutes, or use the desktop application, which calculates on your own computer.");
    await new Promise((resolve) => setTimeout(resolve, WAKE_PAUSES_MS[attempt]));
  }
}

/** "orbit height km" from ["body", "orbit_height_km"], or nothing when the whole request is meant. */
function fieldName(item: object): string {
  const path = "loc" in item && Array.isArray(item.loc) ? item.loc.filter((part) => typeof part === "string") : [];
  return path.length > 1 ? path[path.length - 1].replaceAll("_", " ") : "";
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string"
      ? body.detail
      : Array.isArray(body?.detail)
        ? body.detail
            .map((item) =>
              typeof item === "object" && item !== null && "msg" in item
                ? [fieldName(item), String(item.msg).replace(/^Value error, /, "")].filter(Boolean).join(": ")
                : String(item),
            )
            .join("; ")
        : `Request failed (${response.status}).`;
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export async function searchEarthMars(request: MissionSearchRequest): Promise<MissionSearchResult> {
  const response = await requestApi(`${API_URL}/api/v1/missions/earth-mars/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return parseResponse<MissionSearchResult>(response);
}

export interface CruiseArc {
  positions_km: number[][];
  speed_km_s: number[];
  position_gap_km: number[];
  velocity_gap_km_s: number[];
}

export interface CruiseComparison {
  frame: string;
  bodies: string[];
  buffer_days: number;
  elapsed_days: number[];
  epochs_utc: string[];
  baseline: CruiseArc;
  uncorrected: CruiseArc;
  without_earth_gap_km: number | null;
  corrected: CruiseArc | null;
  entry_delta_v_km_s: number | null;
  exit_delta_v_km_s: number | null;
}

export async function compareCruise(departure: string, tof: number, buffer: number) {
  const response = await requestApi(`${API_URL}/api/v1/missions/earth-mars/cruise`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ departure_date: departure, tof_days: tof, buffer_days: buffer }),
  });
  return parseResponse<CruiseComparison>(response);
}

export async function planMission(design: MissionDesign): Promise<MissionPlan> {
  const response = await requestApi(`${API_URL}/api/v1/missions/earth-mars/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(design),
  });
  return parseResponse<MissionPlan>(response);
}

export async function fetchTrajectory(candidate: Candidate): Promise<TrajectoryData> {
  const response = await requestApi(`${API_URL}/api/v1/missions/earth-mars/trajectory`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      departure_date: candidate.departure_date,
      tof_days: candidate.tof_days,
      samples: 121,
    }),
  });
  return parseResponse<TrajectoryData>(response);
}

export async function convertStateToElements(
  request: StateToElementsRequest,
): Promise<OrbitalElementsAnalysis> {
  const response = await requestApi(`${API_URL}/api/v1/orbital-elements/state-to-elements`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return parseResponse<OrbitalElementsAnalysis>(response);
}

export async function convertElementsToState(
  request: ElementsToStateRequest,
): Promise<OrbitalElementsAnalysis> {
  const response = await requestApi(`${API_URL}/api/v1/orbital-elements/elements-to-state`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return parseResponse<OrbitalElementsAnalysis>(response);
}

export async function analyzeManeuvers(
  request: ManeuverAnalysisRequest,
): Promise<ManeuverAnalysis> {
  const response = await requestApi(`${API_URL}/api/v1/maneuvers/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return parseResponse<ManeuverAnalysis>(response);
}

export async function requestEarthLab<T>(lab: "propagation" | "perturbations", payload: unknown): Promise<T> {
  return parseResponse<T>(await requestApi(`${API_URL}/api/v1/${lab}/analyze`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  }));
}

/** Run one of the v0.6.0 laboratories. The path is relative to /api/v1. */
export async function calculate<T>(path: string, payload: unknown): Promise<T> {
  return parseResponse<T>(await requestApi(`${API_URL}/api/v1/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  }));
}
