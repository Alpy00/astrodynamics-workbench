"""Earth-Moon transfer design: dynamics helpers, both transfer kinds and the API route.

Reference ranges: a 200 km parking orbit needs a TLI of about 3.1 km/s and a 3-5 day direct
transfer about 0.8-0.9 km/s to stop in a 100 km circular lunar orbit (Bate, Mueller & White,
ch. 7; Apollo flight data). Ballistic lunar transfers leave with C3 near -0.7 to -0.5 km²/s²,
reach about 1.5 million km and save 100-200 m/s of LOI (Parker & Anderson, "Low-Energy Lunar
Trajectory Design", JPL DESCANSO 12, 2014).
"""

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from api.main import app
from astrodynamics import lunar_transfer as lt
from astrodynamics.constants import STANDARD_GRAVITY_KM_S2, SUN_MU_KM3_S2
from astrodynamics.earth_labs import EARTH_MU, MOON_MU, third_body_acceleration
from astrodynamics.exceptions import TransferNotFoundError, ValidationError
from astrodynamics.sun_earth_moon import MOON_RADIUS_KM

DEPARTURE = "2026-12-20T00:00:00Z"


@pytest.fixture(scope="module")
def direct():
    return lt.design_lunar_transfer(lt.TransferDesign(departure_utc=DEPARTURE), "direct")


@pytest.fixture(scope="module")
def low_energy():
    return lt.design_lunar_transfer(lt.TransferDesign(departure_utc=DEPARTURE), "low-energy")


def _perilune(design, result):
    """Integrate the exported TLI state without the solver's machinery; find closest approach."""
    epoch = design.validate()
    ephemeris = lt._Ephemeris(epoch, result["flight_days"] + 2)

    def rhs(t, y):
        bodies = ephemeris.bodies(t)
        return np.concatenate([y[3:], lt.acceleration(y[:3], bodies[:3], bodies[3:])])

    arrival = result["flight_days"] * 86400
    solution = solve_ivp(
        rhs,
        (0, arrival + 6 * 3600),
        result["tli"]["state_icrs_km_km_s"],
        method="RK45",
        rtol=1e-12,
        atol=1e-10,
        dense_output=True,
    )
    times = np.linspace(arrival - 6 * 3600, arrival + 6 * 3600, 43_201)
    moon, _ = ephemeris.moon_state(times)
    distance = np.linalg.norm(solution.sol(times)[:3].T - moon, axis=1)
    closest = int(np.argmin(distance))
    return distance[closest] - MOON_RADIUS_KM, times[closest] - arrival


def test_acceleration_matches_two_body_plus_third_body_terms():
    position = np.array([7000.0, -1200.0, 300.0])
    moon = np.array([-250_000.0, 280_000.0, 20_000.0])
    sun = np.array([1.2e8, -8.0e7, 3.0e7])
    expected = (
        -EARTH_MU * position / np.linalg.norm(position) ** 3
        + third_body_acceleration(position, moon, MOON_MU)
        + third_body_acceleration(position, sun, SUN_MU_KM3_S2)
    )
    assert np.allclose(lt.acceleration(position, moon, sun), expected, rtol=1e-13, atol=0)


def test_orbit_point_is_tangential_with_requested_inclination():
    axes = lt.body_equator_axes(np.array([0.1, -0.2, 0.97]) / np.linalg.norm([0.1, -0.2, 0.97]))
    assert np.allclose(axes @ axes.T, np.eye(3), atol=1e-15)
    state = lt.orbit_point(axes, [0.3, 2.0], [1.1, -2.5], np.radians(28.5), 6578.137, [7.8, 10.9])
    for row, speed in zip(state, [7.8, 10.9], strict=True):
        assert np.linalg.norm(row[:3]) == pytest.approx(6578.137, rel=1e-14)
        assert np.linalg.norm(row[3:]) == pytest.approx(speed, rel=1e-14)
        assert abs(row[:3] @ row[3:]) < 1e-9
        assert lt.inclination_deg(row[:3], row[3:], axes[2]) == pytest.approx(28.5, abs=1e-10)


@pytest.mark.parametrize("velocity", [[-0.4, 1.9, 0.2], [-0.9, 2.6, -0.3]])
def test_periapsis_radius_and_time_match_two_body_integration(velocity):
    position, velocity = np.array([[9000.0, 4000.0, -1500.0]]), np.array([velocity])
    radius, to_periapsis = lt.periapsis(position, velocity, MOON_MU)

    def two_body(_t, y):
        return np.concatenate([y[3:], -MOON_MU * y[:3] / np.linalg.norm(y[:3]) ** 3])

    arc = solve_ivp(
        two_body,
        (0, to_periapsis[0]),
        np.concatenate([position[0], velocity[0]]),
        method="DOP853",
        rtol=1e-12,
        atol=1e-12,
    )
    final = arc.y[:, -1]
    assert np.linalg.norm(final[:3]) == pytest.approx(radius[0], abs=1e-5)
    assert abs(final[:3] @ final[3:]) < 1e-6


def test_direct_c3_estimate_reproduces_half_ellipse_time():
    perigee, apogee = 6578.137, 384_400.0
    a = (perigee + apogee) / 2
    half_period = np.pi * np.sqrt(a**3 / EARTH_MU)
    assert lt.direct_c3_estimate(perigee, apogee, half_period) == pytest.approx(
        -EARTH_MU / a, abs=1e-6
    )
    assert lt.direct_c3_estimate(perigee, apogee, 3 * 86400) > -EARTH_MU / a


def test_ephemeris_spline_matches_astropy_between_samples():
    epoch = lt.TransferDesign(departure_utc=DEPARTURE).validate()
    ephemeris = lt._Ephemeris(epoch, 10)
    seconds = np.array([0.37, 2.81, 7.06]) * 86400
    times = ephemeris.time(seconds)
    earth = lt.barycentric_km("earth", times)
    moon = lt.barycentric_km("moon", times) - earth
    sun = lt.barycentric_km("sun", times) - earth
    bodies = ephemeris.bodies(seconds)
    assert np.max(np.linalg.norm(bodies[:, :3] - moon, axis=1)) < 0.005
    assert np.max(np.linalg.norm(bodies[:, 3:] - sun, axis=1)) < 0.05


def test_survey_steps_agree_with_the_corrected_flight(direct):
    design = lt.TransferDesign(departure_utc=DEPARTURE)
    problem = lt._problem(design, "direct", design.validate())
    state = np.array([direct["tli"]["state_icrs_km_km_s"]])
    found = lt.survey(
        problem.ephemeris,
        state,
        problem.first_s,
        problem.last_s,
        lt.moon_pole(problem.ephemeris.time(problem.flight_s)),
    )[0]
    assert found[0] - MOON_RADIUS_KM == pytest.approx(100, abs=30)
    assert found[1] == pytest.approx(90, abs=0.5)
    assert found[2] / 86400 == pytest.approx(4.5, abs=0.01)


def test_four_body_integration_round_trip():
    design = lt.TransferDesign(departure_utc=DEPARTURE)
    problem = lt._problem(design, "direct", design.validate())
    start = problem.states([0.4, 1.3, 10.92])[0]

    def rhs(t, y):
        bodies = problem.ephemeris.bodies(t)
        return np.concatenate([y[3:], lt.acceleration(y[:3], bodies[:3], bodies[3:])])

    out = solve_ivp(rhs, (0, 4 * 86400), start, method="DOP853", rtol=1e-12, atol=1e-10)
    back = solve_ivp(rhs, (4 * 86400, 0), out.y[:, -1], method="DOP853", rtol=1e-12, atol=1e-10)
    assert np.linalg.norm(back.y[:3, -1] - start[:3]) < 0.01
    assert np.linalg.norm(back.y[3:, -1] - start[3:]) < 1e-5


def test_direct_transfer_meets_targets_and_reference_costs(direct):
    assert direct["kind"] == "direct"
    assert direct["flight_days"] == pytest.approx(4.5, abs=1e-4)
    assert direct["arrival"]["perilune_altitude_km"] == pytest.approx(100, abs=0.05)
    assert direct["arrival"]["inclination_deg"] == pytest.approx(90, abs=0.001)
    assert 3.05 < direct["tli"]["delta_v_km_s"] < 3.2
    assert -2.4 < direct["tli"]["c3_km2_s2"] < -1.8
    assert 0.8 < direct["loi"]["delta_v_km_s"] < 0.9
    assert not direct["arrival"]["captured"]
    assert 340_000 < direct["max_distance_km"] < 420_000
    loi = direct["loi"]["delta_v_km_s"]
    burned = 1000 * (1 - np.exp(-loi / (320 * STANDARD_GRAVITY_KM_S2)))
    assert direct["loi"]["propellant_kg"] == pytest.approx(burned, abs=0.01)
    altitude, late = _perilune(lt.TransferDesign(departure_utc=DEPARTURE), direct)
    assert altitude == pytest.approx(100, abs=0.5)
    assert abs(late) < 60


def test_low_energy_transfer_is_slower_farther_and_cheaper(direct, low_energy):
    assert low_energy["kind"] == "low-energy"
    assert lt.LOW_ENERGY_DAYS[0] <= low_energy["flight_days"] <= lt.LOW_ENERGY_DAYS[1]
    assert low_energy["arrival"]["perilune_altitude_km"] == pytest.approx(100, abs=0.05)
    assert low_energy["arrival"]["inclination_deg"] == pytest.approx(90, abs=0.001)
    assert -0.85 < low_energy["tli"]["c3_km2_s2"] < -0.45
    assert low_energy["max_distance_km"] > 1.0e6
    saving = direct["loi"]["delta_v_km_s"] - low_energy["loi"]["delta_v_km_s"]
    assert 0.1 < saving < 0.25
    # Chaos: the low-energy arrival is far more sensitive to TLI speed.
    assert low_energy["perilune_change_km_per_mm_s"] > 20 * direct["perilune_change_km_per_mm_s"]
    altitude, late = _perilune(lt.TransferDesign(departure_utc=DEPARTURE), low_energy)
    assert altitude == pytest.approx(100, abs=5)
    assert abs(late) < 600


def test_outputs_have_matching_samples(low_energy):
    trajectory = low_energy["trajectory"]
    count = len(trajectory["days"])
    assert count == lt.TRAJECTORY_SAMPLES
    for key in ("inertial_km", "rotating_km", "moon_inertial_km", "moon_rotating_km"):
        assert np.shape(trajectory[key]) == (count, 3)
    assert trajectory["days"][-1] == pytest.approx(low_energy["flight_days"], abs=1e-3)
    inertial, rotating = np.array(trajectory["inertial_km"]), np.array(trajectory["rotating_km"])
    assert np.allclose(np.linalg.norm(inertial, axis=1), np.linalg.norm(rotating, axis=1), atol=1)
    view = low_energy["arrival_view"]
    assert np.linalg.norm(view["approach_km"][-1]) == pytest.approx(1837.4, abs=0.1)
    assert np.shape(view["orbit_km"]) == (lt.RING_SAMPLES, 2)


@pytest.mark.parametrize(
    "change",
    [
        {"parking_altitude_km": 100},
        {"parking_inclination_deg": 0},
        {"lunar_inclination_deg": 5},
        {"direct_days": 9},
        {"isp_s": float("nan")},
        {"departure_utc": "2026-12-20T00:00:00"},
        {"departure_utc": "2150-01-01T00:00:00Z"},
    ],
)
def test_invalid_designs(change):
    with pytest.raises(ValidationError):
        lt.design_lunar_transfer(lt.TransferDesign(**{"departure_utc": DEPARTURE, **change}))


def test_unknown_kind_and_unreachable_plane():
    design = lt.TransferDesign(departure_utc="2027-05-02T10:00:00Z", parking_inclination_deg=5)
    with pytest.raises(ValidationError):
        lt.design_lunar_transfer(design, "hohmann")
    # The Moon is about 25 degrees from Earth's equator on arrival: out of a 5 degree plane.
    with pytest.raises(TransferNotFoundError):
        lt.design_lunar_transfer(design, "direct")


def test_route():
    client = TestClient(app)
    response = client.post(
        "/api/v1/lunar-transfer/design", json={"departure_utc": DEPARTURE, "kind": "direct"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["kind"] == "direct"
    assert body["arrival"]["perilune_altitude_km"] == pytest.approx(100, abs=0.05)
    assert body["frame"].startswith("Earth-centred")
    bad = client.post(
        "/api/v1/lunar-transfer/design", json={"departure_utc": DEPARTURE, "kind": "fast"}
    )
    assert bad.status_code == 422
    unknown = client.post(
        "/api/v1/lunar-transfer/design", json={"departure_utc": DEPARTURE, "extra": 1}
    )
    assert unknown.status_code == 422


def test_departure_scan_skips_failed_dates(monkeypatch):
    from astrodynamics import lunar_transfer
    from astrodynamics.exceptions import TransferNotFoundError

    def fake(design, kind):
        day = int(design.departure_utc[8:10])
        if day == 9:
            raise TransferNotFoundError("no transfer")
        return {
            "arrival_utc": design.departure_utc,
            "flight_days": 4.5,
            "tli": {"delta_v_km_s": 3.13 - day * 1e-3, "c3_km2_s2": -2.0},
            "loi": {"delta_v_km_s": 0.82, "propellant_kg": 230.0},
            "trajectory": {"moon_inertial_km": [[384_400.0, 0.0, 0.0]]},
        }

    monkeypatch.setattr(lunar_transfer, "_cached", fake)
    design = lunar_transfer.TransferDesign("2027-03-08T00:00:00Z")
    result = lunar_transfer.scan_direct_departures(design, span_days=3, step_days=1)
    assert [row["solved"] for row in result["dates"]] == [True, False, True, True]
    assert result["dates"][1]["reason"] == "no transfer"
    assert result["best_index"] == 3
    with pytest.raises(ValidationError):
        lunar_transfer.scan_direct_departures(design, span_days=60, step_days=1)


def test_departure_scan_route():
    response = TestClient(app).post(
        "/api/v1/lunar-transfer/scan",
        json={"departure_utc": "2027-03-08T06:00:00Z", "span_days": 1, "step_days": 1},
    )
    assert response.status_code == 200
    rows = response.json()["dates"]
    assert len(rows) == 2 and all(row["solved"] for row in rows)
    assert 3.0 < rows[0]["tli_delta_v_km_s"] < 3.3
