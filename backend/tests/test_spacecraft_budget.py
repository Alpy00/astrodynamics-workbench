from dataclasses import asdict, replace
from math import asin, cos, exp, log, pi, radians, sqrt

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routes.spacecraft import BudgetRequest
from astrodynamics.exceptions import ValidationError
from astrodynamics.link_budget import RadioLink
from astrodynamics.pointing import PointingDesign, turn_time_s
from astrodynamics.spacecraft_budget import (
    G0,
    BudgetDesign,
    analyze_budget,
    camera_estimate,
    slant_range_km,
    solve,
    wheel_mass_kg,
)

DESIGN = BudgetDesign()


def kilograms(result):
    return {part["key"]: part["kg"] for part in result["parts"]}


def test_parts_add_up_and_each_margin_appears_once():
    result = analyze_budget(DESIGN)
    parts = kilograms(result)
    assert sum(parts.values()) == pytest.approx(result["total_kg"], abs=0.01)
    dry = sum(kg for key, kg in parts.items() if key not in ("margin", "fuel"))
    assert parts["margin"] == pytest.approx(0.2 * dry, rel=1e-3)
    loads = {load["key"]: load["average_w"] for load in result["loads"]}
    needs = loads["camera"] + loads["radio"] + loads["other"]
    assert loads["margin"] == pytest.approx(0.2 * needs, rel=1e-3)
    assert result["load_w"] == pytest.approx(1.2 * needs, rel=1e-3)
    # The names are unique, so no line can hide a second margin.
    assert len(parts) == len(result["parts"])


def test_without_margins_nothing_is_added():
    result = analyze_budget(replace(DESIGN, mass_margin_percent=0, power_margin_percent=0))
    assert kilograms(result)["margin"] == 0
    assert result["loads"][-1]["average_w"] == 0


def test_result_solves_the_equations_directly():
    """With the wheels known, the total mass follows from one linear equation."""
    result = analyze_budget(DESIGN)
    parts, speeds = kilograms(result), result["fuel"]
    share = 1 - exp(-(speeds["drag_m_s"] + speeds["down_m_s"] + 30) / (G0 * 220))
    fixed = sum(parts[key] for key in ("camera", "radio", "array", "battery", "wheels", "other"))
    grow = 1.2 / 0.75
    total = grow * fixed / (1 - share - grow * 0.15 * share)
    assert result["total_kg"] == pytest.approx(total, rel=1e-3)


def test_fuel_follows_the_rocket_equation():
    result = analyze_budget(DESIGN)
    change = G0 * 220 * -log(result["dry_kg"] / result["total_kg"])
    speeds = result["fuel"]
    assert change == pytest.approx(sum(speeds.values()), rel=1e-3)


def test_panels_and_battery_match_a_hand_calculation():
    result = analyze_budget(DESIGN)
    power, load = result["power"], result["load_w"]
    dark, lap = power["shadow_min"], power["lap_min"]
    # What the battery gives in the dark must come back in the light, with 10 % loss.
    light_w = load * (1 + dark / 0.9 / (lap - dark))
    assert power["array_m2"] == pytest.approx(light_w / 1361 / 0.22, rel=0.01)
    assert power["battery_wh"] == pytest.approx(load * dark / 60 / 0.3, rel=0.02)
    # Longest possible shadow at this height, with the Sun in the plane.
    radius = 6378.137 + 510
    longest = lap * asin(6378.137 / radius) / pi
    assert 0.93 * longest < dark < longest * 1.01


def test_a_dawn_orbit_has_the_shorter_shadow():
    noon = analyze_budget(DESIGN)["power"]
    dawn = analyze_budget(replace(DESIGN, crossing_hour=6))["power"]
    assert dawn["shadow_min"] < 0.8 * noon["shadow_min"]
    assert dawn["battery_wh"] < noon["battery_wh"]


def test_transmitter_closes_the_link_exactly():
    radio = analyze_budget(DESIGN)["radio"]
    assert radio["rate_mbit_s"] == pytest.approx(1000e3 / 3600, abs=0.01)
    link = RadioLink(
        frequency_ghz=8.2,
        transmitter_power_w=radio["transmitter_w"],
        satellite_antenna_gain_dbi=radio["gain_dbi"],
        dish_diameter_m=3.7,
        data_rate_bps=radio["rate_mbit_s"] * 1e6,
        aiming_error_deg=0.5,
    )
    margin = float(link.margin_db(radio["distance_km"], 10.0))
    assert margin == pytest.approx(link.required_margin_db, abs=0.03)


def test_slant_range_from_the_triangle():
    distance = slant_range_km(510, 10)
    radius = 6378.137
    expected = radius**2 + distance**2 + 2 * radius * distance * cos(radians(80))
    assert sqrt(expected) == pytest.approx(radius + 510)
    assert slant_range_km(510, 90) == pytest.approx(510)


def test_wheels_deliver_the_turn():
    result = analyze_budget(DESIGN)
    wheels, size = result["wheels"], result["size_m"]
    assert turn_time_s(
        wheels["inertia_kg_m2"], radians(60), 0.85 * wheels["torque_nm"], wheels["momentum_nms"]
    ) == pytest.approx(40, rel=1e-3)
    same = PointingDesign(
        mass_kg=result["total_kg"],
        width_m=size["width"],
        height_m=size["height"],
        panel_mass_kg=kilograms(result)["array"],
        panel_span_m=size["span"],
    )
    assert same.inertia[0] == pytest.approx(wheels["inertia_kg_m2"], rel=1e-3)


def test_estimates_agree_with_the_real_parts_behind_them():
    for momentum, mass in ((1, 1.1), (4, 3.2), (8, 4.4), (16, 7.5)):
        assert wheel_mass_kg(momentum) == pytest.approx(mass, rel=0.12)
    assert camera_estimate(0.65)[0] == pytest.approx(195)
    # The small camera was not used for the law: it is a check.
    assert camera_estimate(0.20)[0] == pytest.approx(18.5, rel=0.03)


def test_one_kilogram_costs_more_than_one_kilogram():
    result = analyze_budget(DESIGN)
    assert 1.6 < result["extra_per_kg"] < 3


@pytest.mark.parametrize(
    "change",
    [
        {"mirror_m": 0.5},
        {"other_mass_kg": 40},
        {"other_power_w": 200},
        {"turn_s": 20},
        {"years": 10},
        {"structure_percent": 35},
        {"reserve_m_s": 200},
        {"altitude_km": 400},
    ],
)
def test_harder_tasks_make_it_heavier(change):
    assert (
        analyze_budget(replace(DESIGN, **change))["total_kg"] > analyze_budget(DESIGN)["total_kg"]
    )


def test_the_start_value_does_not_matter():
    total = solve(DESIGN)["total_kg"]
    for start in (5, 5000):
        assert solve(DESIGN, start_kg=start)["total_kg"] == pytest.approx(total, rel=1e-7)


def test_an_impossible_satellite_is_marked_and_shows_its_gap():
    for change in ({"reserve_m_s": 3000}, {"structure_percent": 95}):
        result = analyze_budget(replace(DESIGN, **change))
        assert result["converged"] is False
        assert result["total_kg"] is None
        assert result["parts"] is None
        assert result["gap_kg"] is None or result["gap_kg"] > 1
        assert len(result["history_kg"]) > 5


def test_a_slowly_settling_satellite_is_still_found():
    result = analyze_budget(replace(DESIGN, structure_percent=70, mass_margin_percent=60))
    assert result["converged"]
    assert result["rounds"] > 15


def test_known_camera_mass_counts_as_an_input():
    result = analyze_budget(replace(DESIGN, camera_mass_kg=30, camera_power_w=50))
    assert kilograms(result)["camera"] == 30
    assert result["parts"][0]["source"] == "input"
    assert analyze_budget(DESIGN)["parts"][0]["source"] == "estimate"


def test_changes_are_sorted_and_name_real_inputs():
    changes = analyze_budget(DESIGN)["changes"]
    added = [item["added_kg"] for item in changes]
    assert added == sorted(added, reverse=True)
    assert changes[0]["input"] == "mirror_m"
    assert {item["input"] for item in changes} <= set(asdict(DESIGN))


@pytest.mark.parametrize(
    "change",
    [{"mirror_m": 0}, {"antenna_m": 0.01}, {"camera_minutes": 90, "altitude_km": 250}],
)
def test_impossible_inputs_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_budget(replace(DESIGN, **change))


def test_api_has_the_same_defaults_and_answers():
    assert BudgetRequest().model_dump() == asdict(DESIGN)
    client = TestClient(app)
    response = client.post("/api/v1/spacecraft-budget/analyze", json={"antenna_m": 0.1})
    assert response.status_code == 200
    assert response.json()["converged"] is True
    broken = client.post("/api/v1/spacecraft-budget/analyze", json={"reserve_m_s": 3000})
    assert broken.status_code == 200
    assert broken.json()["parts"] is None
    assert client.post("/api/v1/spacecraft-budget/analyze", json={"mirror_m": 9}).status_code == 422
