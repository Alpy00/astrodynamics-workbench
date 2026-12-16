"""Plot-ready Earth-Mars trajectory sampling for one Lambert candidate."""

from dataclasses import dataclass
from datetime import date

import numpy as np
from astropy.time import Time, TimeDelta

from astrodynamics.constants import SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.frames import HELIOCENTRIC_ICRS
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.metrics import c3_km2_s2, hyperbolic_excess_speed_km_s
from astrodynamics.propagation import propagate_two_body
from astrodynamics.units import days_to_seconds
from astrodynamics.validation import validate_mission_epochs


@dataclass(frozen=True, slots=True)
class TrajectorySeries:
    """One plot series with Cartesian heliocentric positions in km."""

    name: str
    positions_km: list[list[float]]


@dataclass(frozen=True, slots=True)
class CandidateTrajectoryData:
    """Static and animation data for a recomputed Earth-Mars candidate."""

    departure_date: str
    arrival_date: str
    tof_days: int
    elapsed_days: list[float]
    epochs_utc: list[str]
    spacecraft_speed_km_s: list[float]
    endpoint_error_km: float
    spacecraft: TrajectorySeries
    earth: TrajectorySeries
    mars: TrajectorySeries
    c3_km2_s2: float
    departure_v_inf_km_s: float
    arrival_v_inf_km_s: float
    frame: str
    assumptions: list[str]


def sample_planets(
    departure: date, elapsed_s, names: tuple[str, ...]
) -> tuple[list[str], dict[str, list[list[float]]]]:
    """Return UTC stamps and heliocentric planet positions (km) at elapsed TDB seconds."""
    epochs = Time(departure.isoformat(), scale="utc").tdb + TimeDelta(
        np.asarray(elapsed_s), format="sec", scale="tdb"
    )
    epochs = epochs.utc
    epochs.precision = 3
    stamps = [stamp + "Z" for stamp in epochs.isot]
    return stamps, {
        name: [get_heliocentric_state(name, stamp).position_km.tolist() for stamp in stamps]
        for name in names
    }


def build_earth_mars_trajectory(
    departure: date,
    tof_days: int,
    samples: int = 121,
) -> CandidateTrajectoryData:
    """Recompute and sample a two-body transfer plus actual planet ephemeris tracks.

    Spacecraft motion is a point mass propagated under solar gravity only. Planet
    tracks are sampled from Astropy's built-in ephemeris. Every position uses km
    in Sun-centered ICRS-parallel axes; the elapsed-time vector is returned in days.
    """

    arrival = validate_mission_epochs(departure, tof_days)
    sample_count = max(16, min(samples, 361))
    duration_s = tdb_elapsed_seconds(departure, arrival)
    earth_departure = get_heliocentric_state("earth", date_to_utc_iso(departure))
    mars_arrival = get_heliocentric_state("mars", date_to_utc_iso(arrival))
    lambert = solve_zero_revolution_lambert(
        SUN_MU_KM3_S2,
        earth_departure.position_km,
        mars_arrival.position_km,
        duration_s,
    )
    elapsed_s = np.linspace(0.0, duration_s, sample_count)
    elapsed_days = elapsed_s / days_to_seconds(1.0)
    propagated = propagate_two_body(
        earth_departure.position_km,
        lambert.departure_velocity_km_s,
        elapsed_s,
        SUN_MU_KM3_S2,
    )
    departure_epoch = Time(departure.isoformat(), scale="utc").tdb
    sampled_epochs = departure_epoch + TimeDelta(elapsed_s, format="sec", scale="tdb")
    sampled_epochs.precision = 9
    sampled_dates = [epoch + "Z" for epoch in sampled_epochs.utc.isot]
    # UTC <-> TDB round trips can land a few ns before the intended midnight.
    sampled_dates[0], sampled_dates[-1] = earth_departure.epoch_utc, mars_arrival.epoch_utc
    calendar = sampled_epochs.utc.copy()
    calendar.precision = 0
    earth_positions = [
        get_heliocentric_state("earth", epoch).position_km.tolist() for epoch in sampled_dates
    ]
    mars_positions = [
        get_heliocentric_state("mars", epoch).position_km.tolist() for epoch in sampled_dates
    ]
    departure_v_inf = hyperbolic_excess_speed_km_s(
        lambert.departure_velocity_km_s, earth_departure.velocity_km_s
    )
    arrival_v_inf = hyperbolic_excess_speed_km_s(
        lambert.arrival_velocity_km_s, mars_arrival.velocity_km_s
    )
    return CandidateTrajectoryData(
        departure_date=departure.isoformat(),
        arrival_date=arrival.isoformat(),
        tof_days=tof_days,
        elapsed_days=elapsed_days.tolist(),
        epochs_utc=[epoch + "Z" for epoch in calendar.isot],
        spacecraft_speed_km_s=np.linalg.norm(propagated.velocities_km_s, axis=1).tolist(),
        endpoint_error_km=float(
            np.linalg.norm(propagated.positions_km[-1] - mars_arrival.position_km)
        ),
        spacecraft=TrajectorySeries("Spacecraft", propagated.positions_km.tolist()),
        earth=TrajectorySeries("Earth", earth_positions),
        mars=TrajectorySeries("Mars", mars_positions),
        c3_km2_s2=c3_km2_s2(departure_v_inf),
        departure_v_inf_km_s=departure_v_inf,
        arrival_v_inf_km_s=arrival_v_inf,
        frame=HELIOCENTRIC_ICRS,
        assumptions=[
            "Zero-revolution prograde low-path Lambert solution.",
            "Spacecraft propagation includes solar point-mass gravity only.",
            "Planet positions use approximate Astropy built-in ephemerides, not a JPL SPK kernel.",
            "Samples share TDB instants; elapsed days = TDB seconds / 86400.",
            "Future UTC epochs use the installed leap-second table.",
        ],
    )
