"""Independent checks for the Mars 2033 rehearsal and user-defined plans."""

import csv
from dataclasses import asdict, replace
from datetime import date
from math import exp, log, sqrt
from pathlib import Path

import numpy as np
import pytest
from astropy.time import Time
from fastapi.testclient import TestClient
from lamberthub import gooding1990

from api.main import app
from astrodynamics import mission
from astrodynamics.constants import SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.mission import MissionDesign, build_mission_plan
from astrodynamics.propagation import propagate_two_body

DESIGN = MissionDesign(
    departure_date=date(2033, 5, 6),
    arrival_start_date=date(2034, 1, 26),
    arrival_end_date=date(2034, 2, 5),
    selected_arrival_date=date(2034, 2, 1),
    c3_limit_km2_s2=8,
    parking_altitude_km=300,
    dry_mass_kg=600,
    propellant_kg=1200,
    specific_impulse_s=335,
    capture_altitude_km=300,
)


def test_rehearsal_against_gooding_and_propagated_state():
    plan = build_mission_plan(DESIGN)
    assert len(plan.options) == 11
    assert [o.candidate.arrival_date for o in plan.options if o.fits_budgets] == [
        "2034-01-31",
        "2034-02-01",
    ]
    assert plan.options[0].candidate.c3_km2_s2 == pytest.approx(28.03310, abs=0.001)
    assert plan.selected.candidate.c3_km2_s2 == pytest.approx(7.97518, abs=0.0001)
    earth = get_heliocentric_state("earth", date_to_utc_iso(DESIGN.departure_date))
    for option in plan.options:
        candidate = option.candidate
        arrival = date.fromisoformat(candidate.arrival_date)
        mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))
        duration = tdb_elapsed_seconds(DESIGN.departure_date, arrival)
        v1, v2 = gooding1990(SUN_MU_KM3_S2, earth.position_km, mars.position_km, duration)
        assert np.linalg.norm(v1 - earth.velocity_km_s) ** 2 == pytest.approx(
            candidate.c3_km2_s2, rel=1e-8
        )
        assert np.linalg.norm(v2 - mars.velocity_km_s) == pytest.approx(
            candidate.arrival_v_inf_km_s, rel=1e-8
        )
        state = propagate_two_body(
            earth.position_km, v1, np.linspace(0, duration, 121), SUN_MU_KM3_S2
        )
        r, v = state.positions_km, state.velocities_km_s
        assert np.linalg.norm(r[-1] - mars.position_km) < 0.2
        assert np.linalg.norm(v[-1] - v2) < 1e-7
        energy = np.sum(v * v, axis=1) / 2 - SUN_MU_KM3_S2 / np.linalg.norm(r, axis=1)
        h = np.cross(r, v)
        assert np.ptp(energy) / abs(energy[0]) < 1e-8
        assert np.max(np.linalg.norm(h - h[0], axis=1)) / np.linalg.norm(h[0]) < 1e-8
        if option == plan.selected:
            np.testing.assert_allclose(
                plan.trajectory.spacecraft.positions_km, r, atol=0.001, rtol=0
            )
            np.testing.assert_allclose(
                plan.trajectory.spacecraft_speed_km_s, np.linalg.norm(v, axis=1), atol=1e-7, rtol=0
            )
            assert plan.trajectory.endpoint_error_km == pytest.approx(
                np.linalg.norm(r[-1] - mars.position_km), abs=0.001
            )


def test_mars2033_decisions_against_jpl_horizons():
    """Check the decision with separate ephemerides and solver. See SCIENTIFIC_REVIEW.md."""
    with Path(__file__).with_name("horizons_mars2033.csv").open() as source:
        rows = csv.reader(source)
        next(rows)
        states = {(body, day): np.array(values, dtype=float) for body, day, *values in rows}
    delayed = build_mission_plan(DESIGN)
    nominal = build_mission_plan(
        replace(DESIGN, departure_date=date(2033, 4, 26), selected_arrival_date=None)
    )
    for option in [nominal.selected, *delayed.options]:
        c = option.candidate
        earth = states["399", c.departure_date]
        mars = states["499", c.arrival_date]
        dt = tdb_elapsed_seconds(
            date.fromisoformat(c.departure_date), date.fromisoformat(c.arrival_date)
        )
        v1, v2 = gooding1990(SUN_MU_KM3_S2, earth[:3], mars[:3], dt)
        c3 = np.linalg.norm(v1 - earth[3:]) ** 2
        v_inf = np.linalg.norm(v2 - mars[3:])
        circular = sqrt(42828.37362069909 / 3689.5)
        capture = sqrt(v_inf**2 + 2 * circular**2) - circular
        assert bool(c3 <= 8) == (option.c3_margin_km2_s2 >= 0)
        assert bool(capture <= 335 * 0.00980665 * log(3)) == (option.delta_v_margin_km_s >= 0)
        if option == delayed.selected:
            assert c3 == pytest.approx(7.97539061, abs=1e-6)
            assert abs(c3 - c.c3_km2_s2) < 0.001
            assert abs(v_inf - c.arrival_v_inf_km_s) < 0.0002


def test_delay_loses_the_original_arrival_and_retargeting_recovers_it():
    planned = replace(
        DESIGN, departure_date=date(2033, 4, 26), selected_arrival_date=DESIGN.arrival_start_date
    )
    nominal = build_mission_plan(planned).selected
    slipped = build_mission_plan(DESIGN)
    assert nominal.candidate.c3_km2_s2 == pytest.approx(7.74991, abs=0.0001)
    assert nominal.fits_budgets
    assert slipped.options[0].candidate.arrival_date == nominal.candidate.arrival_date
    assert slipped.options[0].c3_margin_km2_s2 < 0
    assert slipped.options[0].delta_v_margin_km_s < 0
    best_launch = min(slipped.options, key=lambda option: option.candidate.c3_km2_s2)
    assert best_launch.candidate.arrival_date == "2034-01-31"
    assert best_launch.capture_delta_v_km_s > slipped.selected.capture_delta_v_km_s


def test_periapsis_energy_and_rocket_equation_round_trip():
    plan = build_mission_plan(DESIGN)
    selected = plan.selected
    for mu, radius, burn, excess in [
        (
            398600.4418,
            6678.137,
            selected.injection_delta_v_km_s,
            selected.candidate.departure_v_inf_km_s,
        ),
        (
            42828.37362069909,
            3689.5,
            selected.capture_delta_v_km_s,
            selected.candidate.arrival_v_inf_km_s,
        ),
    ]:
        hyperbolic_speed = sqrt(mu / radius) + burn
        assert hyperbolic_speed**2 / 2 - mu / radius == pytest.approx(excess**2 / 2)
    ve = 335 * 9.80665 / 1000
    assert plan.available_delta_v_km_s == pytest.approx(ve * log(1800 / 600))
    final_mass = 1800 - selected.propellant_required_kg
    assert final_mass > 600
    assert 1800 / final_mass == pytest.approx(exp(selected.capture_delta_v_km_s / ve))
    assert selected.delta_v_margin_km_s == pytest.approx(ve * log(final_mass / 600))


def test_flyby_exact_limit_and_insufficient_propellant():
    target = build_mission_plan(DESIGN).selected.candidate.c3_km2_s2
    empty = replace(DESIGN, propellant_kg=0, c3_limit_km2_s2=target)
    assert not build_mission_plan(empty).selected.fits_budgets
    flyby = replace(empty, capture_altitude_km=None)
    result = build_mission_plan(flyby).selected
    assert result.fits_budgets
    assert result.capture_delta_v_km_s == result.propellant_required_kg == 0
    below = replace(flyby, c3_limit_km2_s2=target - 1e-8)
    assert not build_mission_plan(below).selected.fits_budgets


def test_midnight_and_leap_second_calendar():
    plan = build_mission_plan(replace(DESIGN, selected_arrival_date=date(2034, 1, 31)))
    assert plan.trajectory.epochs_utc[-1] == "2034-01-31T00:00:00Z"
    single = replace(
        DESIGN,
        departure_date=date(2016, 12, 1),
        arrival_start_date=date(2017, 1, 1),
        arrival_end_date=date(2017, 1, 1),
        selected_arrival_date=None,
    )
    track = build_mission_plan(single).trajectory
    epochs = Time([stamp[:-1] for stamp in track.epochs_utc], scale="utc").tdb
    np.testing.assert_allclose(
        (epochs - epochs[0]).sec, np.array(track.elapsed_days) * 86400, atol=0.501, rtol=0
    )
    assert track.elapsed_days[-1] * 86400 == pytest.approx(2678401.0008483, abs=2e-6)


@pytest.mark.parametrize(
    "change",
    [
        {"parking_altitude_km": 0},
        {"propellant_kg": -1},
        {"dry_mass_kg": 0},
        {"specific_impulse_s": float("nan")},
        {"c3_limit_km2_s2": float("inf")},
        {"capture_altitude_km": -1},
        {"selected_arrival_date": date(2034, 2, 6)},
        {"arrival_end_date": date(2034, 3, 1)},
        {"arrival_start_date": date(2033, 5, 7)},
    ],
)
def test_invalid_design(change):
    with pytest.raises(ValidationError):
        build_mission_plan(replace(DESIGN, **change))


@pytest.mark.parametrize("failed_tof", [265, 271])
def test_other_dates_survive_failed_propagation(monkeypatch, failed_tof):
    propagate = mission.build_earth_mars_trajectory

    def fail_one(departure, tof):
        if tof == failed_tof:
            raise PropagationError("Unavailable date")
        return propagate(departure, tof)

    monkeypatch.setattr(mission, "build_earth_mars_trajectory", fail_one)
    plan = build_mission_plan(DESIGN)
    assert len(plan.options) == 10 and len(plan.failed_arrivals) == 1
    assert plan.trajectory.tof_days == plan.selected.candidate.tof_days != failed_tof
    assert plan.reference_path_km is None


def test_plan_api():
    client = TestClient(app)
    payload = {k: v.isoformat() if isinstance(v, date) else v for k, v in asdict(DESIGN).items()}
    path = "/api/v1/missions/earth-mars/plan"
    response = client.post(path, json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["selected"]["fits_budgets"]
    assert data["selected"]["candidate"]["tof_days"] == 271
    assert data["trajectory"]["epochs_utc"][-1] == "2034-02-01T00:00:00Z"
    assert len(data["reference_path_km"]) == len(data["trajectory"]["epochs_utc"]) == 121
    assert client.post(path, json={**payload, "dry_mass_kg": 0}).status_code == 422
    assert client.post(path, json={**payload, "arrival_end_date": "9999-12-31"}).status_code == 422
