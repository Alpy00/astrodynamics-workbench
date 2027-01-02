export type EarthLabKind = "propagation" | "perturbations";
export interface EarthLabInputs {
  perigee_altitude_km: number; apogee_altitude_km: number; inclination_deg: number;
  raan_deg: number; argument_of_periapsis_deg: number; true_anomaly_deg: number;
  duration_hours: number; samples: number; epoch_utc: string;
  relative_tolerance: number; j2: boolean; drag: boolean; moon: boolean; sun: boolean;
  cd_area_mass_m2_kg: number; density_at_400_kg_m3: number; scale_height_km: number;
}
export function defaultEarthInputs(kind: EarthLabKind): EarthLabInputs {
  return {
    perigee_altitude_km: 400, apogee_altitude_km: 600, inclination_deg: 51.6,
    raan_deg: 40, argument_of_periapsis_deg: 20, true_anomaly_deg: 0,
    duration_hours: kind === "propagation" ? 6 : 24,
    samples: 721, epoch_utc: "2026-09-05T00:00:00Z", relative_tolerance: 1e-10,
    j2: true, drag: false, moon: false, sun: false, cd_area_mass_m2_kg: 0.022,
    density_at_400_kg_m3: 4e-12, scale_height_km: 60,
  };
}
export function earthPayload(kind: EarthLabKind, input: EarthLabInputs) {
  const { perigee_altitude_km, apogee_altitude_km, inclination_deg, raan_deg,
    argument_of_periapsis_deg, true_anomaly_deg, duration_hours, samples, epoch_utc } = input;
  const base = { perigee_altitude_km, apogee_altitude_km, inclination_deg, raan_deg,
    argument_of_periapsis_deg, true_anomaly_deg, duration_hours, samples, epoch_utc };
  if (kind === "propagation") return { ...base, relative_tolerance: input.relative_tolerance };
  const forces = { ...base, j2: input.j2, drag: input.drag, moon: input.moon, sun: input.sun };
  // Without drag its inputs are not on the screen, so an empty one may not stop the calculation.
  return !input.drag ? forces : { ...forces, cd_area_mass_m2_kg: input.cd_area_mass_m2_kg,
    density_at_400_kg_m3: input.density_at_400_kg_m3, scale_height_km: input.scale_height_km };
}
export interface EarthHistory {
  radius_km: number[]; altitude_km: number[]; speed_km_s: number[]; energy_km2_s2: number[];
  angular_momentum_km2_s: number[]; semi_major_axis_km: number[]; eccentricity: number[];
  inclination_deg: number[]; raan_deg: (number | null)[];
}
export interface EarthOrbitResult {
  elapsed_s: number[]; positions_km: number[][]; velocities_km_s: number[][];
  reference_positions_km: number[][]; position_difference_km: number[]; history: EarthHistory;
  relative_energy_change: number[]; relative_angular_momentum_change: number[];
  period_s: number; stopped_at_altitude_floor: boolean; max_position_difference_km: number;
  max_relative_energy_change: number; max_relative_angular_momentum_change: number;
  predicted_j2_node_rate_deg_day: number | null; measured_node_rate_deg_day: number | null;
  frame: string; epoch_utc: string; notices: string[];
}
