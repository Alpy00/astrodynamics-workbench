"""Drag lifetime: density table, averaged Gauss equations, disposal burn and the route."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from api.main import app
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.orbit_lifetime import (
    BASE_ALTITUDE_KM,
    BASE_DENSITY,
    LifetimeDesign,
    apogee_burn,
    averaged_rates,
    decay,
    density,
    plan_orbit_lifetime,
)

BETA = 2.2 * 1.0 / 150  # m²/kg


def test_density_reproduces_table_and_decreases():
    assert density(BASE_ALTITUDE_KM) == pytest.approx(BASE_DENSITY, rel=1e-12)
    profile = density(np.linspace(100, 1000, 500))
    assert np.all(np.diff(profile) < 0)
    assert density(500, factor=3) == pytest.approx(3 * density(500))


def test_circular_rate_matches_closed_form():
    a = EARTH_RADIUS + 400
    da, de = averaged_rates(a, 0.0, BETA, 1.0)
    expected = -density(400) * BETA * 1000 * np.sqrt(EARTH_MU * a)
    assert da == pytest.approx(expected, rel=1e-10)
    assert de == 0.0


@pytest.mark.parametrize(("perigee", "apogee"), [(300, 300), (250, 900)])
def test_averaged_rates_match_direct_integration(perigee, apogee):
    a = EARTH_RADIUS + (perigee + apogee) / 2
    e = (apogee - perigee) / (2 * a)
    rp = a * (1 - e)
    state = [rp, 0, 0, 0, np.sqrt(EARTH_MU * (1 + e) / rp), 0]

    def rhs(_t, y):
        r, v = y[:3], y[3:]
        radius, speed = np.linalg.norm(r), np.linalg.norm(v)
        drag = -0.5 * density(radius - EARTH_RADIUS) * BETA * 1000 * speed * v
        return np.r_[v, -EARTH_MU * r / radius**3 + drag]

    period = 2 * np.pi * np.sqrt(a**3 / EARTH_MU)
    turns = 5
    end = solve_ivp(rhs, (0, turns * period), state, method="DOP853", rtol=1e-12, atol=1e-12)
    r, v = end.y[:3, -1], end.y[3:, -1]
    energy = v @ v / 2 - EARTH_MU / np.linalg.norm(r)
    a_end = -EARTH_MU / (2 * energy)
    da, de = averaged_rates(a, e, BETA, 1.0)
    assert a_end - a == pytest.approx(da * turns * period, rel=0.02)
    if e > 0.005:
        momentum = np.linalg.norm(np.cross(r, v))
        e_end = np.sqrt(1 - momentum**2 / (EARTH_MU * a_end))
        assert e_end - e == pytest.approx(de * turns * period, rel=0.02)


def test_apogee_burn_matches_vis_viva():
    ra, rp_old, rp_new = EARTH_RADIUS + 550, EARTH_RADIUS + 550, EARTH_RADIUS + 300
    v_old = np.sqrt(EARTH_MU / ra)
    v_new = np.sqrt(EARTH_MU * (2 / ra - 2 / (ra + rp_new)))
    assert apogee_burn(rp_old - EARTH_RADIUS, 550, 300) == pytest.approx(v_old - v_new, rel=1e-12)
    assert apogee_burn(550, 550, 550) == pytest.approx(0, abs=1e-15)


def test_lifetime_shortens_with_density_and_lower_orbits():
    base, _ = decay(500, 500, BETA, 1.0)
    assert decay(500, 500, BETA, 3.0)[0] < base < decay(500, 500, BETA, 0.3)[0]
    assert decay(450, 450, BETA, 1.0)[0] < base < decay(550, 550, BETA, 1.0)[0]
    assert decay(1000, 1000, BETA, 1.0)[0] is None  # beyond the 200-year horizon


def test_disposal_burn_meets_the_rule():
    result = plan_orbit_lifetime(LifetimeDesign())
    assert not result["rule"]["compliant"]
    disposal = result["disposal"]
    assert disposal["lifetime_years"] <= 5.0
    assert disposal["lifetime_years"] > 4.9  # smallest burn, not an excessive one
    assert 0 < disposal["delta_v_m_s"] < result["direct_deorbit"]["delta_v_m_s"]
    history = result["history"]
    assert history["perigee_km"][-1] == pytest.approx(120, abs=0.5)
    assert np.all(np.diff(history["apogee_km"]) <= 1e-6)


def test_compliant_orbit_needs_no_burn():
    result = plan_orbit_lifetime(
        replace(LifetimeDesign(), perigee_altitude_km=400, apogee_altitude_km=400)
    )
    assert result["rule"]["compliant"] and result["disposal"] is None
    assert result["reentry_utc"].startswith("2027")


def test_invalid_designs():
    for change in (
        {"perigee_altitude_km": 600, "apogee_altitude_km": 500},
        {"mass_kg": 0},
        {"rule": "itu"},
        {"density_factor": 100},
    ):
        with pytest.raises(ValidationError):
            replace(LifetimeDesign(), **change).validate()


def test_route():
    client = TestClient(app)
    response = client.post(
        "/api/v1/orbit-lifetime/plan", json={"perigee_altitude_km": 450, "apogee_altitude_km": 450}
    )
    assert response.status_code == 200
    assert response.json()["rule"]["compliant"] is True
    assert client.post("/api/v1/orbit-lifetime/plan", json={"rule": "x"}).status_code == 422
