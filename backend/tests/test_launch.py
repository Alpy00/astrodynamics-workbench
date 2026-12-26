import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.exceptions import ValidationError
from astrodynamics.launch import (
    EARTH_MU,
    EARTH_RADIUS,
    LOWER,
    SAFE_PERIGEE_KM,
    UPPER,
    LaunchDesign,
    Stage,
    analyze_launch,
    fly,
    orbit_heights,
)

LB, LBF, FOOT_KM, NAUTICAL_KM = 0.45359237, 4.4482216152605, 0.0003048, 1.852


def speed_m_s(flight):
    return np.hypot(flight["up"][-1], flight["east"][-1]) * 1000


def test_without_gravity_and_air_the_rocket_equation_comes_out():
    design = LaunchDesign(lower=Stage(410_900, 22_200, 7_607_000, 311), lean_deg=0, latitude_deg=0)
    flight = fly(design, [0.0], gravity=False, air=False, spin=False, cutoff=False)
    assert speed_m_s(flight)[0] == pytest.approx(sum(design.ideal_m_s), rel=1e-6)


def test_the_empty_stage_is_dropped_exactly_once():
    design = LaunchDesign()
    start = 410_900 + 22_200 + 107_500 + 4_000 + design.payload_kg
    assert design.mass_kg == start
    first, second = design.ideal_m_s
    g = 9.80665
    assert first == pytest.approx(311 * g * np.log(start / (start - 410_900)))
    above = start - 410_900 - 22_200
    assert second == pytest.approx(348 * g * np.log(above / (above - 107_500)))
    # A heavier empty lower stage costs the lower stage only.
    heavy = LaunchDesign(lower=Stage(410_900, 32_200, 7_607_000, 311, 282))
    assert heavy.ideal_m_s[0] < first
    assert heavy.ideal_m_s[1] == pytest.approx(second)


def test_the_losses_add_up_to_the_missing_speed():
    for flight in analyze_launch(LaunchDesign(lean_deg=2.5, other_deg=1.0))["flights"]:
        budget = flight["budget_m_s"]
        lost = budget["engine"] + budget["gravity"] + budget["air"] + budget["lean"]
        assert budget["ideal"] - lost == pytest.approx(budget["ground_speed"], abs=1.0)
        assert min(budget["engine"], budget["gravity"], budget["air"]) > 0


def test_half_the_step_changes_nothing_that_matters():
    design = LaunchDesign()
    coarse, fine = fly(design, [2.5]), fly(design, [2.5], step_s=0.125)
    assert coarse["radius_km"][-1, 0] == pytest.approx(fine["radius_km"][-1, 0], abs=0.05)
    assert speed_m_s(coarse)[0] == pytest.approx(speed_m_s(fine)[0], abs=0.2)
    assert coarse["stop_s"][0] == pytest.approx(fine["stop_s"][0], abs=0.05)


def test_a_small_lean_reaches_orbit_and_straight_up_does_not():
    result = analyze_launch(LaunchDesign(lean_deg=2.5, other_deg=0.0))
    leaning, straight = result["flights"]
    assert leaning["outcome"] == "orbit"
    assert leaning["low_km"] > SAFE_PERIGEE_KM
    assert leaning["down_s"] is None
    assert straight["outcome"] == "falls"
    assert straight["low_km"] < 0
    assert straight["down_s"] > straight["stop_s"]
    assert straight["long"]["height_km"][-1] == pytest.approx(0, abs=1)
    # Gravity takes far more from the rocket that keeps climbing against it.
    assert straight["budget_m_s"]["gravity"] > 2 * leaning["budget_m_s"]["gravity"]
    # Straight up, the Earth turns away below: the rocket comes down west of the site.
    assert straight["down_distance_km"] < 0


def test_too_much_lean_ends_in_the_ground():
    flight = analyze_launch(LaunchDesign(payload_kg=22_800, lean_deg=4))["flights"][0]
    assert flight["outcome"] == "crashed"
    assert flight["stop_height_km"] == pytest.approx(0, abs=2)
    assert flight["height_km"][-1] == pytest.approx(0, abs=1)


def test_the_best_lean_and_its_window():
    design = LaunchDesign()
    result = analyze_launch(design)
    low, high = result["best"]["window_deg"]
    assert low < result["best"]["lean_deg"] < high
    inside = fly(design, [low + 0.01, high - 0.01])
    outside = fly(design, [low - 0.03, high + 0.03])
    for flight, reached in ((inside, True), (outside, False)):
        r, up, east = (flight[key][-1] for key in ("radius_km", "up", "east"))
        assert np.all((orbit_heights(r, up, east)[0] >= SAFE_PERIGEE_KM) == reached)


def test_a_payload_that_is_too_heavy_has_no_window():
    result = analyze_launch(LaunchDesign(payload_kg=45_000))
    assert result["best"]["window_deg"] is None
    assert result["flights"][0]["outcome"] != "orbit"


def test_orbit_heights_of_a_circle_and_of_an_escape():
    r = EARTH_RADIUS + 400
    low, high = orbit_heights(r, 0.0, np.sqrt(EARTH_MU / r))
    assert low == pytest.approx(400, abs=1e-3)
    assert high == pytest.approx(400, abs=1e-3)
    assert np.isinf(orbit_heights(r, 0.0, 1.5 * np.sqrt(EARTH_MU / r))[1])


def test_the_turning_earth_helps_a_launch_to_the_east():
    equator = analyze_launch(LaunchDesign(latitude_deg=0))
    north = analyze_launch(LaunchDesign(latitude_deg=60))
    assert equator["ground_spin_m_s"] == pytest.approx(465.1, abs=0.2)
    assert north["ground_spin_m_s"] == pytest.approx(232.6, abs=0.2)


def test_first_stage_of_apollo_11():
    """Weights and flight data: NASA SP-4029. F-1: 1,522,000 lbf, 263 s sea level, 304 s vacuum.

    The real rocket was steered by a program. The lean is chosen so that the direction at engine
    cutoff agrees; height, speed, distance and air load must then follow within 10 %.
    The engines ran 6.4 s before range zero while thrust built up, taken here at half flow.
    """
    flow = 5 * 1_522_000 * LBF / (9.80665 * 263)
    propellant = (3_305_786 + 1_424_889) * LB - 3.2 * flow
    lower = Stage(propellant, (287_531 + 5_442) * LB, 5 * 1_522_000 * LBF, 304, 263, 135.2, 0.8)
    above = (6_477_875 - 5_023_648) * LB
    upper = Stage((819_050 + 158_116) * LB, 79_714 * LB, 1_155_859 * LBF, 424)
    design = LaunchDesign(
        lower=lower,
        upper=upper,
        payload_kg=above - upper.propellant_kg - upper.dry_kg,
        width_m=10.06,
        latitude_deg=28.6,
        lean_start_s=13.2,
    )
    flight = fly(design, np.arange(0.2, 0.7, 0.01), until_s=161.63)
    r, up, east = (flight[key][-1] for key in ("radius_km", "up", "east"))
    ground = east - flight["spin_rad_s"] * r
    angle = np.degrees(np.arctan2(up, ground))
    pick = int(np.argmin(np.abs(angle - 19.114)))
    assert angle[pick] == pytest.approx(19.114, abs=0.6)
    distance = (flight["angle_rad"][-1] - flight["spin_rad_s"] * 161.63) * EARTH_RADIUS
    assert r[pick] - EARTH_RADIUS == pytest.approx(35.701 * NAUTICAL_KM, rel=0.10)
    assert np.hypot(up, ground)[pick] == pytest.approx(7851.9 * FOOT_KM, rel=0.10)
    assert distance[pick] == pytest.approx(50.529 * NAUTICAL_KM, rel=0.10)
    peak = flight["dynamic_pa"][:, pick]
    assert peak.max() == pytest.approx(735.17 * 47.88026, rel=0.15)
    assert flight["time_s"][peak.argmax()] == pytest.approx(83.0, abs=8)


@pytest.mark.parametrize(
    "change",
    [
        {"payload_kg": 400_000},
        {"payload_kg": float("nan")},
        {"lean_deg": -1},
        {"lean_start_s": 0},
        {"width_m": 0},
        {"latitude_deg": 91},
        {"lower": Stage(410_900, 22_200, 7_607_000, 282, 311)},
        {"upper": Stage(107_500, 4_000, 934, 348)},
    ],
)
def test_impossible_rockets_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_launch(LaunchDesign(**change))


def test_default_stages_are_the_published_ones():
    assert LOWER.propellant_kg + LOWER.dry_kg == 433_100
    assert UPPER.propellant_kg + UPPER.dry_kg == 111_500
    assert LOWER.burn_s == pytest.approx(149.4, abs=0.1)


def test_api_round_trip():
    client = TestClient(app)
    response = client.post(
        "/api/v1/launch/analyze", json={"payload_kg": 10_000, "lean_deg": 2.8, "other_deg": 1}
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["flights"]) == 2
    assert len(body["times_s"]) == len(body["flights"][0]["height_km"])
    assert len(body["long_times_s"]) == len(body["flights"][1]["long"]["angle_deg"])
    refused = client.post("/api/v1/launch/analyze", json={"payload_kg": 400_000})
    assert refused.status_code == 422
