"""Earth-Mars mission budgets and timeline assembly, independent of the HTTP layer."""

from dataclasses import dataclass
from datetime import date
from math import expm1, hypot, isfinite, log1p, sqrt

from astrodynamics.bodies import MARS
from astrodynamics.constants import MARS_MU_KM3_S2, STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import AstrodynamicsError, LambertSolutionError, ValidationError
from astrodynamics.maneuvers import circular_speed
from astrodynamics.porkchop import CandidateTrajectory, evaluate_earth_mars_grid
from astrodynamics.trajectory import CandidateTrajectoryData, build_earth_mars_trajectory


@dataclass(frozen=True)
class MissionDesign:
    """UTC midnights, circular orbit heights in km, masses in kg and specific impulse in s."""

    departure_date: date
    arrival_start_date: date
    arrival_end_date: date
    c3_limit_km2_s2: float
    parking_altitude_km: float
    dry_mass_kg: float
    propellant_kg: float
    specific_impulse_s: float
    capture_altitude_km: float | None
    selected_arrival_date: date | None = None

    def validate(self) -> None:
        first = (self.arrival_start_date - self.departure_date).days
        last = (self.arrival_end_date - self.departure_date).days
        if not 30 <= first <= last <= 1500:
            raise ValidationError("Arrival must be 30 to 1500 days after departure, in date order.")
        if last - first >= 31:
            raise ValidationError("Choose at most 31 consecutive arrival dates.")
        if self.selected_arrival_date and not (
            self.arrival_start_date <= self.selected_arrival_date <= self.arrival_end_date
        ):
            raise ValidationError("Selected arrival is outside the search window.")
        limits = [
            ("C3 limit (km²/s²)", self.c3_limit_km2_s2, 0, 100000),
            ("Parking altitude (km)", self.parking_altitude_km, 150, 100000),
            ("Dry mass (kg)", self.dry_mass_kg, 0.01, 1e8),
            ("Propellant (kg)", self.propellant_kg, 0, 1e8),
            ("Specific impulse (s)", self.specific_impulse_s, 1, 10000),
        ]
        if self.capture_altitude_km is not None:
            limits.append(("Capture altitude (km)", self.capture_altitude_km, 150, 100000))
        for label, value, low, high in limits:
            if not isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")


@dataclass(frozen=True)
class ArrivalOption:
    candidate: CandidateTrajectory
    injection_delta_v_km_s: float
    capture_delta_v_km_s: float
    propellant_required_kg: float
    c3_margin_km2_s2: float
    delta_v_margin_km_s: float
    fits_budgets: bool


@dataclass(frozen=True)
class MissionPlan:
    options: list[ArrivalOption]
    selected: ArrivalOption
    available_delta_v_km_s: float
    failed_arrivals: list[str]
    trajectory: CandidateTrajectoryData
    reference_path_km: list[list[float]] | None


def _tangential_burn(v_inf: float, radius: float, mu: float) -> float:
    """Ideal circular-to-hyperbolic speed change or its reverse at periapsis, km/s."""
    circular = circular_speed(radius, mu)
    return hypot(v_inf, sqrt(2) * circular) - circular


def _budget(
    design: MissionDesign, candidate: CandidateTrajectory, exhaust_speed: float, available: float
) -> ArrivalOption:
    injection = _tangential_burn(
        candidate.departure_v_inf_km_s, EARTH_RADIUS + design.parking_altitude_km, EARTH_MU
    )
    capture = 0.0
    if design.capture_altitude_km is not None:
        capture = _tangential_burn(
            candidate.arrival_v_inf_km_s,
            MARS.mean_radius_km + design.capture_altitude_km,
            MARS_MU_KM3_S2,
        )
    # Propellant demanded at the specified incoming wet mass, even for an infeasible burn.
    required = -(design.dry_mass_kg + design.propellant_kg) * expm1(-capture / exhaust_speed)
    c3_margin = design.c3_limit_km2_s2 - candidate.c3_km2_s2
    return ArrivalOption(
        candidate=candidate,
        injection_delta_v_km_s=injection,
        capture_delta_v_km_s=capture,
        propellant_required_kg=required,
        c3_margin_km2_s2=c3_margin,
        delta_v_margin_km_s=available - capture,
        fits_budgets=c3_margin >= 0 and available >= capture,
    )


def build_mission_plan(design: MissionDesign) -> MissionPlan:
    """Evaluate a daily Earth-Mars window and sample the selected transfer.

    UTC civil midnights map to TDB instants. Solar two-body positions (km) and
    velocities (km/s) use Sun-centred ICRS-parallel axes. Endpoint speeds use
    planet-relative inertial differences at the same epochs. C3 is in km²/s².
    Ideal tangential impulses patch circular planet-centred orbits to asymptotes
    with freely aligned planes. The launcher supplies Earth injection. Only Mars
    circularization consumes spacecraft propellant (kg, constant Isp in s).
    A null capture altitude means an unpowered encounter. No SOI timing offsets.
    """
    design.validate()
    grid = evaluate_earth_mars_grid(
        design.departure_date,
        design.departure_date,
        (design.arrival_start_date - design.departure_date).days,
        (design.arrival_end_date - design.departure_date).days,
        1,
        1,
    )
    if not grid.candidates:
        raise LambertSolutionError("No transfer converged. Try another arrival window.")
    exhaust_speed = STANDARD_GRAVITY_KM_S2 * design.specific_impulse_s
    available = exhaust_speed * log1p(design.propellant_kg / design.dry_mass_kg)
    options = [_budget(design, c, exhaust_speed, available) for c in grid.candidates]
    requested = design.selected_arrival_date or design.arrival_start_date
    by_date = {option.candidate.arrival_date: option for option in options}
    # A propagation failure in the baseline must not discard an otherwise valid window.
    for option in sorted(options, key=lambda o: o.candidate.arrival_date != requested.isoformat()):
        try:
            trajectory = build_earth_mars_trajectory(
                design.departure_date, option.candidate.tof_days
            )
        except AstrodynamicsError:
            del by_date[option.candidate.arrival_date]
            continue
        selected = option
        break
    else:
        raise LambertSolutionError("No trajectory could be propagated for this window.")
    reference = None
    baseline = by_date.get(design.arrival_start_date.isoformat())
    if baseline and baseline != selected:
        try:
            reference = build_earth_mars_trajectory(
                design.departure_date, baseline.candidate.tof_days
            ).spacecraft.positions_km
        except AstrodynamicsError:
            del by_date[baseline.candidate.arrival_date]
    return MissionPlan(
        options=list(by_date.values()),
        selected=selected,
        available_delta_v_km_s=available,
        failed_arrivals=[row[0] for row in grid.grid.arrival_dates if row[0] not in by_date],
        trajectory=trajectory,
        reference_path_km=reference,
    )
