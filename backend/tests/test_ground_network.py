"""Joint ground-station contact: time windows, the network and the map for one more station."""

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import EarthOrbit
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import (
    analyze_ground_network,
    contact_circle,
    find_next_site,
    network_windows,
)
from astrodynamics.ground_tracks import (
    GroundStation,
    analyze_ground_track,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.windows import (
    find_gaps,
    longest_gap,
    merge_windows,
    overlap_windows,
    total_seconds,
)

client = TestClient(app)
ISTANBUL = ("Istanbul", GroundStation())
CALIFORNIA = ("California", GroundStation(35, -120))
SYDNEY = ("Sydney", GroundStation(-33.87, 151.21))


def test_hand_worked_hour_with_two_stations():
    # A sees the satellite in minutes 5-20 and 40-50, B in minutes 15-30.
    a, b = [(300, 1200), (2400, 3000)], [(900, 1800)]
    result = network_windows([a, b], 3600)
    assert result["merged_windows"] == [(300, 1800), (2400, 3000)]
    assert result["total_access_s"] == 35 * 60
    assert result["availability_fraction"] == pytest.approx(0.583333, abs=1e-6)
    assert result["overlap_s"] == 5 * 60
    assert result["longest_gap_s"] == 10 * 60
    # Minutes 30-40 and 50-60 are equally long. The earlier one is reported.
    assert result["longest_gap"] == {"start_s": 1800, "end_s": 2400, "open": False}
    alone = network_windows([a], 3600)["total_access_s"]
    assert result["total_access_s"] - alone == 10 * 60


@pytest.mark.parametrize(
    "windows,merged",
    [
        ([], []),
        ([(0, 100)], [(0, 100)]),
        ([(10, 20), (20, 30)], [(10, 30)]),
        ([(10, 50), (20, 30)], [(10, 50)]),
        ([(10, 20), (10, 20)], [(10, 20)]),
        ([(60, 70), (10, 20)], [(10, 20), (60, 70)]),
        ([(-20, 5), (95, 140)], [(0, 5), (95, 100)]),
        ([(-20, -5), (100, 140), (30, 30)], []),
    ],
)
def test_merging_windows(windows, merged):
    assert merge_windows(windows, 100) == merged
    # Contact and silence always fill the study exactly once.
    gaps = find_gaps(windows, 100)
    assert total_seconds(merged) + total_seconds(gaps) == pytest.approx(100)
    assert merge_windows([*merged, *gaps], 100) == [(0, 100)]


def test_window_limits_and_overlap():
    assert longest_gap([], 100) == (0, 100)
    assert longest_gap([(0, 100)], 100) is None
    assert overlap_windows([(0, 10), (20, 40)], [(5, 25), (30, 35)], 100) == [
        (5, 10),
        (20, 25),
        (30, 35),
    ]
    assert overlap_windows([(0, 10)], [(10, 20)], 100) == []
    for windows, duration in ([[(5, 1)], 100], [[(0, float("nan"))], 100], [[], 0]):
        with pytest.raises(ValidationError):
            merge_windows(windows, duration)


def test_one_station_repeats_the_single_station_search():
    orbit = EarthOrbit()
    single = analyze_ground_track(orbit, GroundStation())
    network = analyze_ground_network(orbit, [ISTANBUL])
    assert network["stations"][0]["passes"] == single["passes"]
    assert network["networks"][-1]["total_access_s"] == pytest.approx(single["total_access_s"])


def test_every_combination_follows_the_rules_of_a_network():
    orbit = EarthOrbit()
    result = analyze_ground_network(orbit, [ISTANBUL, CALIFORNIA, SYDNEY])
    networks = {tuple(item["stations"]): item for item in result["networks"]}
    assert len(networks) == 8
    nothing = networks[()]
    assert nothing["total_access_s"] == 0 and nothing["longest_gap_s"] == 86400
    assert nothing["longest_gap"]["open"]
    for chosen, item in networks.items():
        for extra in {0, 1, 2} - set(chosen):
            more = networks[tuple(sorted((*chosen, extra)))]
            assert more["total_access_s"] >= item["total_access_s"]
            assert more["longest_gap_s"] <= item["longest_gap_s"]
        own = sum(networks[(i,)]["total_access_s"] for i in chosen)
        assert item["total_access_s"] <= own + 1e-6
    # A second station on the other side of the world more than halves the silence.
    assert networks[(0, 1)]["longest_gap_s"] < 0.5 * networks[(0,)]["longest_gap_s"]


def test_a_second_station_at_the_same_place_adds_nothing_and_order_does_not_matter():
    orbit = EarthOrbit()
    twin = ("Twin", GroundStation())
    networks = analyze_ground_network(orbit, [ISTANBUL, twin])["networks"]
    alone, both = networks[1], networks[-1]
    assert both["merged_windows"] == alone["merged_windows"]
    assert both["overlap_s"] == pytest.approx(alone["total_access_s"])
    one = analyze_ground_network(orbit, [ISTANBUL, SYDNEY])["networks"][-1]
    two = analyze_ground_network(orbit, [SYDNEY, ISTANBUL])["networks"][-1]
    assert one["merged_windows"] == two["merged_windows"]


def test_no_pass_means_silence_for_the_whole_study():
    orbit = EarthOrbit(inclination_deg=0, duration_hours=6)
    network = analyze_ground_network(orbit, [ISTANBUL])["networks"][-1]
    assert network["merged_windows"] == [] and network["availability_fraction"] == 0
    assert network["longest_gap"] == {"start_s": 0, "end_s": 21600, "open": True}


@pytest.mark.parametrize("place", [(41, 29), (-72, 2.5), (0, 179)])
def test_satellite_over_the_circle_stands_at_the_lowest_angle(place):
    orbit = EarthOrbit(perigee_altitude_km=600, apogee_altitude_km=600)
    station = GroundStation(*place)
    circle = contact_circle(orbit, station)
    lon, lat = np.radians([circle["longitude_deg"], circle["latitude_deg"]])
    above = orbit.a * np.column_stack(
        [np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)]
    )
    # The circle is drawn on a round Earth, which costs a few tenths of a degree.
    assert station_observables(above, station)[0] == pytest.approx(10, abs=0.5)
    assert contact_circle(EarthOrbit(perigee_altitude_km=300), station) is None


def test_track_for_the_view_from_space_undoes_the_turning_of_the_earth():
    orbit = EarthOrbit(perigee_altitude_km=500, apogee_altitude_km=500, duration_hours=6)
    track = analyze_ground_network(orbit, [ISTANBUL])["track"]
    points = np.array(track["position_km"])
    assert np.linalg.norm(points, axis=1) == pytest.approx(orbit.a, abs=0.2)
    # Without the turning, a two-body orbit stays in one plane.
    normal = np.cross(points[0], points[20])
    normal /= np.linalg.norm(normal)
    assert np.abs(points @ normal).max() < 5
    index = 100
    angle = np.radians(track["earth_angle_deg"][index])
    fixed = terrestrial_positions(orbit, [track["elapsed_s"][index]])[0]
    turned = [
        np.cos(angle) * fixed[0] - np.sin(angle) * fixed[1],
        np.sin(angle) * fixed[0] + np.cos(angle) * fixed[1],
        fixed[2],
    ]
    assert points[index] == pytest.approx(turned, abs=0.6)


def test_map_for_one_more_station_agrees_with_the_exact_search():
    orbit = EarthOrbit()
    names = [CALIFORNIA, SYDNEY]
    sites = find_next_site(orbit, [ISTANBUL], names)
    table = np.array(sites["longest_gap_s"])
    assert table.shape == (36, 72)
    assert sites["current_longest_gap_s"] == pytest.approx(
        analyze_ground_network(orbit, [ISTANBUL])["networks"][-1]["longest_gap_s"], abs=60
    )
    assert table.max() <= sites["current_longest_gap_s"] + 1
    row, column = 24, 12
    place = GroundStation(sites["latitude_deg"][row], sites["longitude_deg"][column])
    for name, station, found in [
        ("cell", place, table[row, column]),
        *((c["name"], dict(names)[c["name"]], c["longest_gap_s"]) for c in sites["candidates"]),
    ]:
        exact = analyze_ground_network(orbit, [ISTANBUL, (name, station)])["networks"][-1]
        assert found == pytest.approx(exact["longest_gap_s"], abs=60)
    order = [item["longest_gap_s"] for item in sites["candidates"]]
    assert order == sorted(order)


def test_ground_network_api_contract():
    body = {
        "perigee_altitude_km": 400,
        "apogee_altitude_km": 600,
        "duration_hours": 12,
        "stations": [
            {"name": "Istanbul", "latitude_deg": 41, "longitude_deg": 29},
            {"name": "California", "latitude_deg": 35, "longitude_deg": -120},
        ],
    }
    response = client.post("/api/v1/ground-network/analyze", json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    assert [item["name"] for item in result["stations"]] == ["Istanbul", "California"]
    assert [item["stations"] for item in result["networks"]] == [[], [0], [1], [0, 1]]
    assert result["frame"] and result["notices"] and result["epoch_utc"].endswith("Z")
    track = result["track"]
    assert len(track["elapsed_s"]) == len(track["position_km"]) == len(track["longitude_deg"])
    sites = client.post(
        "/api/v1/ground-network/sites", json=body | {"candidates": body["stations"]}
    )
    assert sites.status_code == 200, sites.text
    assert len(sites.json()["candidates"]) == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"stations": []},
        {"stations": [{"name": "A", "latitude_deg": 0, "longitude_deg": 0}] * 7},
        {"stations": [{"name": "A", "latitude_deg": 91, "longitude_deg": 0}]},
        {"stations": [{"name": "", "latitude_deg": 0, "longitude_deg": 0}]},
        {"duration_hours": 73},
        {"perigee_altitude_km": 700, "apogee_altitude_km": 600},
        {"antenna": 3},
    ],
)
def test_ground_network_api_rejects_invalid_inputs(changes):
    body = {"stations": [{"name": "A", "latitude_deg": 0, "longitude_deg": 0}]} | changes
    response = client.post("/api/v1/ground-network/analyze", json=body)
    assert response.status_code == 422
    assert response.json()["detail"]
