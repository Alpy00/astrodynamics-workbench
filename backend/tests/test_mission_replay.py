"""Real flights: our path against JPL's tracked positions and NASA's published numbers."""

import json

import numpy as np
import pytest
from astropy.time import TimeDelta
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import apollo_11, mission_replay
from astrodynamics.coasting import coast
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, MOON_MU
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_transfer import inclination_deg, moon_pole, periapsis


@pytest.fixture(scope="module")
def replays():
    return {name: mission_replay.replay_mission(name) for name in mission_replay.MISSIONS}


@pytest.mark.parametrize(
    ("name", "typical", "largest"),
    [
        ("artemis-1", 40, 400),
        ("artemis-2", 20, 300),
        ("capstone", 60, 2000),
        ("chandrayaan-3", 10, 1300),
        # Its last coast ends in a pass of the Moon, where a small error grows fast.
        ("danuri", 200, 60_000),
    ],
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


def test_artemis_reaches_the_air_on_time(replays):
    # NASA: entry interface at 17:20:14 UTC (Artemis I) and 23:53 UTC (Artemis II).
    for name in ("artemis-1", "artemis-2"):
        row = replays[name]["table"][0]
        assert row["computed"] == pytest.approx(row["published"], abs=2), name
        end = replays[name]["earth_distance_km"][-1]
        assert end == pytest.approx(EARTH_RADIUS + 121.92, abs=1)


def test_burn_sizes_are_recovered(replays):
    burns = {e["name"]: e["speed_change_m_s"] for e in replays["artemis-1"]["events"]}
    assert burns["Into the distant orbit"] == pytest.approx(110.6, abs=1)
    assert burns["Engine burn for home"] == pytest.approx(293, abs=5)
    assert replays["artemis-2"]["events"][2]["speed_change_m_s"] == pytest.approx(388, abs=8)


def test_apollo_11_fits_what_nasa_published(replays):
    rows = {row["label"]: row for row in replays["apollo-11"]["table"]}
    for label, row in rows.items():
        # The trip home starts from a circle, not from the slightly oval orbit of the real flight.
        margin = 4e-3 if label == "Burn that sends the crew home" else 2e-3
        assert row["computed"] == pytest.approx(row["published"], rel=margin), label
    # These two were never used by the fit.
    assert not rows["Speed at the top of the atmosphere"]["used_as_input"]
    assert rows["Speed at the top of the atmosphere"]["computed"] == pytest.approx(36_194.4, abs=20)
    assert rows["Speed at the Moon on arrival"]["computed"] == pytest.approx(8250, abs=2)
    assert replays["apollo-11"]["summary"]["injection_change_m_s"] < 1.5


def test_apollo_11_stored_solution_still_solves_the_flight():
    solution = mission_replay._apollo_solution()
    start = apollo_11.injection_state()
    c3 = start[3:] @ start[3:] - 2 * EARTH_MU / np.linalg.norm(start[:3])
    assert c3 == pytest.approx(-14_979_133 * apollo_11.FOOT_KM**2, abs=1e-4)  # Published C3.
    arrival = apollo_11.outbound(solution["adjustment_m_s"])[-1]
    r, v = apollo_11.moon_relative(apollo_11.ORBIT_INSERTION - apollo_11.TLI, arrival)
    # The real burn began behind the Moon, on the way down to the lowest point.
    assert r @ v < 0
    low, wait = periapsis(r[None], v[None], MOON_MU)
    assert low[0] - apollo_11.MOON_RADIUS_KM == pytest.approx(60 * 1.852, abs=0.5)
    assert 200 < wait[0] < 240
    # The page tells that the plane is off by about three degrees.
    pole = moon_pole(apollo_11.LAUNCH + TimeDelta(apollo_11.ORBIT_INSERTION, format="sec"))
    tilt = inclination_deg(r[None], v[None], pole)[0]
    assert abs(tilt - apollo_11.ARRIVAL_INCLINATION_DEG) == pytest.approx(3, abs=0.2)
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


def test_new_tours_predict_flybys_and_burns(replays):
    limits = {"rosetta": 0.02, "cassini": 0.15}
    for name, limit in limits.items():
        for item in replays[name]["flybys"]:
            assert item["relative_in_km_s"] == pytest.approx(item["relative_out_km_s"], rel=0.02)
            assert item["implied_distance_km"] == pytest.approx(
                item["tracked_distance_km"], rel=limit
            ), (name, item["utc"])
        assert replays[name]["summary"]["typical_miss_percent"] < 0.5
    # Mars slowed Rosetta down on purpose; every other flyby sped it up.
    gains = [
        f["sun_speed_after_km_s"] - f["sun_speed_before_km_s"] for f in replays["rosetta"]["flybys"]
    ]
    assert [gain > 0 for gain in gains] == [True, False, True, True]
    burns = {name: replays[name]["engine_burns"] for name in ("rosetta", "cassini", "tianwen-1")}
    assert burns["cassini"][0]["computed_m_s"] == pytest.approx(450, rel=0.02)
    assert burns["tianwen-1"][0]["computed_m_s"] == pytest.approx(312.3, rel=0.01)
    assert burns["rosetta"][3]["computed_m_s"] == pytest.approx(780, rel=0.02)  # ESA: about 780.
    for rows in burns.values():
        for row in rows:
            assert abs(row["computed_m_s"] - row["tracked_m_s"]) < 100
    for name in ("hope", "tianwen-1"):
        assert replays[name]["summary"]["typical_miss_percent"] < 0.1


def test_roadster_coasts_past_mars(replays):
    result = replays["roadster"]
    assert result["summary"]["typical_miss_percent"] < 1.5
    assert result["summary"]["lap_days"] == pytest.approx(557, abs=2)
    event = next(item for item in result["events"] if item["name"] == "Passing Mars")
    # JPL: 0.0495 au on 7 October 2020.
    assert float(event["text"].split()[0]) == pytest.approx(7.4, abs=0.4)


def test_hayabusa2_engine_push(replays):
    result = replays["hayabusa2"]
    # JAXA: about 1015 m/s on the way out and about 1.3 km/s for the round trip.
    assert result["summary"]["outward_push_m_s"] == pytest.approx(1015, rel=0.03)
    total = result["engine"]["total_m_s"]
    assert total[-1] == pytest.approx(1300, rel=0.05)
    assert np.all(np.diff(total) >= 0)
    assert result["summary"]["missed_ryugu_km"] > 1e6
    assert len(result["without_engine_au"]) == len(result["craft_au"])


def test_company_landers_fit_what_was_published(replays):
    hakuto = {row["label"]: row for row in replays["hakuto-r"]["table"]}
    days = hakuto["Days from the Earth to the Moon"]
    assert not days["used_as_input"] and days["computed"] == pytest.approx(99.7, rel=0.03)
    far = hakuto["Farthest from the Earth"]
    assert not far["used_as_input"] and far["computed"] == pytest.approx(1_376_000, rel=0.08)
    im = {row["label"]: row for row in replays["im-1"]["table"]}
    assert not im["Braking at the Moon"]["used_as_input"]
    assert im["Braking at the Moon"]["computed"] == pytest.approx(800, rel=0.03)
    for name, low in (("hakuto-r", 100), ("im-1", 92)):
        # The stored start state still arrives at the published height.
        height = {r["label"]: r for r in replays[name]["table"]}["Lowest height over the Moon"]
        assert height["computed"] == pytest.approx(low, abs=0.5)
        assert any("not a record" in line for line in replays[name]["notices"])


def test_stored_lander_solution_repeats():
    solved = mission_replay.solve_published("im-1")
    stored = mission_replay._published_solutions()["im-1"]
    assert solved["state"] == pytest.approx(stored["state"], rel=1e-5)
    assert solved["flight_days"] == pytest.approx(stored["flight_days"], rel=1e-6)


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
            near = max(0.6, 2 * result["days"][-1] / count)
            assert result["days"][event["index"]] == pytest.approx(event["day"], abs=near), name
        json.dumps(result, allow_nan=False)


def test_route():
    client = TestClient(app)
    response = client.post("/api/v1/missions/replay", json={"mission": "apollo-11"})
    assert response.status_code == 200 and response.json()["mission"] == "apollo-11"
    assert client.post("/api/v1/missions/replay", json={"mission": "x"}).status_code == 422
    with pytest.raises(ValidationError):
        mission_replay.replay_mission("apollo-18")
