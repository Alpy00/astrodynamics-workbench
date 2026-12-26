"""Constellations: hand cases, brute-force geometry and published patterns."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.constellation import (
    Constellation,
    always_covered_altitude,
    analyze_constellation,
    arrangements,
    closest_approach,
    compare_arrangements,
    count_windows,
    gaps_between,
    pass_edges,
    place_windows,
    plane_axes,
    view_circle,
    widest_hole_deg,
    world_map,
)
from astrodynamics.earth_labs import EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import analyze_ground_network
from astrodynamics.ground_tracks import (
    GroundStation,
    find_access_windows,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.windows import longest_gap, merge_windows

ISTANBUL = GroundStation(41.01, 28.98)
TWELVE = Constellation()


def directions(design: Constellation, angle: float) -> np.ndarray:
    """Unit vectors to all satellites after every one has flown on by ``angle`` (rad)."""
    start, quarter = plane_axes(design)
    planes, slots = np.array(design.slots()).T
    turned = (2 * np.pi * slots / design.total + angle)[:, None]
    return np.cos(turned) * start[planes] + np.sin(turned) * quarter[planes]


def exact_gap(design: Constellation, place: GroundStation) -> float:
    windows = [pair for own in place_windows(design, place) for pair in own]
    gap = longest_gap(merge_windows(windows, design.duration_s), design.duration_s)
    return gap[1] - gap[0] if gap else 0.0


# The pattern


def test_slots_follow_the_walker_rule():
    # 6/3/1: two satellites in each of three planes, each plane 60 degrees ahead of the last.
    design = Constellation(3, 2, 1)
    places = [(plane, slot * 360 / design.total) for plane, slot in design.slots()]
    assert places == [(0, 0), (0, 180), (1, 60), (1, 240), (2, 120), (2, 300)]


def test_a_shift_by_all_planes_changes_nothing():
    first, again = Constellation(6, 2, 1), Constellation(6, 2, 7)
    assert sorted(first.slots()) == sorted(again.slots())
    assert again.shift == 1


def test_every_arrangement_is_listed_once():
    found = arrangements(12)
    assert len(found) == len(set(found)) == 1 + 2 + 3 + 4 + 6 + 12
    assert all(12 % planes == 0 and shift < planes for planes, shift in found)


def test_satellites_are_the_orbits_of_the_other_modules():
    design = replace(TWELVE, first_node_deg=40)
    start, quarter = plane_axes(design)
    rate = 2 * np.pi / design.period_s
    for plane, slot in design.slots()[::5]:
        states = design.orbit(plane, slot).kepler(np.array([0.0, 4000.0])).positions_km
        angle = (2 * np.pi * slot / 12 + rate * np.array([0.0, 4000.0]))[:, None]
        own = design.radius_km * (np.cos(angle) * start[plane] + np.sin(angle) * quarter[plane])
        assert states == pytest.approx(own, abs=1e-5)


# Time in view of one place


def test_one_satellite_matches_ground_stations():
    design = Constellation(1, 1, 0, altitude_km=550, first_node_deg=40, duration_days=2)
    own = place_windows(design, ISTANBUL)[0]
    passes = find_access_windows(design.orbit(), ISTANBUL)
    assert len(own) == len(passes) > 5
    assert np.array(own) == pytest.approx(
        np.array([(p["start_s"], p["end_s"]) for p in passes]), abs=0.02
    )
    network = analyze_ground_network(design.orbit(), [("Istanbul", ISTANBUL)])["networks"][-1]
    result = analyze_constellation(design, "Istanbul", ISTANBUL)
    assert result["levels"][0]["longest_gap_s"] == pytest.approx(network["longest_gap_s"], abs=0.02)
    assert result["levels"][0]["share"] == pytest.approx(network["availability_fraction"], abs=1e-6)


def test_counting_satellites_by_hand():
    steps = count_windows([[(10, 40)], [(30, 60)], [(35, 38), (80, 100)]], 100)
    assert [(s["start_s"], s["end_s"], s["count"]) for s in steps] == [
        (0, 10, 0),
        (10, 30, 1),
        (30, 35, 2),
        (35, 38, 3),
        (38, 40, 2),
        (40, 60, 1),
        (60, 80, 0),
        (80, 100, 1),
    ]


def test_levels_fit_together():
    result = analyze_constellation(TWELVE, "Istanbul", ISTANBUL)
    shares = [level["share"] for level in result["levels"]]
    assert shares == sorted(shares, reverse=True)
    time_in_view = sum(end - start for own in place_windows(TWELVE, ISTANBUL) for start, end in own)
    assert result["average"] * result["duration_s"] == pytest.approx(time_in_view, abs=0.01)
    assert result["fewest"] == 0 and result["most"] == 2
    gap = result["levels"][0]["longest_gap"]
    silent = [s for s in result["steps"] if s["start_s"] <= gap["start_s"] < s["end_s"]]
    assert silent[0]["count"] == 0


# Sampled gaps


def test_sampled_gaps_find_crossings_and_short_passes():
    t = np.arange(0, 101.0)
    ramp = np.abs(t - 50) - 20.25  # below zero between 29.75 and 70.25
    hidden = -((t - 30.5) ** 2) + 0.16  # above zero between 30.1 and 30.9, between two samples
    never, always = np.full(101, -1.0), np.full(101, 1.0)
    gaps, shares = gaps_between(pass_edges(np.column_stack([ramp, hidden, never, always])), 4, 100)
    assert gaps == pytest.approx([40.5, 100 - 30.9, 100, 0], abs=1e-6)
    assert shares == pytest.approx([1 - 0.405, 0.008, 0, 1], abs=1e-6)


def test_comparison_matches_the_exact_search():
    found = compare_arrangements(TWELVE, ISTANBUL)
    assert [(o["planes"], o["phase_steps"]) for o in found] == arrangements(12)
    for option in found:
        design = replace(
            TWELVE, planes=option["planes"], per_plane=option["per_plane"],
            phase_steps=option["phase_steps"],
        )  # fmt: skip
        assert option["longest_gap_s"] == pytest.approx(exact_gap(design, ISTANBUL), abs=1)


def test_the_same_twelve_satellites_differ_by_the_shift_alone():
    gaps = {
        option["phase_steps"]: option["longest_gap_s"] / 60
        for option in compare_arrangements(TWELVE, ISTANBUL)
        if option["planes"] == 6
    }
    assert gaps[1] == pytest.approx(10.2, abs=0.1)
    assert gaps[5] == pytest.approx(38.6, abs=0.1)


@pytest.mark.parametrize("low", [0, 10, 40])
def test_map_matches_the_exact_search(low):
    chart = world_map(TWELVE, low)
    for row, column in [(0, 0), (18, 36), (26, 41), (10, 5), (29, 60)]:
        latitude, longitude = chart["latitude_deg"][row], chart["longitude_deg"][column]
        exact = exact_gap(TWELVE, GroundStation(latitude, longitude, 0.0, low))
        assert chart["longest_gap_s"][row][column] == pytest.approx(exact, abs=2)


def test_places_beyond_the_tilt_are_never_seen():
    flat = Constellation(3, 4, 0, altitude_km=550, inclination_deg=20)
    chart = world_map(flat, 10)
    assert chart["longest_gap_s"][-1][0] == chart["longest_gap_s"][0][0] == 86400
    assert chart["never_share"] > 0.2
    assert chart["always_share"] == 0


def test_passes_of_two_satellites_are_joined():
    t = np.arange(0, 101.0)[:, None]
    # One sets at 40.3 while the other rises at 40.6: a silence that no sample falls into.
    first, second = pass_edges(400 - (t - 20.3) ** 2), pass_edges(400 - (t - 60.6) ** 2)
    edges = tuple(np.concatenate(pair) for pair in zip(first, second, strict=True))
    gaps, shares = gaps_between(edges, 1, 100)
    assert gaps == pytest.approx([19.4], abs=1e-6)
    assert shares == pytest.approx([0.8], abs=1e-6)


# Distances between satellites


@pytest.mark.parametrize(
    "design",
    [
        Constellation(6, 2, 1),
        Constellation(6, 2, 5),
        Constellation(3, 4, 0),
        Constellation(4, 3, 2, inclination_deg=110),
        Constellation(5, 1, 3, inclination_deg=43),
        Constellation(6, 11, 2, 780, 86.4, 189.6),
        Constellation(4, 3, 1, inclination_deg=0),
        Constellation(1, 7, 0),
    ],
)
def test_closest_approach_against_a_plain_search(design):
    closest = np.inf
    for angle in np.linspace(0, 2 * np.pi, 7201):
        at = design.radius_km * directions(design, angle)
        apart = np.linalg.norm(at[:, None] - at[None], axis=2)
        closest = min(closest, apart[np.triu_indices(design.total, 1)].min())
    # The search steps by 0.05 degrees, so it can only miss the true minimum by a little.
    assert closest_approach(design) == pytest.approx(closest, abs=8)
    assert closest_approach(design) <= closest + 1e-6


def test_some_shifts_make_satellites_meet():
    assert closest_approach(Constellation(6, 2, 0)) == pytest.approx(0, abs=1e-6)
    assert closest_approach(Constellation(6, 2, 1)) > 2600
    options = compare_arrangements(TWELVE, ISTANBUL)
    assert sum(option["meets"] for option in options) == 12
    assert closest_approach(Constellation(1, 1, 0)) is None


# The widest hole


@pytest.mark.parametrize(
    "design",
    [Constellation(5, 1, 1, inclination_deg=43.7), TWELVE, Constellation(3, 5, 1), Constellation()],
)
def test_widest_hole_against_a_plain_search(design):
    index = np.arange(20000) + 0.5
    height, turn = 1 - 2 * index / 20000, np.pi * (1 + np.sqrt(5)) * index
    ring = np.sqrt(1 - height**2)
    points = np.column_stack([ring * np.cos(turn), ring * np.sin(turn), height])
    widest = max(
        np.degrees(np.arccos((points @ directions(design, angle).T).max(axis=1).min()))
        for angle in np.linspace(0, 2 * np.pi / design.per_plane, 121)
    )
    hole = widest_hole_deg(design)
    assert widest - 1e-6 <= hole < widest + 1.0


def test_five_satellites_can_see_everything_and_four_cannot():
    # Walker (1971): continuous whole-Earth coverage needs at least five satellites.
    def best(total):
        return min(
            widest_hole_deg(Constellation(planes, total // planes, shift, 1000, tilt))
            for planes, shift in arrangements(total)
            for tilt in range(5, 91, 5)
        )

    assert best(4) >= 90 - 1e-6
    assert best(5) < 70
    assert widest_hole_deg(Constellation(1, 3, 0)) is None


def test_no_gap_anywhere_just_above_the_height_for_full_cover():
    five = Constellation(5, 1, 1, inclination_deg=43.7)
    height = always_covered_altitude(widest_hole_deg(five), 10)
    # The formula uses the equator's radius; the poles are 21 km lower and see a little less.
    above = world_map(replace(five, altitude_km=height * 1.01), 10)
    # Lower down the hole is small and short at first, so the coarse map needs some margin.
    below = world_map(replace(five, altitude_km=height * 0.85), 10)
    assert above["always_share"] == 1
    assert below["always_share"] < 1
    assert always_covered_altitude(85, 10) is None


def test_iridium_flies_as_low_as_its_pattern_allows():
    # ns manual, table of satellite constellations: 6 planes of 11 at 780 km and 86.4 degrees,
    # 31.6 degrees between planes, lowest angle 8.2 degrees. Neighbours are half a slot apart.
    iridium = Constellation(6, 11, 3, 780, 86.4, 6 * 31.6)
    assert always_covered_altitude(widest_hole_deg(iridium), 8.2) == pytest.approx(780, abs=6)


def test_published_forty_satellites_over_seoul():
    # "Communication constellation design of minimum number of satellites..." (arXiv 2410.03354):
    # 42: 40/40/30 always covers Seoul above 15 degrees, and satellites of neighbouring planes stay
    # between 9559.77 and 9589.64 km apart. Both distances must point to one orbit size.
    unit = Constellation(40, 1, 30, 1000, 42)
    apart = [
        np.linalg.norm(np.subtract(*directions(unit, angle)[:2]))
        for angle in np.linspace(0, 2 * np.pi, 20001)
    ]
    radius = 9559.77 / min(apart)
    assert 9589.64 / max(apart) == pytest.approx(radius, abs=0.02)
    forty = replace(unit, altitude_km=radius - EARTH_RADIUS)
    # 14 laps a day, slightly faster than two-body because the bulge turns the planes.
    assert 86164 / forty.period_s == pytest.approx(14, abs=0.2)
    seoul = GroundStation(37.57, 126.98, 0.0, 15)
    assert exact_gap(forty, seoul) == 0
    for shift in (29, 31):
        assert exact_gap(replace(forty, phase_steps=shift), seoul) > 300


# Pictures


def test_circle_is_the_edge_of_view():
    place = GroundStation(20, 30, 0.0, 15)
    circle = view_circle(TWELVE, place)
    height = station_observables(np.array(circle["sky_km"]), place)[0]
    # A round Earth is assumed, so the edge is good to a tenth of a degree or two.
    assert height == pytest.approx(15, abs=0.25)


def test_scene_places_match_the_orbits():
    design = replace(TWELVE, first_node_deg=25)
    result = analyze_constellation(design, "Istanbul", ISTANBUL)
    scene = result["scene"]
    points = len(scene["rings_km"][0]) - 1
    index, (plane, slot) = 5, design.slots()[5]
    satellite = result["satellites"][index]
    frame = 77
    at = (satellite["start"] + frame) % points
    still = np.array(scene["rings_km"][plane][at])
    turn = np.radians(scene["earth_step_deg"] * frame)
    cos, sin = np.cos(turn), np.sin(turn)
    fixed = [cos * still[0] + sin * still[1], cos * still[1] - sin * still[0], still[2]]
    expected = terrestrial_positions(design.orbit(plane, slot), [scene["step_s"] * frame])[0]
    assert fixed == pytest.approx(expected, abs=0.3)
    longitude, latitude = scene["below_deg"][plane][at]
    below = np.degrees(np.arctan2(expected[1], expected[0]))
    assert (longitude - np.degrees(turn) - below + 180) % 360 - 180 == pytest.approx(0, abs=0.01)
    size = np.linalg.norm(expected)
    assert latitude == pytest.approx(np.degrees(np.arcsin(expected[2] / size)), abs=0.01)


# Limits and the API


@pytest.mark.parametrize(
    "change",
    [
        {"planes": 0},
        {"per_plane": 13},
        {"phase_steps": -1},
        {"phase_steps": 1.5},
        {"altitude_km": 100},
        {"altitude_km": float("nan")},
        {"inclination_deg": 181},
        {"spread_deg": 0},
        {"duration_days": 4},
        {"epoch_utc": "yesterday"},
    ],
)
def test_impossible_inputs_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_constellation(replace(TWELVE, **change), "Istanbul", ISTANBUL)


def test_api_round_trip():
    client = TestClient(app)
    body = {
        "planes": 6,
        "per_plane": 2,
        "phase_steps": 5,
        "place": {"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98},
    }
    answer = client.post("/api/v1/constellations/analyze", json=body)
    assert answer.status_code == 200
    data = answer.json()
    assert data["levels"][0]["longest_gap_s"] / 60 == pytest.approx(38.6, abs=0.1)
    assert sum(option["chosen"] for option in data["arrangements"]) == 1
    assert len(data["satellites"]) == 12
    assert len(data["map"]["longest_gap_s"]) == 36
    too_many = client.post("/api/v1/constellations/analyze", json=body | {"per_plane": 20})
    assert too_many.status_code == 422
    assert (
        client.post("/api/v1/constellations/analyze", json=body | {"extra": 1}).status_code == 422
    )
