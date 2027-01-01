"""Errors found in the full review of 1 January 2027. Every test failed before its fix."""

from contextlib import suppress
from dataclasses import replace
from datetime import date

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import (
    asteroid_deflection,
    atmospheric_entry,
    cislunar,
    conjunction,
    docking,
    earth_observation,
    eclipse_power,
    gravity_assist,
    launch,
    lunar_ascent,
    lunar_landing,
    orbit_determination,
    orbit_gallery,
    orbit_lifetime,
    satellite_passes,
    spacecraft_budget,
)
from astrodynamics.dispersion import DispersionStudy, simulate_dispersion
from astrodynamics.earth_labs import EARTH_MU, MOON_MU, EarthOrbit
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.kepler import propagate_universal
from astrodynamics.orbital_elements import (
    analyze_cartesian_state,
    cartesian_state_to_elements,
)

client = TestClient(app)


# Orbits and planets


@pytest.mark.parametrize(("speed", "seconds"), [(20.0, 1e5), (20.0, -1e6), (12.0, 1e7)])
def test_long_hyperbolic_arcs_converge_and_come_back(speed, seconds):
    start = np.array([[7000.0, 0, 0, 1, speed, 2]])
    there = propagate_universal(start, seconds, EARTH_MU)
    back = propagate_universal(there, -seconds, EARTH_MU)
    assert np.allclose(back, start, atol=1e-3)


def test_falling_almost_straight_is_an_ellipse():
    elements = cartesian_state_to_elements([7000, 0, 0], [0, 0.0005, 0], EARTH_MU)
    assert elements.orbit_type == "elliptic"
    assert elements.semi_major_axis_km == pytest.approx(3500, rel=1e-6)
    assert elements.apoapsis_radius_km == pytest.approx(7000, rel=1e-6)
    fast = cartesian_state_to_elements([7000, 0, 0], [20, 1e-4, 0], EARTH_MU)
    assert fast.orbit_type == "hyperbolic"


def test_the_drawn_hyperbola_reaches_the_spacecraft():
    state = np.array([60_000.0, 30_000, 0]), np.array([9.0, 4.2, 0])
    drawn = np.array(analyze_cartesian_state(*state, EARTH_MU).orbit.positions_km)
    gap = np.linalg.norm(np.diff(drawn, axis=0), axis=1).max()
    assert np.linalg.norm(drawn - state[0], axis=1).min() <= gap


def test_venus_flyby_search_finds_the_deepest_valley():
    """No whole-day neighbour within ten days is cheaper."""
    found = gravity_assist.search_gravity_assist(
        date(2029, 12, 1), date(2030, 3, 31), (120, 200), (180, 260), 10
    )["best"]
    assert found["total_delta_v_km_s"] == pytest.approx(7.6601, abs=1e-3)
    search = gravity_assist._Search(300.0)
    start = date.fromisoformat(found["departure_date"]).toordinal()
    for a, b, c in np.ndindex(7, 7, 7):
        other = search.candidate(
            date.fromordinal(start + 3 * (a - 3)),
            found["leg_1_days"] + 3 * (b - 3),
            found["leg_2_days"] + 3 * (c - 3),
        )
        assert other is None or other.total_delta_v_km_s >= found["total_delta_v_km_s"] - 1e-9


def test_corrections_survive_half_a_lap_or_say_so():
    ordinary = simulate_dispersion(DispersionStudy(date(2033, 5, 6), 292))
    assert ordinary["stages"]["two_corrections"]["corridor_fraction"] > 0.05
    with pytest.raises(PropagationError, match="half a lap"):
        simulate_dispersion(DispersionStudy(date(2033, 5, 6), 293))


# The Moon


def test_drift_is_measured_at_whole_steps_of_the_lap():
    """A quarter of a lap more must not compare two different places of the orbit."""
    for laps, largest in ((1.25, 6), (2.25, 43), (3.75, 107)):
        design = cislunar.CislunarDesign(drift_periods=laps)
        _, orbit, _ = cislunar._select(design)
        drift = cislunar._drift(orbit, design)
        assert max(drift["deviation_km"]) == pytest.approx(largest, abs=1)
        assert (drift["days_to_100_km"] is None) == (largest < 100)


def test_the_frozen_twin_differs_only_in_its_direction():
    drift = orbit_gallery.explore_orbit("frozen")["drift"]
    assert drift["ordinary"]["impact_day"] == pytest.approx(53.5, abs=1)


ASCENT = lunar_ascent.AscentDesign(
    launch_utc="2028-03-05T12:00:00Z",
    orbit_altitude_km=110,
    inclination_deg=179,
    insertion_altitude_km=18.3,
)


@pytest.mark.parametrize(
    ("change", "outcome"),
    [
        ({"orbit_altitude_km": 1000}, "unfinished"),
        ({"propellant_kg": 2240}, "unfinished"),
        ({"propellant_kg": 2230}, "falls"),
        ({"propellant_kg": 50}, "falls"),  # empty before the climb has begun
    ],
)
def test_an_ascent_falls_only_when_its_orbit_meets_the_ground(change, outcome):
    result = lunar_ascent.plan_lunar_ascent(replace(ASCENT, **change))
    assert result["outcome"] == outcome
    low = result["insertion"]["orbit_km"][0]
    assert (low < 0) == (outcome == "falls")
    coasting = result["flight"]["altitude_km"][result["engine_off_index"] :]
    assert min(coasting) == pytest.approx(max(low, 0), abs=0.2)


@pytest.mark.parametrize(("tilt", "count"), [(0, 1), (30, 1), (31, 2)])
def test_launch_windows_when_the_plane_only_touches_the_site(tilt, count):
    design = lunar_ascent.AscentDesign(
        latitude_deg=min(tilt, 30), longitude_deg=0, inclination_deg=tilt, waiting_ship=True
    )
    windows = lunar_ascent.launch_windows(design)
    assert len(windows) == count
    assert np.abs(lunar_ascent.plane_distance_deg(design, np.array(windows))).max() < 0.02


@pytest.mark.parametrize("change", [{"isp_s": 316.0}, {"isp_s": 311.0}, {"max_thrust_n": 3100.0}])
def test_landing_search_is_as_good_as_a_dense_grid(change):
    design = replace(lunar_landing.LandingDesign(), **change)
    duration, angle = np.meshgrid(np.linspace(380, 600, 40), np.radians(np.linspace(11, 18, 40)))
    flown = lunar_landing._braking(
        design, lunar_landing._pdi_state(design), duration.ravel(), np.pi + angle.ravel()
    )
    good = (flown["position_error_km"] < lunar_landing.POSITION_TOLERANCE_KM) & ~flown["impacted"]
    assert lunar_landing._search(design)[2] >= flown["m"][good].max() - 0.01


# Around the Earth


@pytest.mark.parametrize(
    ("miss", "sigma", "radius"),
    [
        ((60, 0), (0.3, 0.3), 100),
        ((99.5, 0), (1, 2), 100),
        ((30, 20), (5, 300), 50),
        ((110, 0), (5, 5), 100),
        ((60, 120), (90, 410), 15),
    ],
)
def test_collision_probability_against_random_points(miss, sigma, radius):
    """Both positions are drawn from their own errors, without the covariance of the program."""
    turn = np.array([[np.cos(0.4), -np.sin(0.4)], [np.sin(0.4), np.cos(0.4)]])
    points = np.random.default_rng(3).normal(size=(1_000_000, 2)) * sigma @ turn.T + miss
    share = np.mean(np.hypot(*points.T) < radius)
    covariance = turn @ np.diag(np.square(sigma, dtype=float)) @ turn.T
    found = conjunction.collision_probability(np.array(miss, dtype=float), covariance, radius)
    assert found == pytest.approx(share, abs=4 * np.sqrt(share * (1 - share) / 1e6) + 1e-9)
    assert conjunction.dilution_curve(np.array(miss, float), covariance, radius)[1].max() <= 1


def test_the_worst_cloud_lies_inside_the_curve():
    design = conjunction.ConjunctionDesign(
        miss_radial_m=5000, primary_sigma_m=(3, 3, 3), secondary_sigma_m=(3, 3, 3)
    )
    curve = conjunction.assess_conjunction(design)["dilution"]
    assert 0 < int(np.argmax(curve["pc"])) < len(curve["pc"]) - 1


def test_the_burn_is_checked_at_the_same_encounter():
    wide = (300.0, 10_000.0, 300.0)
    plan = conjunction.assess_conjunction(
        conjunction.ConjunctionDesign(
            primary_sigma_m=wide, secondary_sigma_m=wide, hard_body_radius_m=100, pc_threshold=1e-5
        )
    )["maneuver"]["chosen"]
    assert abs(plan["exact_tca_shift_s"]) < 10
    assert np.allclose(plan["exact_miss_m"], plan["linear_miss_m"], atol=5)


def test_solar_activity_counts_once():
    curves = [
        orbit_lifetime.plan_orbit_lifetime(orbit_lifetime.LifetimeDesign(density_factor=factor))
        for factor in (1.0, 3.0)
    ]
    assert curves[0]["curve"] == curves[1]["curve"]
    high = curves[1]["curve"]["lifetime_years"]["high"]
    at = curves[1]["curve"]["altitude_km"].index(550)
    assert curves[1]["lifetime_years"] == pytest.approx(high[at], rel=1e-3)


def test_an_object_too_heavy_for_the_air_gets_an_answer():
    result = orbit_lifetime.plan_orbit_lifetime(
        orbit_lifetime.LifetimeDesign(
            perigee_altitude_km=800, apogee_altitude_km=5000, mass_kg=10_000, drag_area_m2=0.05
        )
    )
    assert result["disposal"] is None and result["direct_deorbit"]["delta_v_m_s"] > 100


def test_battery_size_does_not_depend_on_where_the_lap_begins():
    sizes = []
    for start in range(0, 360, 60):
        orbit = EarthOrbit(
            perigee_altitude_km=500, apogee_altitude_km=500, true_anomaly_deg=start,
            duration_hours=1.6, samples=200,
        )  # fmt: skip
        result = eclipse_power.analyze_eclipse_power(orbit, eclipse_power.PowerSystem())
        sizes.append(result["sizing"]["battery_wh"])
    assert max(sizes) / min(sizes) < 1.01


def test_charge_is_compared_at_the_same_place_of_the_lap():
    """A study that ends in the shadow is not a battery that runs down."""
    orbit = EarthOrbit(perigee_altitude_km=500, apogee_altitude_km=500, duration_hours=8)
    system = eclipse_power.PowerSystem(array_area_m2=3, battery_wh=400)
    result = eclipse_power.analyze_eclipse_power(orbit, system)
    assert abs(result["lap_change_wh"]) < 0.01 * system.load_w * result["period_s"] / 3600
    weak = eclipse_power.analyze_eclipse_power(orbit, replace(system, array_area_m2=1))
    assert weak["lap_change_wh"] < -10 or weak["unmet_energy_wh"] > 0


def test_highest_point_of_a_pass_lies_between_the_samples():
    elements = satellite_passes.CircularOrbit().elements("2027-01-01T00:00:00Z")
    station = GroundStation(41.0, 29.0, 0.0, 10.0)
    found = satellite_passes.find_passes(elements, station, "2027-01-01T00:00:00Z", 3)["passes"]
    for item in found:
        assert item["peak_elevation_deg"] >= max(item["path"]["elevation_deg"]) - 0.06
        assert len(item["path"]["dark_sky"]) == len(item["path"]["seen"])
    shift = satellite_passes._highest(lambda t: 90 - abs(t - 12.34), np.arange(0, 30, 5.0), 2)
    assert shift == pytest.approx(12.34, abs=0.05)


def test_waiting_below_the_station_costs_propellant():
    burns = {
        side: {b["name"]: b["delta_v_m_s"] for b in docking.plan_docking(
            docking.DockingDesign(side=side, near_m=250))["burns"]}
        for side in ("below", "behind")
    }  # fmt: skip
    assert burns["below"]["Hold still below the station"] == pytest.approx(0.285, abs=0.01)
    assert "Hold still below the station" not in burns["behind"]


def test_one_short_pass_is_refused_and_two_are_enough():
    with pytest.raises(ValidationError, match="do not fix the orbit"):
        orbit_determination._estimate(orbit_determination.TrackingDesign(tracking_hours=1))
    found = orbit_determination._estimate(orbit_determination.TrackingDesign(tracking_hours=2))
    assert np.all(np.array(found["sigma_epoch"]["position_rtn_m"]) > 0)


def test_no_picture_from_the_horizon_and_days_of_the_place():
    design = earth_observation.ObservationDesign(
        place=GroundStation(40.7, -74.0, 0.0), altitude_km=1000, max_look_deg=60
    )
    flight = earth_observation.Flight(design)
    passes = earth_observation._passes(design, flight, design.max_look_deg)
    assert passes["elevation"].min() >= 9.9
    result = earth_observation.analyze_observation(replace(design, altitude_km=500))
    utc = date.fromisoformat(result["epoch_utc"][:10])
    assert (utc - date.fromisoformat(result["first_day"])).days in (0, 1)
    assert result["epoch_utc"][11:13] >= "05" or result["first_day"] < result["epoch_utc"][:10]


# Spacecraft


def test_a_very_wide_miss_has_a_passage():
    passage = asteroid_deflection._passage(
        np.array([0.0, 3e6, 0]), 0.0, np.array([15.0, 0, 0]), 48.0
    )
    assert np.linalg.norm(passage["position_km"], axis=1).min() == pytest.approx(3e6, rel=0.01)


@pytest.mark.parametrize(("start", "lean"), [(10.0, 2.54), (20.0, 8.76)])
def test_the_best_lean_is_found_wherever_it_lies(start, lean):
    design = replace(launch.LaunchDesign(), lean_start_s=start)
    best = launch.analyze_launch(design)["best"]
    assert best["lean_deg"] == pytest.approx(lean, abs=0.05)
    first, last = best["window_deg"]
    low, _ = launch._low_points(design, [first - 0.01, first + 0.002, last - 0.002, last + 0.01])
    assert list(low >= launch.SAFE_PERIGEE_KM) == [False, True, True, False]


def test_a_low_orbit_is_not_a_crash():
    flight = launch.analyze_launch(replace(launch.LaunchDesign(), lean_deg=2.39))["flights"][0]
    assert flight["outcome"] == "low" and flight["down_s"] is None
    assert launch.LAP_PERIGEE_KM <= flight["low_km"] < launch.SAFE_PERIGEE_KM


def test_lift_can_throw_a_steeper_capsule_out():
    design = atmospheric_entry.EntryDesign(lift_to_drag=1.0)
    safe = atmospheric_entry.analyze_entry(design)["corridor"]
    assert safe["steep_edge"] == "skip"
    inside = np.linspace(0.5, safe["steep_deg"], 12)
    flights = atmospheric_entry.fly(7.8, [*inside, safe["steep_deg"] + 0.1],
                                    design.ballistic_kg_m2, 1.0)  # fmt: skip
    assert list(flights["outcome"]) == ["down"] * 12 + ["out"]


def test_entry_edges_name_their_reason_and_one_degree_is_flown():
    entry = atmospheric_entry.EntryDesign
    assert atmospheric_entry.analyze_entry(entry())["corridor"]["steep_edge"] == "load"
    gentle = atmospheric_entry.analyze_entry(entry(limit_g=100.0))["corridor"]
    assert gentle["steep_edge"] == "none" and gentle["steep_deg"] == 30
    steep = atmospheric_entry.analyze_entry(entry(angles_deg=(4, 29.5, 30)))
    assert steep["one_degree_steeper_km"] == pytest.approx(7.3, abs=0.5)


def test_a_heavy_steep_entry_has_converged():
    coarse, fine = (
        atmospheric_entry.fly(12.0, [30.0], 15_000, step_s=step)["load_g"].max()
        for step in (0.5, 0.02)
    )
    assert coarse == pytest.approx(fine, rel=2e-3)


def test_budget_survives_low_frequencies_and_heavy_frames():
    design = spacecraft_budget.BudgetDesign(frequency_ghz=1.0, antenna_m=0.5)
    study = spacecraft_budget.analyze_budget(design)["antenna_study"]
    assert study["radio_w"][0] is None and study["radio_w"][-1] > 0
    heavy = replace(design, structure_percent=91, mass_margin_percent=0)
    with suppress(ValidationError):  # a readable refusal is fine, a crash is not
        spacecraft_budget.analyze_budget(heavy)


# The server


def test_broken_numbers_get_a_readable_refusal():
    for number in ("NaN", "1e999", "1e300"):
        body = (
            '{"position_km": [7000, 0, 0], "velocity_km_s": [0, 7.5, 1],'
            f'"gravitational_parameter_km3_s2": {number}}}'
        )
        response = client.post(
            "/api/v1/orbital-elements/state-to-elements",
            content=body,
            headers={"Content-Type": "application/json"},
        )
        assert response.status_code == 422, number
        assert response.json()["detail"][0]["loc"][-1] == "gravitational_parameter_km3_s2"


def test_an_unexpected_error_reaches_the_page(monkeypatch):
    def broken(_design):
        raise RuntimeError("secret detail")

    monkeypatch.setattr("api.routes.advanced.analyze_launch", broken)
    response = TestClient(app).post(
        "/api/v1/launch/analyze", json={}, headers={"Origin": "http://localhost:3000"}
    )
    assert response.status_code == 500
    assert "secret" not in response.text and response.json()["detail"]
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_rain_at_an_unknown_height_is_told():
    body = {
        "stations": [
            {"name": "Mine", "latitude_deg": 39.123, "longitude_deg": 41.456, "rain_mm_h": 20}
        ]
    }
    told = client.post("/api/v1/link-budget/analyze", json=body).json()["notices"]
    assert any("sea level" in notice for notice in told)


def test_moon_gravity_is_the_same_everywhere():
    assert pytest.approx(4902.8, abs=0.1) == MOON_MU
