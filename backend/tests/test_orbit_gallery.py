"""Each gallery orbit must have the property it is famous for."""

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import cr3bp
from astrodynamics import orbit_gallery as gallery
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import ValidationError
from astrodynamics.orbital_elements import cartesian_state_to_elements


def test_sun_synchronous_plane_follows_the_mean_sun():
    # A 700 km circular Sun-synchronous orbit is a textbook 98.2 degrees.
    tilt = gallery.sun_synchronous_inclination(EARTH_RADIUS + 700)
    assert tilt == pytest.approx(98.19, abs=0.02)
    assert gallery.secular_rates(EARTH_RADIUS + 700, 0, tilt)[0] == pytest.approx(360 / 365.2422)
    with pytest.raises(ValidationError):
        gallery.sun_synchronous_inclination(EARTH_RADIUS + 8000)


def test_node_drift_agrees_with_the_integrated_orbit():
    shape = gallery.shapes()["sun-synchronous"]
    turns = 15
    days = turns * gallery.period_days(shape.a_km)
    _, r, v = gallery.propagate_shape(shape, days, samples=turns * 60 + 1)
    normals = np.cross(r, v)
    node = np.unwrap(np.arctan2(normals[:, 0], -normals[:, 1]))
    fitted = np.degrees(np.polyfit(np.linspace(0, days, len(node)), node, 1)[0])
    assert fitted == pytest.approx(360 / 365.2422, rel=0.02)


def test_critical_inclination_holds_the_perigee():
    shape = gallery.shapes()["molniya"]
    assert shape.inclination_deg == pytest.approx(63.435, abs=0.001)
    assert abs(gallery.secular_rates(shape.a_km, shape.e, shape.inclination_deg)[1]) < 1e-12
    tilted = gallery.explore_orbit("molniya", 40.0)
    assert tilted["facts"]["perigee_drift_deg_day"] > 0.1
    assert tilted["reference_inclination_deg"] == shape.inclination_deg


def test_synchronous_orbits_stand_still_or_repeat():
    still = gallery.explore_orbit("geostationary")["ground"]
    assert np.ptp(still["longitude_deg"]) < 0.05 and np.abs(still["latitude_deg"]).max() < 1e-6
    for name in ("molniya", "tundra", "quasi-zenith", "navigation"):
        ground = gallery.explore_orbit(name)["ground"]
        change = (ground["longitude_deg"][-1] - ground["longitude_deg"][0] + 180) % 360 - 180
        assert abs(change) < 0.1, name
        assert ground["latitude_deg"][-1] == pytest.approx(ground["latitude_deg"][0], abs=0.1)


def test_energy_is_conserved_by_the_bulge_model():
    shape = gallery.shapes()["transfer"]
    _, r, v = gallery.propagate_shape(shape)
    radius = np.linalg.norm(r, axis=1)
    bulge = (
        gallery.EARTH_J2
        * EARTH_MU
        * EARTH_RADIUS**2
        / (2 * radius**3)
        * (3 * (r[:, 2] / radius) ** 2 - 1)
    )
    energy = np.sum(v**2, axis=1) / 2 - EARTH_MU / radius + bulge
    assert np.ptp(energy) < 5e-6


def test_frozen_lunar_orbit_stays_frozen_and_its_neighbour_does_not():
    drift = gallery.explore_orbit("frozen")["drift"]
    assert min(drift["argument_deg"]) > 75 and max(drift["argument_deg"]) < 105
    assert min(drift["lowest_altitude_km"]) > 400
    # The same orbit tilted over the poles is stretched by the Earth until it hits the Moon.
    assert drift["impact_day"] is None
    assert 10 < drift["ordinary"]["impact_day"] < 100


def test_three_body_orbits_close():
    for name in ("near-rectilinear", "l2-halo", "distant-retrograde", "figure-eight"):
        facts = gallery.explore_orbit(name)["facts"]
        assert facts["closure_km"] < 1.0, name
    assert gallery.explore_orbit("distant-retrograde")["facts"]["error_growth"] == pytest.approx(
        1.0, abs=1e-3
    )
    path = np.array(gallery.explore_orbit("distant-retrograde")["rotating"])
    assert np.cross(path[0, :2], path[1, :2]) < 0  # Backwards around the Moon.


def test_figure_eight_reproduces_arenstorf_and_keeps_its_jacobi_constant():
    mu, x, speed, period = gallery._ARENSTORF
    state, found = gallery.figure_eight_orbit(mu, steps=1)
    assert state[0] == pytest.approx(x) and state[4] == pytest.approx(speed, abs=1e-6)
    assert found == pytest.approx(period, abs=1e-4)
    state, period = gallery.figure_eight_orbit()
    flight = cr3bp.propagate(state, period, samples=200)
    constant = [cr3bp.jacobi_constant(row, cr3bp.MU) for row in flight.y.T]
    assert np.ptp(constant) < 1e-7


def test_views_agree_and_distances_are_consistent():
    result = gallery.explore_orbit("near-rectilinear")
    fixed, turning = np.array(result["inertial"]), np.array(result["rotating"])
    assert np.allclose(np.linalg.norm(fixed, axis=1), np.linalg.norm(turning, axis=1), atol=0.3)
    assert result["facts"]["period_days"] == pytest.approx(cr3bp.NRHO_9_2_PERIOD_DAYS, abs=1e-6)


def test_lunar_resonant_orbit_keeps_its_distance_from_the_moon():
    result = gallery.explore_orbit("lunar-resonant")
    assert result["facts"]["closest_to_moon_km"] > 200_000
    shape = gallery.shapes()["lunar-resonant"]
    _, r, v = gallery.propagate_shape(shape)
    start, end = (cartesian_state_to_elements(r[i], v[i], EARTH_MU) for i in (0, -1))
    assert end.semi_major_axis_km == pytest.approx(start.semi_major_axis_km, rel=0.03)


def test_route_and_errors():
    client = TestClient(app)
    for name in ("station", "low-polar", "triangular"):
        response = client.post("/api/v1/orbit-gallery/explore", json={"orbit": name})
        body = response.json()
        assert response.status_code == 200 and body["orbit"] == name
        assert len(body["days"]) == len(body["inertial"]) == len(body["rotating"])
    bad = (
        {"orbit": "square"},
        {"orbit": "frozen", "inclination_deg": 20},
        {"orbit": "molniya", "inclination_deg": 200},
    )
    for payload in bad:
        assert client.post("/api/v1/orbit-gallery/explore", json=payload).status_code == 422
