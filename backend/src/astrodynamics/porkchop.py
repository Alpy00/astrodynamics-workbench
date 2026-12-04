"""Fault-tolerant Earth-Mars departure/time-of-flight grid evaluation."""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

import numpy as np
from numpy.typing import NDArray

from astrodynamics.constants import SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import AstrodynamicsError
from astrodynamics.frames import HELIOCENTRIC_ICRS
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.metrics import c3_km2_s2, hyperbolic_excess_speed_km_s
from astrodynamics.validation import validate_search_grid

OptimizationMetric = Literal["c3", "departure_v_inf", "arrival_v_inf"]


@dataclass(frozen=True, slots=True)
class CandidateTrajectory:
    """Successful Earth-Mars Lambert candidate and its endpoint metrics."""

    candidate_id: str
    departure_date: str
    arrival_date: str
    tof_days: int
    c3_km2_s2: float
    departure_v_inf_km_s: float
    arrival_v_inf_km_s: float


@dataclass(frozen=True, slots=True)
class GridData:
    """Rectangular plot-ready grid; failed cells contain ``None`` values."""

    departure_dates: list[str]
    tof_days: list[int]
    arrival_dates: list[list[str]]
    c3_km2_s2: list[list[float | None]]
    departure_v_inf_km_s: list[list[float | None]]
    arrival_v_inf_km_s: list[list[float | None]]


@dataclass(frozen=True, slots=True)
class SearchResult:
    """Complete fault-tolerant grid-search result."""

    attempted_solution_count: int
    successful_solution_count: int
    failed_solution_count: int
    candidates: list[CandidateTrajectory]
    grid: GridData
    best_candidate: CandidateTrajectory | None
    optimization_metric: OptimizationMetric
    diagnostics: dict[str, str]
    warnings: list[str]


def _inclusive_integer_grid(start: int, end: int, step: int) -> list[int]:
    return list(range(start, end + 1, step))


def _metric(candidate: CandidateTrajectory, name: OptimizationMetric) -> float:
    return {
        "c3": candidate.c3_km2_s2,
        "departure_v_inf": candidate.departure_v_inf_km_s,
        "arrival_v_inf": candidate.arrival_v_inf_km_s,
    }[name]


def evaluate_earth_mars_grid(
    departure_start: date,
    departure_end: date,
    minimum_tof_days: int,
    maximum_tof_days: int,
    departure_step_days: int,
    tof_step_days: int,
    optimization_metric: OptimizationMetric = "c3",
) -> SearchResult:
    """Evaluate an inclusive Earth-Mars Lambert grid.

    Planet states and Lambert endpoint velocities use the Sun-centered inertial
    frame with ICRS-parallel axes documented by ``HELIOCENTRIC_ICRS``. Civil
    dates denote 00:00:00 UTC and Astropy evaluates the ephemeris at the
    corresponding TDB instant. Each failed Lambert cell is recorded as null and
    does not interrupt the remaining grid.
    """

    validate_search_grid(
        departure_start,
        departure_end,
        minimum_tof_days,
        maximum_tof_days,
        departure_step_days,
        tof_step_days,
    )
    departure_offsets = _inclusive_integer_grid(
        0, (departure_end - departure_start).days, departure_step_days
    )
    departures = [departure_start + timedelta(days=offset) for offset in departure_offsets]
    tofs = _inclusive_integer_grid(minimum_tof_days, maximum_tof_days, tof_step_days)
    shape = (len(tofs), len(departures))
    metric_arrays: dict[str, NDArray[np.float64]] = {
        "c3": np.full(shape, np.nan),
        "departure": np.full(shape, np.nan),
        "arrival": np.full(shape, np.nan),
    }
    arrival_grid: list[list[str]] = []
    candidates: list[CandidateTrajectory] = []
    failure_messages: dict[str, int] = {}

    def state_or_error(body: str, epoch: date):
        try:
            return get_heliocentric_state(body, date_to_utc_iso(epoch))
        except AstrodynamicsError as exc:
            return exc

    earth_states = {departure: state_or_error("earth", departure) for departure in departures}
    arrival_dates = {departure + timedelta(days=tof) for tof in tofs for departure in departures}
    mars_states = {arrival: state_or_error("mars", arrival) for arrival in arrival_dates}

    for tof_index, tof_days in enumerate(tofs):
        arrival_row: list[str] = []
        for departure_index, departure in enumerate(departures):
            arrival = departure + timedelta(days=tof_days)
            arrival_row.append(arrival.isoformat())
            earth = earth_states[departure]
            mars = mars_states[arrival]
            try:
                if isinstance(earth, AstrodynamicsError):
                    raise earth
                if isinstance(mars, AstrodynamicsError):
                    raise mars
                solution = solve_zero_revolution_lambert(
                    SUN_MU_KM3_S2,
                    earth.position_km,
                    mars.position_km,
                    tdb_elapsed_seconds(departure, arrival),
                )
                departure_v_inf = hyperbolic_excess_speed_km_s(
                    solution.departure_velocity_km_s, earth.velocity_km_s
                )
                arrival_v_inf = hyperbolic_excess_speed_km_s(
                    solution.arrival_velocity_km_s, mars.velocity_km_s
                )
                candidate = CandidateTrajectory(
                    candidate_id=f"{departure.isoformat()}-{tof_days}",
                    departure_date=departure.isoformat(),
                    arrival_date=arrival.isoformat(),
                    tof_days=tof_days,
                    c3_km2_s2=c3_km2_s2(departure_v_inf),
                    departure_v_inf_km_s=departure_v_inf,
                    arrival_v_inf_km_s=arrival_v_inf,
                )
                candidates.append(candidate)
                metric_arrays["c3"][tof_index, departure_index] = candidate.c3_km2_s2
                metric_arrays["departure"][tof_index, departure_index] = departure_v_inf
                metric_arrays["arrival"][tof_index, departure_index] = arrival_v_inf
            except AstrodynamicsError as exc:
                message = str(exc)
                failure_messages[message] = failure_messages.get(message, 0) + 1
        arrival_grid.append(arrival_row)

    def nullable_rows(array: NDArray[np.float64]) -> list[list[float | None]]:
        return [[None if np.isnan(value) else float(value) for value in row] for row in array]

    attempted = len(departures) * len(tofs)
    best = min(candidates, key=lambda item: _metric(item, optimization_metric), default=None)
    warnings = [f"{count} grid cell(s): {message}" for message, count in failure_messages.items()]
    if not warnings:
        warnings.append("All requested Lambert grid cells converged.")
    return SearchResult(
        attempted_solution_count=attempted,
        successful_solution_count=len(candidates),
        failed_solution_count=attempted - len(candidates),
        candidates=candidates,
        grid=GridData(
            departure_dates=[item.isoformat() for item in departures],
            tof_days=tofs,
            arrival_dates=arrival_grid,
            c3_km2_s2=nullable_rows(metric_arrays["c3"]),
            departure_v_inf_km_s=nullable_rows(metric_arrays["departure"]),
            arrival_v_inf_km_s=nullable_rows(metric_arrays["arrival"]),
        ),
        best_candidate=best,
        optimization_metric=optimization_metric,
        diagnostics={
            "ephemeris": "Astropy built-in solar-system ephemeris",
            "frame": HELIOCENTRIC_ICRS,
            "time_scales": "UTC midnights; duration = arrival TDB minus departure TDB.",
            "lambert_solver": "lamberthub Izzo 2015; M=0, prograde, low-path",
            "units": "position km; velocity km/s; time s; C3 km^2/s^2",
        },
        warnings=[
            *warnings,
            "Approximate ephemerides: numerical closure is not physical ephemeris accuracy.",
            "Future UTC uses known leap seconds; future leap seconds are unknown.",
        ],
    )
