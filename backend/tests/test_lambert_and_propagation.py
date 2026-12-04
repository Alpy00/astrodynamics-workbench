from datetime import date, timedelta

import numpy as np

from astrodynamics.constants import SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.propagation import (
    propagate_two_body,
    specific_angular_momentum_km2_s,
    specific_orbital_energy_km2_s2,
)
from astrodynamics.units import days_to_seconds


def test_lambert_wrapper_reaches_requested_arrival_position() -> None:
    departure = date(2033, 4, 26)
    tof_days = 275
    earth = get_heliocentric_state("earth", date_to_utc_iso(departure))
    mars = get_heliocentric_state("mars", date_to_utc_iso(departure + timedelta(days=tof_days)))
    solution = solve_zero_revolution_lambert(
        SUN_MU_KM3_S2, earth.position_km, mars.position_km, days_to_seconds(tof_days)
    )
    propagated = propagate_two_body(
        earth.position_km,
        solution.departure_velocity_km_s,
        np.array([0.0, days_to_seconds(tof_days)]),
        SUN_MU_KM3_S2,
    )

    assert np.linalg.norm(propagated.positions_km[-1] - mars.position_km) < 10.0


def test_two_body_propagation_conserves_energy_and_angular_momentum() -> None:
    radius_km = 7_000.0
    earth_mu = 398_600.4418
    circular_speed = np.sqrt(earth_mu / radius_km)
    period_s = 2 * np.pi * np.sqrt(radius_km**3 / earth_mu)
    epochs = np.linspace(0.0, period_s, 101)
    propagated = propagate_two_body(
        np.array([radius_km, 0.0, 0.0]),
        np.array([0.0, circular_speed, 0.0]),
        epochs,
        earth_mu,
    )
    energies = np.array(
        [
            specific_orbital_energy_km2_s2(position, velocity, earth_mu)
            for position, velocity in zip(
                propagated.positions_km, propagated.velocities_km_s, strict=True
            )
        ]
    )
    momenta = np.array(
        [
            np.linalg.norm(specific_angular_momentum_km2_s(position, velocity))
            for position, velocity in zip(
                propagated.positions_km, propagated.velocities_km_s, strict=True
            )
        ]
    )

    assert np.ptp(energies) / abs(energies[0]) < 1e-9
    assert np.ptp(momenta) / momenta[0] < 1e-9
    assert np.linalg.norm(propagated.positions_km[-1] - propagated.positions_km[0]) < 1e-3
