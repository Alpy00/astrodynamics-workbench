"""Independent numerical checks of the Mars 2033 multi-body comparison."""

from datetime import date

import numpy as np
import pytest
from astropy.time import Time, TimeDelta
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from api.main import app
from astrodynamics import cruise
from astrodynamics.constants import DAY_S, SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.propagation import propagate_two_body

START = date(2033, 5, 6)
END = date(2034, 2, 1)


def test_direct_and_indirect_acceleration():
    r = np.array([2.0, 0, 0])
    sources = np.array([[5, 0, 0], [2, 3, 0]])
    actual = cruise._gravity(r, sources, np.array([20, 9]))
    expected = [-SUN_MU_KM3_S2 / 4 + 20 * (1 / 9 - 1 / 25) - 18 / 13**1.5, 1 - 27 / 13**1.5, 0]
    np.testing.assert_allclose(actual, expected, atol=1e-5, rtol=0)


def test_heliocentric_solar_limit_and_energy():
    r = np.array([1.5e8, 0, 0])
    v = np.array([0, np.sqrt(SUN_MU_KM3_S2 / r[0]), 0])
    bodies = np.empty((0, 3))

    def dynamics(_, state):
        return np.r_[state[3:], cruise._gravity(state[:3], bodies, np.empty(0))]

    period = 2 * np.pi * r[0] / v[1]
    solution = solve_ivp(
        dynamics, (0, period), np.r_[r, v], method="DOP853", rtol=1e-12, atol=1e-11
    )
    assert solution.success
    np.testing.assert_allclose(solution.y[:3, -1], r, atol=0.005, rtol=0)
    energy = np.sum(solution.y[3:] ** 2, axis=0) / 2 - SUN_MU_KM3_S2 / np.linalg.norm(
        solution.y[:3], axis=0
    )
    assert np.ptp(energy) / abs(energy[0]) < 1e-10


def test_mars2033_against_finer_ephemeris_and_rk45():
    data = cruise.compare_cruise(START, 271)
    assert data.without_earth_gap_km == pytest.approx(57072.16, abs=2)
    assert data.epochs_utc[0] == "2033-05-11T00:00:00Z"
    assert data.epochs_utc[-1] == "2034-01-27T00:00:00Z"
    assert data.uncorrected.position_gap_km[0] == data.uncorrected.velocity_gap_km_s[0] == 0
    assert data.uncorrected.position_gap_km[-1] == pytest.approx(8178205, abs=20)
    assert data.uncorrected.velocity_gap_km_s[-1] == pytest.approx(0.941689, abs=1e-5)
    assert data.corrected.position_gap_km[-1] < 0.1
    assert data.entry_delta_v_km_s == pytest.approx(0.09982925, abs=1e-6)
    assert data.exit_delta_v_km_s == pytest.approx(0.0052771, abs=1e-6)
    total = tdb_elapsed_seconds(START, END)
    r0 = get_heliocentric_state("earth", date_to_utc_iso(START)).position_km
    r1 = get_heliocentric_state("mars", date_to_utc_iso(END)).position_km
    lambert = solve_zero_revolution_lambert(SUN_MU_KM3_S2, r0, r1, total)
    pad = 5 * DAY_S
    times = np.linspace(0, total - 2 * pad, 121)
    coast = propagate_two_body(
        r0, lambert.departure_velocity_km_s, np.r_[0, times + pad], SUN_MU_KM3_S2
    )
    np.testing.assert_allclose(
        data.baseline.positions_km, coast.positions_km[1:], atol=0.15, rtol=0
    )
    start = Time(START.isoformat(), scale="utc").tdb + TimeDelta(pad, format="sec")
    ephem = cruise._ephemeris(start, times[-1], DAY_S / 8)
    epoch = (start + TimeDelta(123456, format="sec")).utc
    epoch.precision = 9
    for pos, (name, _) in zip(ephem(123456), cruise._PERTURBERS, strict=True):
        reference = get_heliocentric_state(name, epoch.isot + "Z").position_km
        np.testing.assert_allclose(pos, reference, atol=0.01, rtol=0)

    def derivative(t, state):
        r = state[:3]
        acc = -SUN_MU_KM3_S2 * r / np.linalg.norm(r) ** 3
        for body, (_, mu) in zip(ephem(t), cruise._PERTURBERS, strict=True):
            acc -= mu * (
                (r - body) / np.linalg.norm(r - body) ** 3 + body / np.linalg.norm(body) ** 3
            )
        return np.r_[state[3:], acc]

    initial = np.r_[coast.positions_km[1], coast.velocities_km_s[1]]
    check = solve_ivp(
        derivative, (0, times[-1]), initial, t_eval=times, rtol=5e-12, atol=1e-12, method="RK45"
    )
    assert check.success
    deviation = np.linalg.norm(check.y[:3].T - data.uncorrected.positions_km, axis=1)
    print("RK45 max separation (km)", deviation.max())
    assert deviation.max() < 0.5
    back = solve_ivp(
        derivative, (times[-1], 0), check.y[:, -1], rtol=5e-12, atol=1e-12, method="RK45"
    )
    assert back.success
    np.testing.assert_allclose(back.y[:3, -1], initial[:3], atol=0.02, rtol=0)


def test_cruise_api_and_buffer():
    client = TestClient(app)
    payload = {"departure_date": START.isoformat(), "tof_days": 271, "buffer_days": 10}
    url = "/api/v1/missions/earth-mars/cruise"
    response = client.post(url, json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["bodies"] == ["sun", "earth", "moon", "mars", "venus", "jupiter", "saturn"]
    assert data["elapsed_days"][0] == 10
    assert data["elapsed_days"][-1] == pytest.approx(261)
    assert data["uncorrected"]["position_gap_km"][-1] == pytest.approx(3331052, abs=20)
    for arc in ("baseline", "uncorrected", "corrected"):
        assert all(len(samples) == 121 for samples in data[arc].values())
    assert client.post(url, json={**payload, "buffer_days": 0}).status_code == 422
    assert client.post(url, json={**payload, "departure_date": "2099-12-01"}).status_code == 422
    with pytest.raises(ValidationError):
        cruise.compare_cruise(START, 19, 10)


def test_failed_correction_preserves_raw_coast(monkeypatch):
    def failure(*args, **kwargs):
        raise PropagationError("No solution")

    monkeypatch.setattr(cruise, "root", failure)
    data = cruise.compare_cruise(START, 271)
    assert data.corrected is data.entry_delta_v_km_s is data.exit_delta_v_km_s is None
    assert data.uncorrected.position_gap_km[-1] > 0
