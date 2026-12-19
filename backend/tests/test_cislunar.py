"""Earth-Moon CR3BP dynamics, periodic-orbit families and the cislunar laboratory."""

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import cr3bp
from astrodynamics.cislunar import CislunarDesign, analyze_cislunar_orbit
from astrodynamics.exceptions import ValidationError

client = TestClient(app)


def test_mass_ratio_and_units():
    # Published Earth-Moon value from DE-series GM ratios: μ ≈ 0.0121506.
    assert pytest.approx(0.0121506, abs=2e-7) == cr3bp.MU
    # One time unit is close to 4.34 days, so one Moon revolution is 2π units ≈ 27.3 days.
    assert cr3bp.to_days(2 * np.pi) == pytest.approx(27.3, abs=0.1)
    assert cr3bp.from_days(cr3bp.to_days(1.7)) == pytest.approx(1.7)


def test_libration_points_match_published_positions():
    points = cr3bp.libration_points()
    # Collinear points for μ = 0.01215 (Szebehely; Koon, Lo, Marsden & Ross).
    assert points[0][0] == pytest.approx(0.836915, abs=2e-6)
    assert points[1][0] == pytest.approx(1.155682, abs=2e-6)
    assert points[2][0] == pytest.approx(-1.005063, abs=2e-6)
    for point in points:
        # A particle placed at rest stays there.
        assert np.abs(cr3bp.acceleration(np.r_[point, 0, 0, 0])).max() < 1e-12
    # L4 and L5 form equilateral triangles with Earth and Moon.
    for point in points[3:]:
        assert cr3bp._distances(point) == pytest.approx((1.0, 1.0))


def test_jacobi_constant_is_conserved():
    state = np.array([0.9, 0.05, 0.02, 0.1, 0.25, 0.03])
    path = cr3bp.propagate(state, cr3bp.from_days(30), samples=200, stop_at_impact=True).y
    jacobi = cr3bp.jacobi_constant(path)
    assert np.ptp(jacobi) < 1e-10


def test_state_transition_matrix_matches_finite_differences():
    # Between Earth and L1, away from the Moon, so central differences converge as h².
    state = np.array([0.85, 0.03, 0.04, 0.01, 0.1, 0.01])
    duration = 1.3
    stm = cr3bp.propagate(state, duration, stm=True).y[6:, -1].reshape(6, 6)
    numeric = np.empty((6, 6))
    step = 1e-6
    for column in range(6):
        shift = np.zeros(6)
        shift[column] = step
        plus = cr3bp.propagate(state + shift, duration).y[:, -1]
        minus = cr3bp.propagate(state - shift, duration).y[:, -1]
        numeric[:, column] = (plus - minus) / (2 * step)
    assert np.abs(numeric - stm).max() < 1e-7 * np.abs(stm).max()


@pytest.mark.parametrize("point", [1, 2])
def test_small_lyapunov_orbit_matches_linear_period(point):
    smallest = cr3bp.lyapunov_family(point)[0]
    in_plane, _, _ = cr3bp.linear_frequencies(point)
    assert smallest.period == pytest.approx(2 * np.pi / in_plane, rel=2e-4)
    assert smallest.state[2] == 0 and smallest.state[5] == 0


@pytest.mark.parametrize(
    ("point", "jacobi", "period"),
    # Halo bifurcations of the Earth-Moon Lyapunov families (Doedel et al. 2007; Grebow 2006).
    [(1, 3.1743, 2.7430), (2, 3.1521, 3.4155)],
)
def test_halo_bifurcation_matches_literature(point, jacobi, period):
    branch = cr3bp.periodic_orbit(cr3bp.halo_bifurcation(point))
    assert branch.jacobi == pytest.approx(jacobi, abs=2e-4)
    assert branch.period == pytest.approx(period, abs=2e-3)
    # At the branch point the vertical multiplier pair equals +1.
    assert branch.vertical_trace == pytest.approx(2, abs=1e-4)


def test_gateway_like_nrho_matches_published_cr3bp_orbit():
    orbit = cr3bp.orbit_with_period(2, "southern-halo", cr3bp.NRHO_9_2_PERIOD_DAYS)
    assert orbit.period_days == pytest.approx(cr3bp.NRHO_9_2_PERIOD_DAYS, abs=1e-8)
    # Published CR3BP 9:2 synodic-resonant L2 southern NRHO initial state (apolune crossing).
    assert orbit.state[0] == pytest.approx(1.0221, abs=3e-4)
    assert orbit.state[2] == pytest.approx(-0.1821, abs=3e-4)
    assert orbit.state[4] == pytest.approx(-0.1033, abs=3e-4)
    # Perilune radius near 3,250 km and nearly stable motion.
    assert 3150 < orbit.perilune_km < 3350
    assert orbit.stability < 2


def test_periodic_orbit_closes_and_obeys_symplectic_structure():
    orbit = cr3bp.orbit_with_period(1, "northern-halo", 11.0)
    state = np.array(orbit.state)
    final = cr3bp.propagate(state, orbit.period, stm=True).y[:, -1]
    assert np.abs(final[:6] - state).max() < 1e-9
    full = final[6:].reshape(6, 6)
    monodromy = np.array(orbit.monodromy)
    # The half-period symmetry shortcut equals the full integration.
    assert monodromy == pytest.approx(full, rel=1e-6, abs=1e-6)
    assert np.linalg.det(monodromy) == pytest.approx(1, abs=1e-6)
    magnitudes = np.sort(np.abs(np.linalg.eigvals(monodromy)))
    # Multipliers come in reciprocal pairs and one pair is exactly 1 (periodicity, energy).
    assert magnitudes[0] * magnitudes[-1] == pytest.approx(1, rel=1e-6)
    assert np.sum(np.isclose(magnitudes, 1, atol=1e-5)) >= 2


def test_northern_and_southern_halos_are_mirror_images():
    north = cr3bp.halo_family(2, True)
    south = cr3bp.halo_family(2, False)
    assert len(north) == len(south)
    for a, b in zip(north, south, strict=True):
        assert a.state[2] == pytest.approx(-b.state[2], abs=1e-9)
        assert a.period == pytest.approx(b.period, rel=1e-9)
    # Northern means the largest excursion is above the Moon's orbital plane.
    assert north[len(north) // 2].state[2] > 0


def test_halo_families_end_near_the_moon():
    for point in (1, 2):
        members = cr3bp.halo_family(point, True)
        perilunes = [member.perilune_km for member in members]
        assert perilunes[-1] < 3000 < perilunes[0]
        assert perilunes[-1] > cr3bp.MOON_RADIUS_KM + cr3bp.MOON_CLEARANCE_KM


def test_period_outside_family_is_rejected():
    with pytest.raises(ValidationError, match="spans periods"):
        cr3bp.orbit_with_period(2, "southern-halo", 30.0)
    with pytest.raises(ValidationError, match="L1 or L2"):
        cr3bp.lyapunov_family(3)


def test_symmetric_monodromy_formula_on_a_planar_orbit():
    orbit = cr3bp.lyapunov_family(1)[5]
    full = cr3bp.propagate(np.array(orbit.state), orbit.period, stm=True).y[6:, -1].reshape(6, 6)
    assert np.array(orbit.monodromy) == pytest.approx(full, rel=1e-6, abs=1e-5)


# Laboratory


def test_lab_results_are_consistent():
    result = analyze_cislunar_orbit(CislunarDesign())
    orbit = result["orbit"]
    path = np.array(orbit["path_km"])
    # The path closes and its first point is the reported initial state.
    assert np.linalg.norm(path[0] - path[-1]) < 0.5
    assert path[0] == pytest.approx(orbit["initial_state"]["position_km"], abs=0.1)
    assert orbit["perilune_altitude_km"] == pytest.approx(
        np.linalg.norm(path, axis=1).min() - cr3bp.MOON_RADIUS_KM, abs=30
    )
    assert orbit["revolutions_per_synodic_month"] == pytest.approx(4.5, abs=1e-6)
    # Earth sits one Earth-Moon distance behind the Moon.
    assert result["earth_km"] == pytest.approx([-cr3bp.EARTH_MOON_DISTANCE_KM, 0, 0], abs=0.1)
    # L1 and L2 are open at this energy; L3 is still closed.
    assert [gate["open"] for gate in result["gates"]] == [True, True, False]
    assert result["notices"]


def test_drift_grows_from_the_velocity_error():
    design = CislunarDesign(point=1, family="northern-halo", period_days=None, position_percent=20)
    drift = analyze_cislunar_orbit(design)["drift"]
    days = np.array(drift["elapsed_days"])
    deviation = np.array(drift["deviation_km"])
    assert deviation[0] == pytest.approx(0, abs=1e-6)
    # After a short time the offset is the velocity error times the elapsed time.
    early = np.searchsorted(days, 0.1)
    expected = design.velocity_error_cm_s * 1e-5 * days[early] * 86400
    assert deviation[early] == pytest.approx(expected, rel=0.3)
    assert drift["days_to_100_km"] < drift["days_to_1000_km"]
    assert deviation.max() > 1000


def test_manifolds_leave_an_unstable_orbit():
    design = CislunarDesign(
        point=2, family="lyapunov", period_days=None, position_percent=30, manifold_count=6
    )
    result = analyze_cislunar_orbit(design)
    manifolds = result["manifolds"]
    assert manifolds["available"]
    assert len(manifolds["unstable"]) == len(manifolds["stable"]) == 12
    orbit = np.array(result["orbit"]["path_km"])
    for path in manifolds["unstable"]:
        start, end = np.array(path[0]), np.array(path[-1])
        assert np.linalg.norm(orbit - start, axis=1).min() < 60
        assert np.linalg.norm(orbit - end, axis=1).min() > 1000


def test_planar_orbit_stays_in_allowed_region():
    result = analyze_cislunar_orbit(
        CislunarDesign(point=1, family="lyapunov", period_days=None, position_percent=10)
    )
    grid = result["zero_velocity"]["near"]
    rows = grid["rows"]
    (x0, x1), (y0, y1) = grid["x_km"], grid["y_km"]
    forbidden = sum(row.count("1") for row in rows)
    assert forbidden > 0
    for x, y, _ in result["orbit"]["path_km"]:
        column = round((x - x0) / (x1 - x0) * (len(rows[0]) - 1))
        row = round((y1 - y) / (y1 - y0) * (len(rows) - 1))
        if 0 <= row < len(rows) and 0 <= column < len(rows[0]):
            assert rows[row][column] == "0"


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"point": 3}, "L1 or L2"),
        ({"family": "vertical"}, "Family"),
        ({"position_percent": 120}, "between 0 and 100"),
        ({"velocity_error_cm_s": 0}, "Velocity error"),
        ({"manifold_count": 2}, "manifold paths"),
        ({"period_days": 0.5}, "Period"),
    ],
)
def test_lab_rejects_invalid_inputs(changes, message):
    with pytest.raises(ValidationError, match=message):
        analyze_cislunar_orbit(CislunarDesign(**changes))


def test_cislunar_route():
    response = client.post("/api/v1/cislunar/analyze", json={"manifold_count": 4})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["orbit"]["period_days"] == pytest.approx(cr3bp.NRHO_9_2_PERIOD_DAYS)
    assert body["frame"].startswith("Moon-centred")
    assert client.post("/api/v1/cislunar/analyze", json={"unknown": 1}).status_code == 422
    error = client.post("/api/v1/cislunar/analyze", json={"period_days": 30})
    assert error.status_code == 422
    assert "spans periods" in error.json()["detail"]
