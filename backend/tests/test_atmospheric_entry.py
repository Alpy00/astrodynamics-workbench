import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.atmospheric_entry import (
    EntryDesign,
    analyze_entry,
    contact_heating,
    corridor,
    fly,
    glow_heating,
    no_air,
    rule_of_thumb_g,
    time_until_return_s,
)
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal

STARDUST = EntryDesign(
    speed_km_s=12.6,
    angles_deg=(6.5, 8.4, 12),
    mass_kg=45.8,
    diameter_m=0.811,
    nose_radius_m=0.2286,
    drag_coefficient=1.5,
    limit_g=40,
)


def test_without_air_there_is_no_drag_no_heat_and_energy_stays():
    flight = fly(11.0, [3.0, 6.0], 350, air=no_air)
    assert np.all(flight["load_g"] == 0)
    assert np.all(contact_heating(flight["density"], flight["speed_km_s"], 1.0) == 0)
    assert np.all(glow_heating(flight["density"], flight["speed_km_s"], 1.0) == 0)
    r = flight["height_km"] + EARTH_RADIUS
    energy = flight["speed_km_s"] ** 2 / 2 - EARTH_MU / r
    for index, last in enumerate(flight["last"]):
        assert np.allclose(energy[: last + 1, index], energy[0, index], rtol=1e-9)
        spin = (r * flight["speed_km_s"] * np.cos(flight["path_rad"]))[: last + 1, index]
        assert np.allclose(spin, spin[0], rtol=1e-9)


def test_straight_path_through_exponential_air_matches_allen_and_eggers():
    """Without gravity the exact peak is v² sin(angle) / (2 e H g), whatever the capsule weighs."""
    scale = 7.1

    def air(height):
        return 1.225 * np.exp(-height / scale)

    for ballistic in (100.0, 400.0):
        # Without gravity `fly` also drops the turning term, so the angle against the local
        # horizon stays constant, which is the assumption of the published solution.
        flight = fly(7.5, [20.0, 45.0], ballistic, air=air, gravity=False, step_s=0.2)
        for index, angle in enumerate((20.0, 45.0)):
            peak = flight["load_g"][: flight["last"][index] + 1, index].max()
            assert peak == pytest.approx(rule_of_thumb_g(7.5, angle), rel=2e-3)


def test_steep_entry_in_real_air_is_near_the_rule_of_thumb():
    result = analyze_entry(EntryDesign(angles_deg=(20, 30, 40)))
    for flight in result["flights"]:
        assert flight["peak_load_g"] == pytest.approx(flight["rule_of_thumb_g"], rel=0.12)


def test_stardust_capsule():
    """The capsule that landed in 2006 felt 32.89 g (AIAA 2008-1198). NASA planned with 1200 W/cm².

    Its inertial entry of 12.9 km/s at 8.2° is 12.6 km/s at 8.4° through the turning air. The
    winter air over Utah was not the standard one, so the load agrees only to 15%.
    """
    flight = analyze_entry(STARDUST)["flights"][1]
    assert flight["outcome"] == "down"
    assert flight["peak_load_g"] == pytest.approx(32.89, rel=0.15)
    assert flight["peak_heating_w_cm2"] == pytest.approx(1200, rel=0.30)


def test_a_smaller_step_gives_the_same_flight():
    coarse, fine = (fly(11, [5.5, 6, 8], 300, step_s=step) for step in (0.5, 0.05))
    assert np.allclose(coarse["load_g"].max(axis=0), fine["load_g"].max(axis=0), rtol=3e-4)
    ends = [flight["time_s"][flight["last"]] for flight in (coarse, fine)]
    assert np.allclose(*ends, atol=0.6)


def test_shallow_entry_is_gentler_but_takes_more_heat():
    shallow, _, steep = analyze_entry(EntryDesign(angles_deg=(1.5, 4, 12)))["flights"]
    assert shallow["peak_load_g"] == pytest.approx(8.6, abs=0.1)
    assert steep["peak_load_g"] == pytest.approx(36.3, abs=0.3)
    assert shallow["total_heat_j_cm2"] / steep["total_heat_j_cm2"] == pytest.approx(2.4, abs=0.1)
    assert shallow["peak_heating_w_cm2"] < steep["peak_heating_w_cm2"]
    assert shallow["ground_distance_km"] > 5 * steep["ground_distance_km"]


def test_return_from_the_moon_has_a_corridor():
    design = EntryDesign(speed_km_s=11.0, angles_deg=(3, 6, 12))
    result = analyze_entry(design)
    assert [flight["outcome"] for flight in result["flights"]] == ["out", "down", "down"]
    free, steered = result["corridor"], result["steered_corridor"]
    assert 5 < free["shallow_deg"] < free["steep_deg"] < 7
    assert steered["shallow_deg"] < free["shallow_deg"]
    assert steered["steep_deg"] > free["steep_deg"]
    # Just outside the shallow edge it leaves again, just inside the steep edge it keeps the limit.
    edge = free["shallow_deg"]
    probe = fly(11.0, [edge - 0.02, edge + 0.02, free["steep_deg"] - 0.02], design.ballistic_kg_m2)
    assert list(probe["outcome"]) == ["out", "down", "down"]
    assert probe["load_g"][:, 2].max() < design.limit_g


def test_no_corridor_when_the_limit_is_too_low():
    result = corridor(EntryDesign(speed_km_s=11.0, limit_g=3), 0, 0)
    assert result["open"] is False and result["width_deg"] == 0


def test_the_way_back_after_a_skip_follows_kepler():
    speed, path = 10.5, np.radians(4)
    seconds = time_until_return_s(speed, path)
    r = EARTH_RADIUS + 125
    state = np.array([[r, 0, 0, speed * np.sin(path), speed * np.cos(path), 0]])
    after = propagate_universal(state, np.array([seconds]), EARTH_MU)[0]
    assert np.linalg.norm(after[:3]) == pytest.approx(r, abs=1e-3)
    assert after[:3] @ after[3:] < 0
    assert time_until_return_s(11.3, path) is None


def test_lift_softens_the_flight_and_a_blunt_nose_cools_it():
    plain, lifted = (
        analyze_entry(EntryDesign(lift_to_drag=lift))["flights"][1] for lift in (0, 0.3)
    )
    assert lifted["peak_load_g"] < 0.5 * plain["peak_load_g"]
    nose = analyze_entry(EntryDesign())["nose"]
    assert nose["touch_w_cm2"][0] == pytest.approx(10 * nose["touch_w_cm2"][-1], rel=1e-2)
    assert max(nose["glow_w_cm2"]) == 0
    fast = analyze_entry(STARDUST)["nose"]
    assert fast["glow_w_cm2"][-1] > fast["glow_w_cm2"][0]


@pytest.mark.parametrize(
    "change",
    [
        {"speed_km_s": 5},
        {"angles_deg": (0.1, 2, 3)},
        {"mass_kg": 0},
        {"mass_kg": 5, "diameter_m": 10},
        {"limit_g": float("nan")},
        {"lift_to_drag": -0.1},
    ],
)
def test_bad_inputs_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_entry(EntryDesign(**change))


def test_api():
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/atmospheric-entry/analyze",
            json={"speed_km_s": 11, "angles_deg": [3, 6, 12]},
        )
        assert response.status_code == 200
        body = response.json()
        assert len(body["flights"]) == 3 and len(body["times_s"]) == 401
        assert len(body["flights"][0]["height_km"]) == 401
        bad = client.post("/api/v1/atmospheric-entry/analyze", json={"speed_km_s": 3})
        assert bad.status_code == 422
        assert "6 to 16" in bad.json()["detail"]
