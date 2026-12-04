export type EarthLabKind = "propagation" | "perturbations" | "ground-tracks";
export interface EarthLabInputs {
  perigee_altitude_km: number; apogee_altitude_km: number; inclination_deg: number;
  raan_deg: number; argument_of_periapsis_deg: number; true_anomaly_deg: number;
  duration_hours: number; samples: number; epoch_utc: string;
  relative_tolerance: number; j2: boolean; drag: boolean; moon: boolean; sun: boolean;
  cd_area_mass_m2_kg: number; density_at_400_kg_m3: number; scale_height_km: number;
  station_latitude_deg: number; station_longitude_deg: number; station_altitude_km: number;
  minimum_elevation_deg: number;
}
export function defaultEarthInputs(kind: EarthLabKind): EarthLabInputs {
  return {
    perigee_altitude_km: 400, apogee_altitude_km: 600, inclination_deg: 51.6,
    raan_deg: 40, argument_of_periapsis_deg: 20, true_anomaly_deg: 0,
    duration_hours: kind === "ground-tracks" ? 12 : kind === "propagation" ? 6 : 24,
    samples: 721, epoch_utc: "2026-09-05T00:00:00Z", relative_tolerance: 1e-10,
    j2: true, drag: false, moon: false, sun: false, cd_area_mass_m2_kg: 0.022,
    density_at_400_kg_m3: 4e-12, scale_height_km: 60,
    station_latitude_deg: 41, station_longitude_deg: 29, station_altitude_km: 0,
    minimum_elevation_deg: 10,
  };
}
export function earthPayload(kind: EarthLabKind, input: EarthLabInputs) {
  const { perigee_altitude_km, apogee_altitude_km, inclination_deg, raan_deg,
    argument_of_periapsis_deg, true_anomaly_deg, duration_hours, samples, epoch_utc } = input;
  const base = { perigee_altitude_km, apogee_altitude_km, inclination_deg, raan_deg,
    argument_of_periapsis_deg, true_anomaly_deg, duration_hours, samples, epoch_utc };
  if (kind === "propagation") return { ...base, relative_tolerance: input.relative_tolerance };
  if (kind === "perturbations") return { ...base, j2: input.j2, drag: input.drag, moon: input.moon,
    sun: input.sun, cd_area_mass_m2_kg: input.cd_area_mass_m2_kg,
    density_at_400_kg_m3: input.density_at_400_kg_m3, scale_height_km: input.scale_height_km };
  return { ...base, station_latitude_deg: input.station_latitude_deg,
    station_longitude_deg: input.station_longitude_deg, station_altitude_km: input.station_altitude_km,
    minimum_elevation_deg: input.minimum_elevation_deg };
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
export interface AccessWindow {
  start_utc: string; end_utc: string; peak_utc: string; start_s: number; end_s: number;
  duration_s: number; peak_elevation_deg: number; peak_range_km: number;
  clipped_start: boolean; clipped_end: boolean;
}
export interface GroundTrackResult {
  elapsed_s: number[]; longitude_deg: number[]; latitude_deg: number[]; altitude_km: number[];
  elevation_deg: number[]; azimuth_deg: number[]; range_km: number[]; visible: boolean[];
  passes: AccessWindow[]; total_access_s: number; period_s: number; epoch_utc: string;
  frame: string; notices: string[];
}
