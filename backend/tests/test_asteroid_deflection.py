from datetime import date

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.asteroid_deflection import (
    YEAR_S,
    DeflectionDesign,
    _earth,
    _fall_time_s,
    _hyperbola,
    analyze_deflection,
    asteroid_at_impact,
    closest_offsets,
    impact_velocity_change,
    pushed_states,
)
from astrodynamics.constants import AU_KM, SUN_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal
from astrodynamics.mars_arrival import impact_parameter

pytestmark = pytest.mark.filterwarnings("ignore::erfa.ErfaWarning")


def test_dart_published_result():
    """Cheng et al. (2023), extended data table 1: 2.70 ± 0.10 mm/s along the orbit, beta 3.61."""
    velocity = np.array([3.57399, -4.64106, -1.85622])  # km/s, relative to Dimorphos
    ejecta = np.array([-0.72410, 0.65198, 0.22495])
    along = np.array([-0.689282, 0.716645, 0.106350])
    mass = np.pi / 6 * 177 * 174 * 116 * 2400  # the measured ellipsoid at 2400 kg/m³
    change = impact_velocity_change(579.4, velocity, mass, 3.61, ejecta)
    assert change @ along * 1e6 == pytest.approx(-2.70, abs=0.10)
    # Without thrown-out rock only the spacecraft's own momentum counts.
    plain = impact_velocity_change(579.4, velocity, mass, 1.0, ejecta)
    assert np.allclose(plain * mass, 579.4 * velocity)


def test_no_push_leaves_the_orbit_alone():
    result = analyze_deflection(DeflectionDesign(speed_change_cm_s=0))
    assert result["missed"] is False
    assert result["displacement_km"] < 0.01
    assert result["earth_view"]["new_km"] == result["earth_view"]["planned_km"]


def test_the_invented_orbit_has_the_wanted_size_shape_and_tilt():
    design = DeflectionDesign()
    earth = _earth(design.impact_date)
    state = asteroid_at_impact(design, earth)
    r, v = state[:3], state[3:]
    energy = v @ v / 2 - SUN_MU_KM3_S2 / np.linalg.norm(r)
    assert -SUN_MU_KM3_S2 / (2 * energy) / AU_KM == pytest.approx(1.35)
    h = np.cross(r, v)
    e = np.cross(v, h) / SUN_MU_KM3_S2 - r / np.linalg.norm(r)
    assert np.linalg.norm(e) == pytest.approx(0.32)
    # The Earth is within 0.01° of the ecliptic, and so is the crossing point.
    assert np.degrees(np.arccos(h[2] / np.linalg.norm(h))) == pytest.approx(6, abs=0.01)
    assert r @ v > 0
    inbound = asteroid_at_impact(DeflectionDesign(outbound=False), earth)
    assert r @ inbound[3:] < 0


def test_waiting_makes_it_harder():
    month, year, decade = (
        analyze_deflection(DeflectionDesign(warning_years=years)) for years in (1 / 12, 1, 8)
    )
    assert month["displacement_km"] < 40
    assert year["displacement_km"] == pytest.approx(1054, rel=0.01)
    assert decade["displacement_km"] > 8 * year["displacement_km"]
    assert month["needed_cm_s"] > 50 * year["needed_cm_s"]


def test_the_needed_push_just_misses():
    design = DeflectionDesign(warning_years=3)
    needed = analyze_deflection(design)["needed_cm_s"]
    result = analyze_deflection(DeflectionDesign(warning_years=3, speed_change_cm_s=needed))
    assert result["displacement_km"] == pytest.approx(result["capture_km"], rel=1e-3)
    assert result["closest_km"] == pytest.approx(EARTH_RADIUS, rel=2e-3)


def test_small_pushes_add_up_linearly_and_both_directions_help_equally():
    one = analyze_deflection(DeflectionDesign(speed_change_cm_s=0.5))
    two = analyze_deflection(DeflectionDesign(speed_change_cm_s=1.0))
    assert two["displacement_km"] == pytest.approx(2 * one["displacement_km"], rel=1e-3)
    assert two["other_direction_km"] == pytest.approx(two["displacement_km"], rel=1e-3)


def test_offset_agrees_with_a_direct_search():
    design = DeflectionDesign(warning_years=6, speed_change_cm_s=5)
    earth = _earth(design.impact_date)
    state = pushed_states(asteroid_at_impact(design, earth), 6 * YEAR_S, 5e-5)
    gap, delay = closest_offsets(state, earth)
    times = np.linspace(delay[0] - 40000, delay[0] + 40000, 4001)
    path = propagate_universal(np.tile(state[0], (4001, 1)), times, SUN_MU_KM3_S2)
    home = propagate_universal(np.tile(earth, (4001, 1)), times, SUN_MU_KM3_S2)
    distance = np.linalg.norm(path[:, :3] - home[:, :3], axis=1)
    assert np.linalg.norm(gap[0]) == pytest.approx(distance.min(), rel=1e-5)
    assert times[distance.argmin()] == pytest.approx(delay[0], abs=25)


def test_the_bent_path_near_the_earth():
    speed, closest = 8.0, 12_000.0
    seconds = np.linspace(-40000, 40000, 81)
    x, y = _hyperbola(seconds, closest, speed)
    fastest = np.sqrt(speed**2 + 2 * EARTH_MU / closest)
    start = np.array([[closest, 0, 0, 0, fastest, 0]])
    check = propagate_universal(np.repeat(start, 81, axis=0), seconds, EARTH_MU)
    assert np.allclose(x, check[:, 0], atol=1e-3)
    assert np.allclose(y, check[:, 1], atol=1e-3)
    radius = float(np.hypot(x[0], y[0]))
    assert _fall_time_s(radius, closest, speed) == pytest.approx(40000, rel=1e-9)
    b = impact_parameter(closest, speed, EARTH_MU)
    assert b > closest


def test_impactor_uses_momentum_and_says_how_heavy_it_must_be():
    design = DeflectionDesign(method="impactor", warning_years=8)
    result = analyze_deflection(design)
    expected = 580 * 6.1 * 3.6 / design.asteroid_mass_kg * 1e5
    assert result["change_cm_s"] == pytest.approx(expected)
    heavy = analyze_deflection(
        DeflectionDesign(
            method="impactor", warning_years=8, impactor_mass_kg=result["needed_impactor_kg"] * 1.01
        )
    )
    assert heavy["missed"] is True


def test_passage_ends_on_the_ground_or_flies_by():
    hit = analyze_deflection(DeflectionDesign(warning_years=1))["earth_view"]
    radius = np.linalg.norm(hit["planned_km"], axis=1)
    assert radius[-1] == pytest.approx(EARTH_RADIUS, abs=1)
    assert np.interp(0, hit["hours"], radius) == pytest.approx(EARTH_RADIUS, rel=0.05)
    miss = analyze_deflection(DeflectionDesign(warning_years=20, speed_change_cm_s=5))
    path = np.linalg.norm(miss["earth_view"]["new_km"], axis=1)
    assert miss["missed"] and miss["earth_view"]["new_hit_h"] is None
    assert path.min() == pytest.approx(miss["closest_km"], rel=0.02)


@pytest.mark.parametrize(
    "change",
    [
        {"semi_major_axis_au": 3, "eccentricity": 0.1},
        {"warning_years": 0},
        {"method": "laser"},
        {"diameter_m": float("inf")},
        {"impact_date": date(1990, 1, 1)},
        {"semi_major_axis_au": 1.0, "eccentricity": 0.0167, "inclination_deg": 0},
    ],
)
def test_bad_inputs_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_deflection(DeflectionDesign(**change))


def test_api():
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/asteroid-deflection/analyze",
            json={"impact_date": "2050-03-01", "warning_years": 8},
        )
        assert response.status_code == 200
        body = response.json()
        assert len(body["scan"]["years"]) == 260 and len(body["earth_view"]["hours"]) == 401
        assert "invented" in body["notices"][0]
        bad = client.post("/api/v1/asteroid-deflection/analyze", json={"semi_major_axis_au": 4})
        assert bad.status_code == 422 and "never meets" in bad.json()["detail"]
