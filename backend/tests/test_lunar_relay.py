"""Relays between a team on the Moon and the Earth: both legs, breakdowns and causes of silence."""

from dataclasses import replace

import erfa
import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import MOON_MU, parse_epoch
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.lunar_landing import site_light
from astrodynamics.lunar_relay import (
    MOON_RADIUS_KM,
    RelayDesign,
    RelayRadio,
    Scene,
    analyze_lunar_relay,
    clearance_deg,
    height_deg,
    relay_service,
)
from astrodynamics.sun_earth_moon import days, icrs_to_ecliptic
from astrodynamics.windows import find_gaps, total_seconds, windows_above

client = TestClient(app)
ISTANBUL = ("Istanbul", GroundStation(41.01, 28.98))
CALIFORNIA = ("Los Angeles", GroundStation(34.05, -118.24))
SYDNEY = ("Sydney", GroundStation(-33.87, 151.21))
WORLD = [ISTANBUL, CALIFORNIA, SYDNEY]


@pytest.fixture(scope="module")
def month():
    """Three relays, three continents, 28 days."""
    return analyze_lunar_relay(RelayDesign(), WORLD)


def test_one_relay_needs_both_legs_at_the_same_moment():
    # Relay A only sees the team, relay B only the Earth: nothing gets through.
    whole, never = [(0, 100)], []
    lost = relay_service([whole, never], [whole, never], [never, whole], [never, whole], 100)
    assert lost["windows"] == []
    assert lost["service_fraction"] == 0
    assert lost["longest_gap_s"] == 100
    assert lost["reasons_s"] == {"relay": 0, "signal": 0, "moon": 100, "station": 0}


def test_two_working_relays_count_once():
    a, b, whole = [(0, 60)], [(40, 80)], [(0, 100)]
    both = relay_service([a, b], [a, b], [whole, whole], [whole, whole], 100)
    assert both["windows"] == [(0, 80)]
    assert both["service_fraction"] == pytest.approx(0.8)
    assert both["silence"] == [(80, 100, "relay")]


def test_every_silent_moment_has_the_first_reason_that_applies():
    result = relay_service(
        near=[[(10, 100)]],
        team=[[(20, 100)]],
        clear=[[(0, 60)]],
        earth=[[(30, 50)]],
        duration_s=100,
    )
    assert result["windows"] == [(30, 50)]
    assert result["silence"] == [
        (0, 10, "relay"),
        (10, 20, "signal"),
        (20, 30, "station"),
        (50, 60, "station"),
        (60, 100, "moon"),
    ]
    assert result["longest_gap"] == {"start_s": 50, "end_s": 100, "open": True}


PATHFINDER = RelayDesign(
    site_minimum_elevation_deg=0,
    relays=1,
    perilune_altitude_km=5740 * (1 - 0.58) - MOON_RADIUS_KM,
    apolune_altitude_km=5740 * (1 + 0.58) - MOON_RADIUS_KM,
    inclination_deg=54.856,
    argument_of_perilune_deg=86.322,
    duration_days=13,
)


@pytest.mark.parametrize(
    ("latitude", "longitude", "mean_h", "longest_h"),
    [(-90, 0, 2.53, 2.58), (-74.5, 135, 2.68, 2.83), (90, 0, 10.42, 10.50)],
)
def test_published_gaps_of_lunar_pathfinder(latitude, longitude, mean_h, longest_h):
    """SSTL Lunar Pathfinder Service Guide V004: orbit from 3.4.3, down times from user cases 1-3.

    The guide gives no start date and no lowest angle, so an exact match is not expected.
    """
    assert PATHFINDER.semi_major_axis_km == pytest.approx(5740)
    assert PATHFINDER.perilune_altitude_km == pytest.approx(673, abs=1)
    assert PATHFINDER.apolune_altitude_km == pytest.approx(7331, abs=1)
    design = replace(PATHFINDER, site_latitude_deg=latitude, site_longitude_deg=longitude)
    seen = analyze_lunar_relay(design, [ISTANBUL])["relays"][0]["team_windows"]
    gaps = np.diff(find_gaps(seen, 13 * 86400))[1:-1] / 3600
    assert np.mean(gaps) == pytest.approx(mean_h, abs=0.12)
    assert np.max(gaps) == pytest.approx(longest_h, abs=0.18)


def test_short_passes_are_not_missed():
    """Just above the horizon of the north pole, against a plain scan every 20 s."""
    design = replace(PATHFINDER, site_latitude_deg=90, start_utc="2027-01-08T00:00:00Z")
    found = analyze_lunar_relay(design, [ISTANBUL])["relays"][0]["team_windows"]
    scene = Scene(design)
    t = np.arange(0, scene.duration, 20.0)
    above = height_deg(scene.relays(t)[:, 0] - scene.site(t), scene.site_up(t)) > 0
    rises = t[1:][above[1:] & ~above[:-1]]
    starts = np.array([start for start, _ in found if start > 0])
    assert starts == pytest.approx(rises, abs=20)
    assert min(end - start for start, end in found) < 90


def test_a_month_with_three_relays(month):
    full = month["networks"][-1]
    # Every moment is either service or silence with one reason.
    silent = sum(full["reasons_s"].values())
    assert silent + full["service_fraction"] * month["duration_s"] == pytest.approx(
        month["duration_s"], abs=0.01
    )
    # Two of three evenly spread relays still cover the pole: only the Earth side leaves silence.
    assert full["service_fraction"] == pytest.approx(0.954, abs=0.01)
    assert month["one_broken"]["service_fraction"] == pytest.approx(0.953, abs=0.01)
    assert full["reasons_s"]["relay"] == 0
    assert full["reasons_s"]["station"] == pytest.approx(silent, rel=1e-6)
    # Service can never beat the time that the Moon is up somewhere.
    assert full["service_fraction"] <= month["moon_up_fraction"] + 0.01
    assert all(s["without"]["service_fraction"] < 0.8 for s in month["stations"])


def test_all_combinations_of_relays(month):
    networks = {tuple(item["relays"]): item for item in month["networks"]}
    assert len(networks) == 8
    assert networks[()]["service_fraction"] == 0
    assert networks[()]["reasons_s"]["relay"] == pytest.approx(month["duration_s"])
    assert networks[()]["with_direct"]["service_fraction"] == pytest.approx(
        month["direct"]["service_fraction"]
    )
    for relays, item in networks.items():
        for extra in set(range(3)) - set(relays):
            more = networks[tuple(sorted((*relays, extra)))]
            assert more["service_fraction"] >= item["service_fraction"] - 1e-9
    pairs = [networks[pair]["service_fraction"] for pair in ((0, 1), (0, 2), (1, 2))]
    assert month["one_broken"]["service_fraction"] == min(pairs)


def test_a_station_beside_another_adds_nothing_and_order_does_not_matter():
    design = RelayDesign(relays=2, duration_days=3)
    one = analyze_lunar_relay(design, [ISTANBUL])["networks"][-1]
    twice = analyze_lunar_relay(design, [ISTANBUL, ISTANBUL])
    assert twice["networks"][-1]["windows"] == one["windows"]
    assert twice["stations"][0]["without"]["service_fraction"] == one["service_fraction"]
    a = analyze_lunar_relay(design, [ISTANBUL, SYDNEY])["networks"][-1]
    b = analyze_lunar_relay(design, [SYDNEY, ISTANBUL])["networks"][-1]
    assert a["windows"] == b["windows"]


def test_relays_at_the_same_point_work_as_one():
    alone = analyze_lunar_relay(RelayDesign(relays=1, duration_days=3), WORLD)
    pair = analyze_lunar_relay(
        RelayDesign(relays=2, layout="behind", apart_deg=0, duration_days=3), WORLD
    )
    assert pair["networks"][-1]["service_fraction"] == pytest.approx(
        alone["networks"][-1]["service_fraction"], abs=1e-6
    )


def test_direct_view_of_the_earth():
    middle = RelayDesign(site_latitude_deg=0, site_longitude_deg=0, relays=1, duration_days=7)
    near = analyze_lunar_relay(middle, [ISTANBUL])
    # From the middle of the near side the Earth never sets, so only the station limits the link.
    assert near["direct"]["service_fraction"] == pytest.approx(near["moon_up_fraction"], abs=1e-6)
    assert near["distances"]["earth_height_deg"][0] > 75
    behind = RelayDesign(site_latitude_deg=0, site_longitude_deg=180, relays=1, duration_days=7)
    far = analyze_lunar_relay(behind, [ISTANBUL])
    assert far["direct"]["windows"] == []
    assert far["networks"][-1]["with_direct"]["service_fraction"] == pytest.approx(
        far["networks"][-1]["service_fraction"]
    )


def test_the_moon_hides_a_relay_right_behind_it():
    earth = np.array([[384400.0, 0, 0]])
    assert clearance_deg(np.array([[-6000.0, 0, 0]]), earth)[0] < 0
    assert clearance_deg(np.array([[6000.0, 0, 0]]), earth)[0] > 100
    # Just above and below the edge of the shadow cylinder, for a target that is very far away.
    far = np.array([[1e12, 0, 0]])
    assert clearance_deg(np.array([[-6000.0, MOON_RADIUS_KM + 1, 0]]), far)[0] > 0
    assert clearance_deg(np.array([[-6000.0, MOON_RADIUS_KM - 1, 0]]), far)[0] < 0


def test_earth_height_agrees_with_the_lunar_landing_module():
    design = RelayDesign(relays=1, duration_days=5)
    scene = Scene(design)
    hours, _, earth = site_light(parse_epoch(design.start_utc), -89.5, -137.0, span_days=5)
    later = (hours >= 0) & (hours <= 120)
    t = hours[later] * 3600
    height = height_deg(scene.earth(t) - scene.site(t), scene.site_up(t))
    assert height == pytest.approx(earth[later], abs=1e-3)


def test_stations_turn_with_the_earth():
    """The station in scene axes against the full ERFA chain of the ground-station modules."""
    design = RelayDesign(relays=1, duration_days=10)
    scene, station = Scene(design), ISTANBUL[1]
    t = np.linspace(0, 10 * 86400, 41)
    epochs = parse_epoch(design.start_utc) + days(t / 86400)
    tt, utc = epochs.tt, epochs.utc
    earth_fixed = erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)
    icrs = np.einsum("nji,j->ni", earth_fixed, station.ecef())
    expected = icrs_to_ecliptic(icrs) @ scene.axes.T
    assert scene.from_earth_fixed(station.ecef(), t) == pytest.approx(expected, abs=0.02)


def test_the_frozen_orbit_keeps_its_shape():
    scene = Scene(RelayDesign(relays=1))
    t = np.linspace(0, scene.duration, 2000)
    r, v = scene.relays(t)[:, 0], scene.relays(t, 1)[:, 0]
    h = np.cross(r, v)
    e = np.linalg.norm(np.cross(v, h) / MOON_MU - r / np.linalg.norm(r, axis=1)[:, None], axis=1)
    assert e.min() > 0.58 and e.max() < 0.63
    # The start repeats the wanted ellipse, with the highest point over the south.
    assert np.linalg.norm(r[0]) == pytest.approx(MOON_RADIUS_KM + 879.2, abs=0.01)
    assert r[0][2] > 0


def test_a_steep_wide_orbit_falls_down():
    design = RelayDesign(
        perilune_altitude_km=500, apolune_altitude_km=15914, inclination_deg=90, relays=1
    )
    with pytest.raises(PropagationError, match="down to the Moon"):
        Scene(design)


def test_radio_reach():
    radio = RelayRadio()
    # Free space: 92.45 + 20 log10(2.245 GHz) + 20 log10(8000 km) = 177.54 dB.
    # Then 21.5 - 177.54 - 10.13 + 228.60 - 7.5 = 54.93 dB bit/s.
    assert 10 * np.log10(radio.fastest_bps(8000.0)) == pytest.approx(54.93, abs=0.02)
    assert radio.fastest_bps(radio.reach_km) == pytest.approx(radio.data_rate_bps)
    four = RelayRadio(data_rate_bps=4 * radio.data_rate_bps)
    assert four.reach_km == pytest.approx(radio.reach_km / 2)


def test_a_weak_radio_costs_service():
    plain = analyze_lunar_relay(RelayDesign(duration_days=3), WORLD)
    radio = RelayRadio()
    weak = analyze_lunar_relay(RelayDesign(duration_days=3, radio=radio), WORLD)
    before, after = plain["networks"][-1], weak["networks"][-1]
    assert after["service_fraction"] < before["service_fraction"]
    assert before["reasons_s"]["signal"] == 0
    assert after["reasons_s"]["signal"] > 0
    assert weak["distances"]["reach_km"] == pytest.approx(radio.reach_km)
    assert plain["distances"]["reach_km"] is None


def test_search_of_many_crossings_at_once():
    # sin has its peaks between the samples: the short stay above 0.999 must not be missed.
    times = np.arange(0, 20, 0.9)
    found = windows_above(np.sin, times, 0.999)
    half = np.arccos(0.999)
    peaks = np.pi / 2 + 2 * np.pi * np.arange(3)
    expected = np.column_stack((peaks - half, peaks + half))
    assert np.array(found) == pytest.approx(expected, abs=0.006)
    assert total_seconds(windows_above(np.cos, np.array([0.0, 1.0]), -1)) == 1
    assert windows_above(np.sin, times, 2.0) == []


@pytest.mark.parametrize(
    "change",
    [
        {"relays": 0},
        {"relays": 7},
        {"layout": "heap"},
        {"site_latitude_deg": 91},
        {"perilune_altitude_km": 9000},
        {"duration_days": 29},
        {"perilune_altitude_km": 100, "apolune_altitude_km": 100},
        {"radio": RelayRadio(data_rate_bps=0)},
    ],
)
def test_unusable_designs(change):
    with pytest.raises(ValidationError):
        analyze_lunar_relay(RelayDesign(**change), WORLD)


def test_station_limits():
    with pytest.raises(ValidationError):
        analyze_lunar_relay(RelayDesign(), [])


def test_api_round_trip():
    request = {
        "relays": 2,
        "duration_days": 2,
        "stations": [{"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98}],
        "radio": {"data_rate_bps": 250000},
    }
    response = client.post("/api/v1/lunar-relay/analyze", json=request)
    assert response.status_code == 200
    result = response.json()
    assert [item["name"] for item in result["relays"]] == ["Relay 1", "Relay 2"]
    assert len(result["networks"]) == 4
    track = result["track"]
    count = len(track["elapsed_s"])
    assert len(track["relays_km"]) == 2
    assert {len(track[key]) for key in ("site_km", "earth_km", "moon_angle_deg")} == {count}
    assert len(track["relays_km"][0]) == count
    assert len(result["rings_km"]) == 2 and len(result["rings_km"][0]) == 2
    radii = np.linalg.norm(track["site_km"], axis=1)
    assert radii == pytest.approx(1737.4, abs=0.2)
    assert client.post("/api/v1/lunar-relay/analyze", json={"stations": []}).status_code == 422
    assert (
        client.post("/api/v1/lunar-relay/analyze", json=request | {"relays": 9}).status_code == 422
    )
