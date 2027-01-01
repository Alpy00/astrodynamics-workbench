"""The rules of the challenges, and proof that each can be won and that the easy answers fail."""

from dataclasses import replace
from datetime import date
from functools import cache, lru_cache
from math import atan2, degrees, exp, hypot

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.challenges import (
    HANDS_ON_M,
    LAUNCH_MASS_KG,
    MARS_RULES,
    SERVICE_GOAL_PERCENT,
    SPACECRAFT_GOAL_KG,
    Condition,
    check_mars_rules,
    check_relay_rules,
    check_rescue_rules,
    fly_to_shackleton,
    judge,
    judge_mars,
    judge_relays,
    judge_rescue,
)
from astrodynamics.docking import DockingDesign, plan_docking
from astrodynamics.earth_labs import parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.landing_simulator import (
    FlightState,
    ground_height_m,
    starting_state,
    vehicle_named,
)
from astrodynamics.lunar_landing import site_light
from astrodynamics.lunar_relay import RelayDesign, Scene, analyze_lunar_relay
from astrodynamics.mission import MissionDesign, build_mission_plan
from astrodynamics.polar_descent import (
    EARTH_CLEARANCE_DEG,
    SITE_LATITUDE_DEG,
    SITE_LONGITUDE_DEG,
    earth_above_horizon_deg,
    earth_month,
)
from astrodynamics.sun_earth_moon import MOON_RADIUS_KM

client = TestClient(app)
PLACES = {
    "Istanbul": (41.01, 28.98),
    "Bogotá": (4.71, -74.07),
    "Sydney": (-33.87, 151.21),
    "Los Angeles": (34.05, -118.24),
}


def stations(*names, lowest=10.0):
    return [(name, GroundStation(*PLACES[name], 0.0, lowest)) for name in names]


def limits_met(judgement):
    return [item["passed"] for item in judgement["conditions"]]


def test_conditions_compare_in_the_right_direction():
    least = Condition("a", 5.0, 5.0, "m", "", at_least=True)
    most = Condition("b", 5.0, 5.0, "m", "")
    assert least.passed and most.passed
    assert not replace(least, value=4.9).passed
    assert not replace(most, value=5.1).passed
    assert not replace(most, value=None).passed
    assert judge([least, most])["passed"]
    assert not judge([least, replace(most, value=6.0)])["passed"]


# Connect the Moon


def test_connect_the_moon_can_be_won():
    design, chosen = RelayDesign(), stations("Istanbul", "Bogotá", "Sydney")
    check_relay_rules(design, chosen)
    judgement = judge_relays(design, chosen, analyze_lunar_relay(design, chosen))
    assert judgement["passed"], judgement


def test_two_relays_cannot_survive_a_breakdown():
    # One of two relays is left. Alone, no orbit tried here keeps 95% contact, stations aside.
    best = 0.0
    for high in (6000, 12000, 20000):
        for tilt in (56.2, 75, 90):
            design = RelayDesign(relays=1, apolune_altitude_km=high, inclination_deg=tilt)
            try:
                result = analyze_lunar_relay(design, stations("Istanbul", "Bogotá", "Sydney"))
            except Exception as error:  # Some orbits fall down to the Moon.
                assert "brings a relay down" in str(error)
                continue
            best = max(best, result["networks"][-1]["service_fraction"])
    assert 0.7 < best < 0.95


def test_two_stations_cannot_see_the_moon_all_the_time():
    scene = Scene(RelayDesign(relays=1))
    t = np.arange(0, 28 * 86400, 1800.0)
    toward_moon = -scene.earth(t)
    best = 0.0
    for latitude in range(-90, 91, 10):
        # The longitude only shifts the times, so one meridian is enough.
        lat = np.radians(latitude)
        up = scene.from_earth_fixed(np.array([np.cos(lat), 0.0, np.sin(lat)]), t)
        place = scene.from_earth_fixed(GroundStation(latitude, 0.0).ecef(), t)
        line = toward_moon - place
        height = np.degrees(np.arcsin(np.sum(line * up, axis=1) / np.linalg.norm(line, axis=1)))
        best = max(best, float((height >= 10).mean()))
    assert 2 * best < SERVICE_GOAL_PERCENT / 100 - 0.05


def test_the_usual_three_stations_are_not_enough():
    design, chosen = RelayDesign(), stations("Istanbul", "Los Angeles", "Sydney")
    judgement = judge_relays(design, chosen, analyze_lunar_relay(design, chosen))
    assert limits_met(judgement) == [False, False, True]
    assert judgement["conditions"][0]["value"] == pytest.approx(95.3, abs=0.2)


def test_relay_rules_are_kept():
    chosen = stations("Istanbul")
    with pytest.raises(ValidationError, match="site_latitude_deg"):
        check_relay_rules(RelayDesign(site_latitude_deg=0), chosen)
    with pytest.raises(ValidationError, match="lowest angle"):
        check_relay_rules(RelayDesign(), stations("Istanbul", lowest=0.0))
    with pytest.raises(ValidationError, match="Higher orbits take longer"):
        check_relay_rules(RelayDesign(perilune_altitude_km=100, apolune_altitude_km=100), chosen)


# Save the Mars mission


def late(first, last, dry=600.0, fuel=1200.0, selected=None):
    return MissionDesign(
        arrival_start_date=first,
        arrival_end_date=last,
        dry_mass_kg=dry,
        propellant_kg=fuel,
        selected_arrival_date=selected,
        **MARS_RULES,
    )


@lru_cache(maxsize=1)
def late_window():
    return build_mission_plan(late(date(2034, 1, 20), date(2034, 2, 18)))


def test_the_old_arrival_day_is_out_of_reach_after_the_delay():
    days = {item.candidate.arrival_date: item for item in late_window().options}
    assert days["2034-01-26"].candidate.c3_km2_s2 > 12.2
    on_time = replace(late(date(2034, 1, 26), date(2034, 1, 26)), departure_date=date(2033, 4, 26))
    assert build_mission_plan(on_time).selected.candidate.c3_km2_s2 < 8


def test_only_a_few_days_save_the_mars_mission():
    speed = 335 * 0.00980665
    good = [
        item.candidate.arrival_date
        for item in late_window().options
        if item.candidate.c3_km2_s2 <= 12
        and LAUNCH_MASS_KG * exp(-item.capture_delta_v_km_s / speed) >= SPACECRAFT_GOAL_KG
    ]
    assert good == ["2034-01-31"] + [f"2034-02-0{day}" for day in range(1, 7)]
    # The day with the least launch energy is not one of them.
    least = min(late_window().options, key=lambda item: item.candidate.c3_km2_s2)
    assert least.candidate.arrival_date not in good


def test_save_the_mars_mission_can_be_won():
    day = date(2034, 2, 2)
    design = late(day, day, dry=685, fuel=1115)
    check_mars_rules(design)
    assert judge_mars(design, build_mission_plan(design))["passed"]
    greedy = replace(design, dry_mass_kg=700, propellant_kg=1100)
    assert limits_met(judge_mars(greedy, build_mission_plan(greedy))) == [True, False, True, True]
    heavy = replace(design, propellant_kg=1200)
    assert limits_met(judge_mars(heavy, build_mission_plan(heavy))) == [True, True, True, False]


def test_mars_rules_are_kept():
    for change in ({"capture_altitude_km": None}, {"departure_date": date(2033, 4, 26)}):
        with pytest.raises(ValidationError, match="challenge keeps"):
            check_mars_rules(replace(late(date(2034, 2, 1), date(2034, 2, 5)), **change))


# Land near Shackleton


@cache
def rescue(below, near=500.0, side="behind"):
    design = DockingDesign(behind_km=4000, below_km=below, near_m=near, side=side)
    check_rescue_rules(design)
    plan = plan_docking(design)
    return plan, judge_rescue(design, plan)


def met(answer):
    return [item["passed"] for item in answer["challenge"]["conditions"]]


def test_rescue_in_orbit_can_be_won_from_both_sides():
    # From below, the wait at the last stop costs propellant as well.
    for side, expected in (("behind", [64, 65, 66, 67]), ("below", [64, 65, 66])):
        won = [
            below for below in range(56, 74) if rescue(below, side=side)[1]["challenge"]["passed"]
        ]
        assert won == expected


def test_easy_answers_do_not_rescue_the_station():
    # The usual flight arrives a day too late, the fastest one burns too much fuel.
    assert met(rescue(20, near=250)[1])[:2] == [False, True]
    assert met(rescue(100)[1])[:2] == [True, False]
    # The usual last stop is too close for an engine failure.
    assert met(rescue(65, near=250)[1])[3] is False
    # Enough battery and fuel are not enough: this one arrives in the dark.
    assert met(rescue(62)[1]) == [True, True, False, True]


def test_ship_and_battery_share_one_clock():
    plan, answer = rescue(65)
    data = answer["rescue"]
    assert data["dock_h"] == pytest.approx(plan["duration_h"], abs=1e-3)
    assert len(data["frame_battery_percent"]) == len(plan["time_s"])
    # By hand: 6 kW are needed all the time, and 5 kW arrive in about 61 % of it.
    radius = plan["station_radius_km"]
    step = np.arange(5, plan["time_s"][-1], 10.0)
    angle = 2 * np.pi * step / (plan["period_min"] * 60)
    beside, ahead = np.radians([20, 150])
    sun = np.array([np.cos(beside) * np.cos(ahead), np.cos(beside) * np.sin(ahead), np.sin(beside)])
    place = radius * np.column_stack((np.cos(angle), np.sin(angle), 0 * angle))
    along = place @ sun
    dark = (along < 0) & (np.linalg.norm(place - along[:, None] * sun, axis=1) < 6378.137)
    assert 0.55 < 1 - dark.mean() < 0.67
    # No surplus ever reaches the battery, so the books are one line.
    left = 38 - (6 - 5 * (1 - dark.mean())) * plan["duration_h"]
    assert data["frame_battery_percent"][-1] == pytest.approx(100 * left / 40, abs=0.6)
    # After docking the ship feeds the station and the battery fills again.
    assert data["battery_percent"][-1] > data["frame_battery_percent"][-1] + 20


def test_a_late_ship_finds_an_empty_battery():
    data = rescue(20, near=250)[1]["rescue"]
    assert 10 < data["empty_h"] < 15
    assert data["frame_battery_percent"][-1] < 1


def test_rescue_rules_are_kept():
    for change in ({"behind_km": 600}, {"contact_speed_m_s": 0.4}, {"mass_kg": 7000}):
        with pytest.raises(ValidationError):
            check_rescue_rules(DockingDesign(**({"behind_km": 4000} | change)))


def test_height_of_the_earth_matches_the_landing_module():
    # Both use the same ephemeris, but build the angle in different axes.
    epoch = "2027-01-17T00:00:00Z"
    hours, _, earth = site_light(parse_epoch(epoch), SITE_LATITUDE_DEG, SITE_LONGITUDE_DEG)
    now = float(np.interp(0.0, hours, earth))
    assert earth_above_horizon_deg(epoch, 0, 0, "near")[0] == pytest.approx(now, abs=1e-3)


def test_horizon_drops_with_height():
    epoch = "2027-01-17T00:00:00Z"
    ground, high = earth_above_horizon_deg(epoch, [0, 0], [0, 15000], "near")
    dip = degrees(np.arccos(MOON_RADIUS_KM / (MOON_RADIUS_KM + 15)))
    assert high - ground == pytest.approx(dip, abs=0.01)
    assert dip == pytest.approx(7.5, abs=0.05)


def test_the_two_sides_lie_opposite_each_other():
    epoch = "2027-01-17T00:00:00Z"
    near, far = (earth_above_horizon_deg(epoch, -446_000, 0, side)[0] for side in ("near", "far"))
    middle = earth_above_horizon_deg(epoch, 0, 0, "near")[0]
    turned = degrees(446 / MOON_RADIUS_KM)
    # The Earth is 60 lunar distances of a radius away, so parallax adds a little to each.
    assert near - middle == pytest.approx(turned, abs=0.3)
    assert middle - far == pytest.approx(turned, abs=0.3)


def test_the_month_has_good_days_only_over_the_near_side():
    month = earth_month()
    ground = np.array(month["touchdown_deg"])
    start = {side: np.array(values) for side, values in month["start_deg"].items()}
    good = (ground >= EARTH_CLEARANCE_DEG) & (start["near"] >= EARTH_CLEARANCE_DEG)
    assert 0.3 < good.mean() < 0.45
    assert start["far"].max() < EARTH_CLEARANCE_DEG


def land(start_utc, side, hands_on_m=HANDS_ON_M + 5, vehicle="robotic"):
    """Autopilot down to ``hands_on_m``, then a pilot with simple rules and coarse controls."""
    lander, answer = vehicle_named(vehicle), None
    state = starting_state("orbit", vehicle)
    totals = {"silence_s": 0.0, "helped_s": 0.0}
    while True:
        clearance = state.height_m - float(ground_height_m(state.downrange_m))
        if clearance > hands_on_m:
            # Short steps near the hand-over, as in the browser.
            controls = {"autopilot": True, "seconds": 2.0 if clearance > 3 * hands_on_m else 0.15}
        else:
            # Twice a second: lose speed as hard as allowed, and sink slower when lower.
            sink = max(1.5, clearance / 22)
            across = float(np.clip(-state.horizontal_m_s / 3, -4.4, 4.4))
            up = 1.62 + float(np.clip((-sink - state.vertical_m_s) / 1.5, -1.2, 2.5))
            wanted = float(np.clip(round(degrees(atan2(across, up)) / 5) * 5, -70, 70))
            engine = hypot(across, up) * state.mass_kg / lander.max_thrust_n
            off = wanted - state.tilt_deg
            controls = {
                "throttle": min(1.0, max(0.1, round(engine * 20) / 20)),
                "turn": float(np.sign(off)) * min(1.0, abs(off) / 6),
                "seconds": 0.5,
            }
        answer = fly_to_shackleton(state, start_utc, side, vehicle=vehicle, **totals, **controls)
        state = FlightState(**answer["state"])
        totals = {key: answer["challenge"][key] for key in totals}
        if answer["status"] != "flying":
            return answer


def test_land_near_shackleton_can_be_won_by_a_simple_pilot():
    answer = land("2027-01-17T00:00:00Z", "near")
    assert answer["challenge"]["judgement"]["passed"], answer["challenge"]


@pytest.mark.parametrize(
    ("start_utc", "side"), [("2027-01-17T00:00:00Z", "far"), ("2027-01-03T00:00:00Z", "near")]
)
def test_a_wrong_day_or_side_loses_sight_of_the_earth(start_utc, side):
    answer = land(start_utc, side)
    silence = answer["challenge"]["judgement"]["conditions"][2]
    assert not silence["passed"]
    assert 20 < silence["value"] < 500


def test_the_autopilot_must_let_go():
    answer = land("2027-01-17T00:00:00Z", "near", hands_on_m=0)
    judgement = answer["challenge"]["judgement"]
    assert limits_met(judgement) == [True, True, True, False]


def test_leaving_the_moon_is_judged_too():
    up = FlightState(-1000, 39_990, 0, 300, 0, 900)
    answer = fly_to_shackleton(up, "2027-01-17T00:00:00Z", "near", seconds=2.0)
    judgement = answer["challenge"]["judgement"]
    assert answer["status"] == "away"
    assert limits_met(judgement)[:2] == [False, False]
    assert judgement["conditions"][1]["value"] is None


def test_shackleton_inputs_are_checked():
    state = starting_state("orbit", "robotic")
    with pytest.raises(ValidationError, match="near or the far"):
        fly_to_shackleton(state, "2027-01-17T00:00:00Z", "left")
    with pytest.raises(ValidationError, match="running totals"):
        fly_to_shackleton(state, "2027-01-17T00:00:00Z", "near", silence_s=-1)


# HTTP


def test_challenges_over_http():
    relay = {
        "relays": 1,
        "challenge": True,
        "site_minimum_elevation_deg": 5,
        "stations": [
            {
                "name": "Istanbul",
                "latitude_deg": 41.01,
                "longitude_deg": 28.98,
                "minimum_elevation_deg": 10,
            }
        ],
    }
    answer = client.post("/api/v1/lunar-relay/analyze", json=relay)
    assert answer.status_code == 200, answer.text
    assert limits_met(answer.json()["challenge"]) == [False, False, True]
    refused = client.post("/api/v1/lunar-relay/analyze", json=relay | {"duration_days": 3})
    assert refused.status_code == 422
    plain = client.post(
        "/api/v1/lunar-relay/analyze", json=relay | {"duration_days": 1, "challenge": False}
    )
    assert "challenge" not in plain.json()

    chase = {"behind_km": 4000, "below_km": 65, "near_m": 500, "challenge": True}
    rescued = client.post("/api/v1/rendezvous/docking", json=chase).json()
    assert rescued["challenge"]["passed"]
    assert len(rescued["rescue"]["frame_sunlit"]) == len(rescued["time_s"])
    wrong = client.post("/api/v1/rendezvous/docking", json=chase | {"mass_kg": 7000})
    assert wrong.status_code == 422
    usual = client.post("/api/v1/rendezvous/docking", json=chase | {"challenge": False}).json()
    assert "rescue" not in usual

    plan = {
        "departure_date": "2033-05-26",
        "arrival_start_date": "2034-02-01",
        "arrival_end_date": "2034-02-03",
        "selected_arrival_date": "2034-02-02",
        "c3_limit_km2_s2": 12,
        "parking_altitude_km": 300,
        "dry_mass_kg": 685,
        "propellant_kg": 1115,
        "specific_impulse_s": 335,
        "capture_altitude_km": 300,
    }
    url = "/api/v1/missions/earth-mars/plan"
    assert client.post(url, json=plan).json()["challenge"] is None
    assert client.post(url, json=plan | {"challenge": True}).json()["challenge"]["passed"]

    month = client.post("/api/v1/landing-simulator/shackleton", json={}).json()
    assert len(month["utc"]) == len(month["touchdown_deg"]) == 28 * 8 + 1
    ready = client.post("/api/v1/landing-simulator/prepare", json={"scenario": "orbit"}).json()
    step = client.post(
        "/api/v1/landing-simulator/shackleton/step",
        json={"state": ready["state"], "start_utc": month["utc"][130], "side": "near"},
    )
    assert step.status_code == 200, step.text
    assert step.json()["challenge"]["contact"] is True
    assert step.json()["challenge"]["judgement"] is None
