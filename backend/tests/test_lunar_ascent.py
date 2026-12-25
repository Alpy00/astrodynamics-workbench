"""Launch from the Moon: Apollo comparison, geometry, energy bookkeeping, failures, windows."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_ascent import (
    MOON_RADIUS_KM,
    MOON_ROTATION_RAD_S,
    AscentDesign,
    fly,
    launch_plane,
    orbit_normal,
    plan_lunar_ascent,
    site_direction,
    solve_ascent,
    target_normal,
)

FOOT_KM = 0.3048e-3
DESIGN = AscentDesign()


@pytest.fixture(scope="module")
def result():
    return plan_lunar_ascent(DESIGN)


def test_apollo_11_ascent_matches_the_published_plan():
    """NASA TN D-6846: 10 s rise, 6055.7 ft/s, 4966.7 lb and 438 s to 60 000 ft at 5535.6 ft/s."""
    exhaust = 311 * STANDARD_GRAVITY_KM_S2  # 311 s: published ascent-engine specific impulse
    published = 6055.7 * FOOT_KM
    propellant = 4966.7 * 0.45359237
    mass = propellant / (1 - np.exp(-published / exhaust))
    design = replace(
        DESIGN, mass_kg=mass, thrust_n=3500 * 4.4482216, isp_s=311, inclination_deg=179
    )
    normal, _ = launch_plane(site_direction(0.674, 23.473), target_normal(design))
    radius = MOON_RADIUS_KM + 60_000 * FOOT_KM
    law, burn = solve_ascent(design, normal, radius, 32.2 * FOOT_KM, 5535.6 * FOOT_KM)
    used = design.thrust_n / (exhaust * 1000) * burn
    assert -exhaust * np.log(1 - used / mass) == pytest.approx(published, rel=0.005)
    assert used == pytest.approx(propellant, rel=0.005)
    assert burn == pytest.approx(438, rel=0.015)
    # The solution really ends where it should.
    r, v, m, _ = fly(design, normal, law, burn)
    assert np.linalg.norm(r) == pytest.approx(radius, abs=1e-4)
    assert r[0] @ normal == pytest.approx(0, abs=1e-4)
    assert v[0] @ r[0] / radius == pytest.approx(32.2 * FOOT_KM, abs=1e-6)
    assert m[0] == pytest.approx(mass - used, rel=1e-9)


@pytest.mark.parametrize(
    ("latitude", "tilt", "heading"),
    [(0.0, 0.0, "north"), (43.06, 43.6, "north"), (-41.6, 120.0, "south"), (89.0, 90.0, "north")],
)
def test_free_target_plane_contains_the_site_when_possible(latitude, tilt, heading):
    design = replace(DESIGN, latitude_deg=latitude, inclination_deg=tilt, heading=heading)
    site, normal = site_direction(latitude, design.longitude_deg), target_normal(design)
    assert np.degrees(np.arccos(normal[2])) == pytest.approx(tilt, abs=1e-6)
    assert site @ normal == pytest.approx(0, abs=1e-9)
    motion = np.cross(normal, site)
    if tilt:
        assert (motion[2] > 0) == (heading == "north")
    # cos(tilt) = cos(latitude) · sin(azimuth), with azimuth from north through east.
    east = np.cross([0, 0, 1], site) / np.cos(np.radians(latitude))
    assert np.cos(np.radians(latitude)) * (motion @ east) == pytest.approx(np.cos(np.radians(tilt)))


def test_too_little_tilt_costs_a_second_turn():
    plan = plan_lunar_ascent(replace(DESIGN, latitude_deg=20, inclination_deg=5, mass_kg=4000))
    assert plan["tilt_change_deg"] == pytest.approx(15, abs=1e-6)
    turn = plan["burns"][-1]
    speed = np.sqrt(MOON_MU / (MOON_RADIUS_KM + 100)) * 1000
    assert turn["delta_v_m_s"] == pytest.approx(2 * speed * np.sin(np.radians(7.5)), abs=0.01)
    assert plan["azimuth_deg"] == pytest.approx(90, abs=1e-6)
    assert plan["outcome"] == "orbit"
    assert plan["reached"]["inclination_deg"] == pytest.approx(5, abs=1e-3)


def test_flight_reaches_the_round_target_orbit(result):
    flight = result["flight"]
    path, time = np.array(flight["position_km"]), np.array(flight["time_s"])
    assert result["outcome"] == "orbit"
    assert np.all(np.diff(time) >= 0)
    assert np.linalg.norm(path[0]) == pytest.approx(MOON_RADIUS_KM, abs=1e-3)
    lap = path[flight["phase_start"]["orbit"] :]
    assert np.linalg.norm(lap, axis=1) == pytest.approx(MOON_RADIUS_KM + 100, abs=1e-3)
    assert np.linalg.norm(np.cross(lap[0], lap[-1])) / 1837.4**2 < 1e-4  # one whole lap
    assert min(flight["altitude_km"]) >= -1e-3
    # The ground turns away below: the site ends a little further east.
    turn = np.degrees(MOON_ROTATION_RAD_S * time[-1])
    assert flight["moon_angle_deg"][-1] == pytest.approx(turn, abs=1e-3)


def test_speed_change_is_fully_accounted_for(result):
    losses = result["losses"]
    climb = result["burns"][0]
    assert sum(losses.values()) == pytest.approx(climb["delta_v_m_s"], abs=0.5)
    assert losses["gravity_m_s"] > 0 and losses["steering_m_s"] > 0
    left = DESIGN.propellant_kg - sum(burn["propellant_kg"] for burn in result["burns"])
    assert result["propellant_left_kg"] == pytest.approx(left, abs=0.05)


def test_mass_follows_the_constant_engine_flow():
    normal = target_normal(DESIGN)
    _, _, mass, _ = fly(DESIGN, normal, [0.8, -0.8, 0, 0], 300)
    flow = DESIGN.thrust_n / (DESIGN.isp_s * STANDARD_GRAVITY_KM_S2 * 1000)
    assert mass[0] == pytest.approx(DESIGN.mass_kg - 300 * flow)


def test_running_dry_falls_back_and_a_near_miss_stays_in_an_oval_orbit():
    dry = plan_lunar_ascent(replace(DESIGN, propellant_kg=1500))
    assert dry["outcome"] == "falls" and dry["propellant_left_kg"] < 0
    assert dry["flight"]["phase"][-1] == "fall"
    assert dry["flight"]["altitude_km"][-1] == pytest.approx(0, abs=4)
    climb = plan_lunar_ascent(DESIGN)["burns"][0]["propellant_kg"]
    short = plan_lunar_ascent(replace(DESIGN, propellant_kg=climb + 1))
    assert short["outcome"] == "unfinished"
    heights = short["flight"]["altitude_km"][short["flight"]["phase_start"]["orbit"] :]
    assert min(heights) == pytest.approx(18, abs=0.1) and max(heights) == pytest.approx(
        100, abs=0.1
    )


def test_waiting_ship_plane_passes_over_the_site_twice_a_month():
    design = replace(DESIGN, waiting_ship=True, node_longitude_deg=100, latitude_deg=30)
    plan = plan_lunar_ascent(design)
    assert len(plan["windows_days"]) == 2
    assert plan["waited_days"] == plan["windows_days"][0]
    assert plan["tilt_change_deg"] == 0
    # The orbit it reaches is the ship's own plane, which stays fixed while the Moon turns.
    flight = plan["flight"]
    lap = np.array(flight["position_km"][flight["phase_start"]["orbit"] :])
    node = 100 - 13.17635815 * plan["waited_days"]
    assert np.abs(lap @ orbit_normal(90, node)).max() < 0.05
    now = plan_lunar_ascent(replace(design, wait_for_plane=False))
    assert now["tilt_change_deg"] > 30 and now["outcome"] == "unfinished"


def test_weak_engines_are_refused_and_the_route_answers():
    with pytest.raises(ValidationError, match="lunar weight"):
        plan_lunar_ascent(replace(DESIGN, thrust_n=8000))
    client = TestClient(app)
    response = client.post(
        "/api/v1/lunar-ascent/plan",
        json={"latitude_deg": -89.45, "longitude_deg": -137, "orbit_altitude_km": 60},
    )
    assert response.status_code == 200
    data = response.json()
    flight = data["flight"]
    assert len(flight["time_s"]) == len(flight["phase"]) == len(flight["nose"])
    assert data["reached"]["inclination_deg"] == pytest.approx(90, abs=0.01)
    assert client.post("/api/v1/lunar-ascent/plan", json={"heading": "up"}).status_code == 422
    assert client.post("/api/v1/lunar-ascent/plan", json={"latitude_deg": 95}).status_code == 422
