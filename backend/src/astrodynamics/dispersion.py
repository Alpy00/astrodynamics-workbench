"""Monte Carlo delivery of an Earth-Mars transfer to a Mars B-plane aim point.

Every sample is propagated nonlinearly under solar point-mass gravity on
Sun-centred ICRS-parallel axes (km, km/s, TDB seconds). Mars's gravity enters only
through the B-plane map from the hyperbolic asymptote to periapsis.
"""

from dataclasses import dataclass
from datetime import date

import numpy as np

from astrodynamics.bodies import MARS
from astrodynamics.constants import DAY_S, SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.kepler import propagate_universal, transition_matrices
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.mars_arrival import aim_point, b_plane_axes, impact_parameter, periapsis_from_b
from astrodynamics.validation import validate_mission_epochs

AIM_TOLERANCE_KM = 1e-2
CORRECTION_STEP_KM_S = 0.5  # longest change of one solver step, so a bad guess stays on its conic
CONFIDENCE_95 = float(np.sqrt(-2 * np.log(0.05)))  # radius of a 2D Gaussian's 95% ellipse


@dataclass(frozen=True)
class DispersionStudy:
    """One-sigma errors: m/s, percent, mm/s and km as named. Times in days."""

    departure_date: date
    tof_days: int
    injection_sigma_m_s: float = 5.0
    first_correction_day: float = 15.0
    second_correction_days_before: float = 20.0
    execution_sigma_percent: float = 1.0
    execution_floor_mm_s: float = 2.0
    navigation_position_sigma_km: float = 5.0
    navigation_velocity_sigma_mm_s: float = 5.0
    target_altitude_km: float = 400.0
    inclination_deg: float = 93.0
    corridor_km: float = 50.0
    samples: int = 1000
    seed: int = 2033

    def validate(self) -> date:
        for label, value, low, high in (
            ("Injection error (m/s)", self.injection_sigma_m_s, 0, 200),
            ("Execution error (%)", self.execution_sigma_percent, 0, 20),
            ("Execution floor (mm/s)", self.execution_floor_mm_s, 0, 1000),
            ("Navigation position error (km)", self.navigation_position_sigma_km, 0, 10_000),
            ("Navigation velocity error (mm/s)", self.navigation_velocity_sigma_mm_s, 0, 10_000),
            ("Target altitude (km)", self.target_altitude_km, 100, 50_000),
            ("Inclination (deg)", self.inclination_deg, 0, 180),
            ("Corridor half-width (km)", self.corridor_km, 0.1, 10_000),
            ("Samples", self.samples, 100, 5000),
            ("Seed", self.seed, 0, 2**31),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")
        arrival = validate_mission_epochs(self.departure_date, self.tof_days)
        if self.tof_days < 60:
            raise ValidationError("Use at least 60 flight days.")
        latest = self.tof_days - self.second_correction_days_before
        if not (
            1 <= self.first_correction_day <= latest - 1
            and self.second_correction_days_before >= 1
            and np.isfinite(latest)
        ):
            raise ValidationError(
                "Place the first correction at least one day after launch and one day before the "
                "second, which must be at least one day before arrival."
            )
        return arrival


def _aim(estimate, remaining_s, target, sensitivity, steps):
    """Velocity changes (km/s) that bring every estimate to ``target``; NaN where none was found."""
    command = np.zeros((len(estimate), 3))
    for _ in range(steps):
        trial = estimate.copy()
        trial[:, 3:] += command
        miss = propagate_universal(trial, remaining_s, SUN_MU_KM3_S2)[:, :3] - target
        if np.abs(miss).max() < AIM_TOLERANCE_KM:
            return command
        inverse = np.broadcast_to(sensitivity(trial), (len(trial), 3, 3))
        change = np.einsum("nij,nj->ni", inverse, miss)
        size = np.linalg.norm(change, axis=1, keepdims=True)
        command -= change * np.minimum(1, CORRECTION_STEP_KM_S / np.maximum(size, 1e-30))
    command[np.abs(miss).max(axis=1) >= AIM_TOLERANCE_KM] = np.nan
    return command


def _correct(states, remaining_s, target, nominal, study, rng):
    """Retarget from a noisy state estimate and apply execution errors. Return states, |dv|.

    Raises ``PropagationError`` if a sample cannot be aimed, so a failed aim is never shown as a
    delivery result.
    """
    n = len(states)
    estimate = states + np.hstack(
        (
            rng.normal(0, 1, (n, 3)) * study.navigation_position_sigma_km,
            rng.normal(0, 1, (n, 3)) * study.navigation_velocity_sigma_mm_s * 1e-6,
        )
    )
    # A shared nominal sensitivity gives a quasi-Newton step for every sample.
    inverse = np.linalg.inv(transition_matrices(nominal, remaining_s, SUN_MU_KM3_S2)[0][:3, 3:])
    command = _aim(estimate, remaining_s, target, lambda _states: inverse, 12)
    # Where the remaining arc is close to half a lap the sensitivity changes quickly from sample
    # to sample. Those samples start again and use their own sensitivity at every step.
    lost = ~np.isfinite(command[:, 0])
    if np.any(lost):

        def own(states):
            return np.linalg.inv(transition_matrices(states, remaining_s, SUN_MU_KM3_S2)[:, :3, 3:])

        command[lost] = _aim(estimate[lost], remaining_s, target, own, 40)
    if not np.all(np.isfinite(command)):
        raise PropagationError(
            "The corrections cannot aim at Mars on these dates: the rest of the flight covers "
            "almost exactly half a lap around the Sun. Change the flight time or the correction "
            "days."
        )
    scale = rng.normal(0, study.execution_sigma_percent / 100, (n, 1))
    # Pointing error: a same-size perpendicular random component.
    sideways = np.cross(command, rng.normal(0, 1, (n, 3))) * study.execution_sigma_percent / 100
    floor = rng.normal(0, 1, (n, 3)) * study.execution_floor_mm_s * 1e-6
    out = states.copy()
    out[:, 3:] += command * (1 + scale) + sideways + floor
    return out, np.linalg.norm(command, axis=1)


def _summary(points, altitude, study):
    mean = points.mean(axis=0)
    values, vectors = np.linalg.eigh(np.cov(points.T))
    angle = np.linspace(0, 2 * np.pi, 73)
    axes = vectors * np.sqrt(np.maximum(values, 0)) * CONFIDENCE_95
    ellipse = mean + np.column_stack((np.cos(angle), np.sin(angle))) @ axes.T
    inside = np.abs(altitude - study.target_altitude_km) <= study.corridor_km
    return {
        "points_km": points.tolist(),
        "ellipse_95_km": ellipse.tolist(),
        "semi_axes_95_km": sorted(np.linalg.norm(axes, axis=0).tolist(), reverse=True),
        "median_altitude_km": float(np.median(altitude)),
        "altitude_p05_km": float(np.percentile(altitude, 5)),
        "altitude_p95_km": float(np.percentile(altitude, 95)),
        "corridor_fraction": float(np.mean(inside)),
        "impact_fraction": float(np.mean(altitude <= 0)),
    }


def _histogram(values, bins=30):
    counts, edges = np.histogram(values, bins=bins)
    return {"count": counts.tolist(), "edges": edges.tolist()}


def simulate_dispersion(study: DispersionStudy) -> dict:
    """Propagate launch errors through two trajectory corrections to the Mars B-plane.

    The same random samples feed all three delivery stages, so the columns are
    directly comparable. A fixed seed reproduces the run.
    """
    arrival = study.validate()
    duration = tdb_elapsed_seconds(study.departure_date, arrival)
    earth = get_heliocentric_state("earth", date_to_utc_iso(study.departure_date))
    mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))

    def transfer(target):
        return solve_zero_revolution_lambert(SUN_MU_KM3_S2, earth.position_km, target, duration)

    central = transfer(mars.position_km)
    v_inf = central.arrival_velocity_km_s - mars.velocity_km_s
    speed = float(np.linalg.norm(v_inf))
    rp = MARS.mean_radius_km + study.target_altitude_km
    offset, aim_t, aim_r, _ = aim_point(v_inf, rp, study.inclination_deg)
    _, t, r = b_plane_axes(v_inf)
    target = mars.position_km + offset
    nominal = np.r_[earth.position_km, transfer(target).departure_velocity_km_s]
    rng = np.random.default_rng(study.seed)
    launched = np.tile(nominal, (study.samples, 1))
    launched[:, 3:] += rng.normal(0, study.injection_sigma_m_s / 1000, (study.samples, 3))

    t1 = study.first_correction_day * DAY_S
    t2 = duration - study.second_correction_days_before * DAY_S

    def nominal_at(time):
        return propagate_universal(nominal, time, SUN_MU_KM3_S2)

    at_first = propagate_universal(launched, t1, SUN_MU_KM3_S2)
    after_first, dv1 = _correct(at_first, duration - t1, target, nominal_at(t1), study, rng)
    at_second = propagate_universal(after_first, t2 - t1, SUN_MU_KM3_S2)
    after_second, dv2 = _correct(at_second, duration - t2, target, nominal_at(t2), study, rng)

    def deliver(states, remaining):
        final = propagate_universal(states, remaining, SUN_MU_KM3_S2)
        relative = final[:, :3] - mars.position_km
        points = np.column_stack((relative @ t, relative @ r))
        altitude = periapsis_from_b(np.linalg.norm(points, axis=1), speed) - MARS.mean_radius_km
        return _summary(points, altitude, study), altitude

    uncorrected, _ = deliver(launched, duration)
    one, _ = deliver(after_first, duration - t1)
    two, final_altitude = deliver(after_second, duration - t2)

    # Position-error funnel from a subset; correction epochs are sampled exactly.
    subset = min(300, study.samples)
    funnel_day, p50, p95 = [], [], []
    for states, begin, end in (
        (launched, 0.0, t1),
        (after_first, t1, t2),
        (after_second, t2, duration),
    ):
        for time in np.linspace(begin, end, 22)[1 if begin == 0 else 0 :]:
            moved = propagate_universal(states[:subset], time - begin, SUN_MU_KM3_S2)
            error = np.linalg.norm(moved[:, :3] - nominal_at(time)[0, :3], axis=1)
            funnel_day.append(float(time / DAY_S))
            p50.append(float(np.percentile(error, 50)))
            p95.append(float(np.percentile(error, 95)))
    total = (dv1 + dv2) * 1000
    return {
        "departure_date": study.departure_date.isoformat(),
        "arrival_date": arrival.isoformat(),
        "v_infinity_km_s": speed,
        "aim_km": [aim_t, aim_r],
        "impact_b_km": float(impact_parameter(MARS.mean_radius_km, speed)),
        "corridor_b_km": [
            float(impact_parameter(max(1.0, rp + sign * study.corridor_km), speed))
            for sign in (-1, 1)
        ],
        "mars_radius_km": MARS.mean_radius_km,
        "target_altitude_km": study.target_altitude_km,
        "corridor_km": study.corridor_km,
        "sample_count": study.samples,
        "stages": {"uncorrected": uncorrected, "one_correction": one, "two_corrections": two},
        "corrections_m_s": [
            {
                "day": float(time / DAY_S),
                "median": float(np.median(dv) * 1000),
                "p95": float(np.percentile(dv, 95) * 1000),
                "p99": float(np.percentile(dv, 99) * 1000),
            }
            for time, dv in ((t1, dv1), (t2, dv2))
        ],
        "total_correction_p50_m_s": float(np.percentile(total, 50)),
        "total_correction_p99_m_s": float(np.percentile(total, 99)),
        "correction_histogram_m_s": _histogram(total),
        "altitude_histogram_km": _histogram(final_altitude),
        "funnel": {"day": funnel_day, "p50_km": p50, "p95_km": p95},
        "frame": "Mars B-plane: T parallel to Mars's equator, R = S x T, centred on Mars",
        "notices": [
            f"{study.samples} reproducible samples (seed {study.seed}). Rare outcomes below about "
            f"{300 / study.samples:.2g}% are not resolved.",
            "All errors are independent, zero-mean Gaussian values chosen by you, "
            "not flight statistics.",
            "Cruise uses solar two-body gravity. Solar pressure, thruster leaks and planetary "
            "perturbations are omitted.",
            "Corrections target position at a fixed arrival time; miss is projected "
            "onto the nominal B-plane.",
        ],
    }
