"""Real flights: our path against JPL's tracked positions and NASA's published numbers."""

import json

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import apollo_11, mission_replay
from astrodynamics.coasting import coast
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_transfer import periapsis


@pytest.fixture(scope="module")
def replays():
    return {name: mission_replay.replay_mission(name) for name in mission_replay.MISSIONS}


@pytest.mark.parametrize(
    ("name", "typical", "largest"),
    [("artemis-1", 40, 400), ("artemis-2", 20, 300), ("capstone", 60, 2000)],
)
def test_gravity_alone_follows_the_tracked_path(replays, name, typical, largest):
    summary = replays[name]["summary"]
    assert summary["typical_miss_km"] < typical
    assert summary["largest_miss_km"] < largest
    assert summary["longest_coast_days"] > 3


def test_flybys_match_published_distances(replays):
    # NASA: Artemis II came within 8282 km of the Moon's centre and 413146 km from the Earth's.
    closest = replays["artemis-2"]["passes"][0]["altitude_km"] + mission_replay.MOON_RADIUS_KM
    assert closest == pytest.approx(8282, abs=5)
    assert replays["artemis-2"]["summary"]["farthest_from_earth_km"] == pytest.approx(
        413_146, abs=20
    )
    # NASA: Artemis I passed about 130 km above the surface on the way out and home.
    heights = [item["altitude_km"] for item in replays["artemis-1"]["passes"]]
    assert heights == pytest.approx([130, 128], abs=3)


def test_burn_sizes_are_recovered(replays):
    burns = {e["name"]: e["speed_change_m_s"] for e in replays["artemis-1"]["events"]}
    assert burns["Into the distant orbit"] == pytest.approx(110.6, abs=1)
    assert burns["Engine burn for home"] == pytest.approx(293, abs=5)
    assert replays["artemis-2"]["events"][2]["speed_change_m_s"] == pytest.approx(388, abs=8)


def test_apollo_11_fits_what_nasa_published(replays):
    rows = {row["label"]: row for row in replays["apollo-11"]["table"]}
    for row in rows.values():
        assert row["computed"] == pytest.approx(row["published"], rel=2e-3), row["label"]
    # These two were never used by the fit.
    assert not rows["Speed at the top of the atmosphere"]["used_as_input"]
    assert rows["Speed at the top of the atmosphere"]["computed"] == pytest.approx(36_194.4, abs=20)
    assert rows["Speed at the Moon on arrival"]["computed"] == pytest.approx(8250, abs=10)
    assert replays["apollo-11"]["summary"]["injection_change_m_s"] < 6


def test_apollo_11_stored_solution_still_solves_the_flight():
    solution = mission_replay._apollo_solution()
    start = apollo_11.injection_state()
    c3 = start[3:] @ start[3:] - 2 * EARTH_MU / np.linalg.norm(start[:3])
    assert c3 == pytest.approx(-14_979_133 * apollo_11.FOOT_KM**2, abs=1e-4)  # Published C3.
    arrival = apollo_11.outbound(solution["adjustment_m_s"])[-1]
    r, _ = apollo_11.moon_relative(apollo_11.ORBIT_INSERTION - apollo_11.TLI, arrival)
    height = np.linalg.norm(r) - apollo_11.MOON_RADIUS_KM
    assert height == pytest.approx(86.7 * apollo_11.NAUTICAL_MILE_KM, abs=0.5)
    home = apollo_11.RETURN_BURN - apollo_11.TLI
    leave = apollo_11.lunar_state(
        home,
        np.array(solution["normal"]),
        solution["return_angle_rad"],
        solution["orbit_radius_km"],
        solution["return_burn_km_s"],
    )
    entry = apollo_11.fly(leave, home, apollo_11.END_S)
    perigee = periapsis(entry[None, :3], entry[None, 3:], EARTH_MU)[0][0]
    # Solved with the ellipse six hours before entry; the bulge and the Moon move it slightly.
    assert perigee == pytest.approx(EARTH_RADIUS + 40, abs=4)
    height = apollo_11.altitude_and_speed(apollo_11.END_S, entry)[0] * apollo_11.NAUTICAL_MILE_KM
    assert height == pytest.approx(apollo_11.ENTRY_ALTITUDE_KM, abs=2)


def test_coasting_round_trip():
    start = apollo_11.injection_state()
    there = coast(apollo_11.ephemeris(), start, 0.0, 86_400.0)(86_400.0)
    back = coast(apollo_11.ephemeris(), there, 86_400.0, 0.0)(0.0)
    assert np.linalg.norm(back[:3] - start[:3]) < 0.05


def test_voyager_legs_predict_the_flybys(replays):
    flybys = {item["body"]: item for item in replays["voyager-2"]["flybys"]}
    for item in flybys.values():
        # A flyby cannot change the speed relative to the planet.
        assert item["relative_in_km_s"] == pytest.approx(item["relative_out_km_s"], rel=0.02)
        assert item["sun_speed_after_km_s"] > item["sun_speed_before_km_s"]
        assert item["implied_distance_km"] == pytest.approx(item["tracked_distance_km"], rel=0.05)
    assert replays["voyager-2"]["summary"]["typical_miss_percent"] < 0.2
    assert replays["perseverance"]["summary"]["typical_miss_percent"] < 0.1


def test_implied_flyby_radius_inverts_a_known_hyperbola():
    mu, radius, speed = 1e5, 9000.0, 6.0
    half = np.arcsin(1 / (1 + radius * speed**2 / mu))
    turn = 2 * half
    incoming = np.array([speed, 0, 0])
    outgoing = speed * np.array([np.cos(turn), np.sin(turn), 0])
    found, bend = mission_replay.implied_flyby_radius(incoming, outgoing, mu)
    assert found == pytest.approx(radius) and bend == pytest.approx(np.degrees(turn))


def test_paths_and_events_line_up(replays):
    for name, result in replays.items():
        count = len(result["days"])
        path = result["craft_km" if result["kind"] == "moon" else "craft_au"]
        assert len(path) == len(result["speed_km_s"]) == count, name
        assert np.all(np.diff(result["days"]) >= 0), name
        for event in result["events"]:
            assert 0 <= event["index"] < count
            assert result["days"][event["index"]] == pytest.approx(event["day"], abs=0.6), name
        json.dumps(result, allow_nan=False)


def test_route():
    client = TestClient(app)
    response = client.post("/api/v1/missions/replay", json={"mission": "apollo-11"})
    assert response.status_code == 200 and response.json()["mission"] == "apollo-11"
    assert client.post("/api/v1/missions/replay", json={"mission": "x"}).status_code == 422
    with pytest.raises(ValidationError):
        mission_replay.replay_mission("apollo-18")
