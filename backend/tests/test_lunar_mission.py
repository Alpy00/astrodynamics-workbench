"""Moon mission budget: staged rocket equation, mass bookkeeping and the coupled loop."""

from dataclasses import replace
from itertools import pairwise

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_mission import MissionDesign, burn, plan_lunar_mission, stage_propellant


def test_stage_propellant_satisfies_rocket_equation():
    payload, dry, fraction, isp, dv = 120.0, 300.0, 0.1, 320.0, 2500.0
    propellant = stage_propellant(dv, payload, dry, fraction, isp)
    full = payload + dry + (1 + fraction) * propellant
    empty = payload + dry + fraction * propellant
    assert np.log(full / empty) * isp * STANDARD_GRAVITY_KM_S2 * 1000 == pytest.approx(dv)
    assert burn(full, dv, isp) == pytest.approx(empty)


def test_stage_that_cannot_reach_its_delta_v():
    # (R - 1) f >= 1: every extra kilogram of propellant brings too much tank with it.
    assert stage_propellant(9000.0, 100.0, 100.0, 0.5, 300.0) is None


@pytest.fixture(scope="module")
def single():
    return plan_lunar_mission(MissionDesign())


def test_mass_bookkeeping_closes(single):
    phases, totals = single["phases"], single["totals"]
    assert phases[0]["mass_before_kg"] == pytest.approx(totals["mass_at_tli_kg"], abs=0.1)
    for before, after in pairwise(phases):
        assert after["mass_before_kg"] == pytest.approx(before["mass_after_kg"], abs=0.02)
    parts = sum(item["kg"] for item in single["mass_breakdown"])
    assert parts == pytest.approx(totals["mass_at_tli_kg"], abs=0.5)
    margin = next(i["kg"] for i in single["mass_breakdown"] if i["name"] == "Margin propellant")
    lander = single["stages"][-1]
    expected = MissionDesign().payload_kg + lander["dry_kg"] + lander["tank_kg"] + margin
    assert totals["landed_mass_kg"] == pytest.approx(expected, abs=0.5)


def test_budget_uses_the_transfer_and_landing_results(single):
    loi = next(p for p in single["phases"] if p["key"] == "loi")["delta_v_m_s"]
    assert 750 < loi < 900
    descent = single["landing"]["descent_m_s"]
    assert 1800 < descent < 2000
    assert single["totals"]["delta_v_after_tli_m_s"] == pytest.approx(
        sum(p["delta_v_m_s"] for p in single["phases"]), abs=0.2
    )


def test_payload_sensitivity_is_linear_and_capacity_consistent(single):
    payload = np.array(single["sensitivity"]["payload_kg"])
    mass = np.array(single["sensitivity"]["mass_vs_payload_kg"], dtype=float)
    assert np.allclose(np.diff(mass, 2), 0, atol=0.3)
    slope = (mass[-1] - mass[0]) / (payload[-1] - payload[0])
    at_max = mass[0] + slope * single["totals"]["max_payload_kg"]
    assert at_max == pytest.approx(single["totals"]["launcher_capacity_kg"], rel=1e-3)


def test_two_stage_drops_the_carrier_before_descent():
    result = plan_lunar_mission(replace(MissionDesign(), architecture="two-stage"))
    carrier, lander = result["stages"]
    doi = next(p for p in result["phases"] if p["key"] == "doi")
    assert doi["stage"] == "Lander"
    assert doi["mass_before_kg"] == pytest.approx(lander["wet_kg"], abs=0.1)
    assert result["totals"]["mass_at_tli_kg"] == pytest.approx(
        carrier["wet_kg"] + lander["wet_kg"], abs=0.1
    )


def test_invalid_designs():
    for change in ({"architecture": "three"}, {"tank_fraction": 0.9}, {"payload_kg": -1}):
        with pytest.raises(ValidationError):
            replace(MissionDesign(), **change).validate()
    with pytest.raises(ValidationError):
        plan_lunar_mission(replace(MissionDesign(), tank_fraction=0.5, isp_s=150))


def test_route():
    client = TestClient(app)
    response = client.post("/api/v1/lunar-mission/plan", json={"payload_kg": 50})
    assert response.status_code == 200
    assert response.json()["totals"]["fits"] is True
    assert client.post("/api/v1/lunar-mission/plan", json={"isp_s": 1000}).status_code == 422
