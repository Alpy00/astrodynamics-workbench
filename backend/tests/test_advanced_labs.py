"""Independent checks for the gravity-assist, low-thrust, arrival and Earth-operations labs."""

from datetime import date, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.integrate import solve_ivp

from api.main import app
from astrodynamics.bodies import MARS, VENUS
from astrodynamics.constants import (
    AU_KM,
    DAY_S,
    MARS_MU_KM3_S2,
    STANDARD_GRAVITY_KM_S2,
    SUN_MU_KM3_S2,
    VENUS_MU_KM3_S2,
)
from astrodynamics.dispersion import DispersionStudy, simulate_dispersion
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, EarthOrbit
from astrodynamics.eclipse_power import PowerSystem, analyze_eclipse_power, illumination
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.gravity_assist import search_gravity_assist, solve_powered_flyby
from astrodynamics.kepler import propagate_universal, transition_matrices
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.low_thrust import LowThrustDesign, _Transcription, design_low_thrust
from astrodynamics.mars_arrival import (
    MARS_POLE,
    MarsArrivalDesign,
    aim_point,
    drag_energy_loss,
    impact_parameter,
    periapsis_from_b,
    plan_mars_arrival,
)
from astrodynamics.propagation import propagate_two_body
from astrodynamics.rendezvous import (
    RendezvousDesign,
    cw_matrix,
    nonlinear_relative,
    plan_rendezvous,
    relative_to_inertial,
)

client = TestClient(app)


# Universal-variable propagation


@pytest.mark.parametrize("speed", [6.5, 7.6, 10.6, 13.0])
def test_universal_kepler_matches_dop853_for_closed_and_open_conics(speed):
    state = np.array([7000.0, 100.0, -50.0, 0.3, speed * 0.9, speed * 0.4])
    times = np.array([0.0, 900.0, 5000.0])
    reference = propagate_two_body(state[:3], state[3:], times, EARTH_MU)
    moved = propagate_universal(np.tile(state, (3, 1)), times, EARTH_MU)
    np.testing.assert_allclose(moved[:, :3], reference.positions_km, atol=2e-4)
    np.testing.assert_allclose(moved[:, 3:], reference.velocities_km_s, atol=2e-7)
    back = propagate_universal(moved, -times, EARTH_MU)
    np.testing.assert_allclose(back, np.tile(state, (3, 1)), rtol=1e-8, atol=1e-6)


def test_transition_matrix_is_symplectic():
    state = np.array([[1.0, 0.1, 0.02, -0.05, 1.02, 0.03]])
    phi = transition_matrices(state, 0.8, 1.0)[0]
    j = np.block([[np.zeros((3, 3)), np.eye(3)], [-np.eye(3), np.zeros((3, 3))]])
    np.testing.assert_allclose(phi.T @ j @ phi, j, atol=1e-8)


# Gravity assist


def test_unpowered_flyby_matches_single_hyperbola():
    speed, radius = 5.0, 7000.0
    turn = 2 * np.arcsin(1 / (1 + radius * speed**2 / VENUS_MU_KM3_S2))
    before = np.array([speed, 0, 0])
    after = speed * np.array([np.cos(turn), np.sin(turn), 0])
    flyby = solve_powered_flyby(before, after, VENUS_MU_KM3_S2, 6100)
    assert flyby.periapsis_radius_km == pytest.approx(radius, rel=1e-9)
    assert flyby.delta_v_km_s == pytest.approx(0, abs=1e-10)
    assert solve_powered_flyby(before, after, VENUS_MU_KM3_S2, 7100) is None
    assert solve_powered_flyby(before, -before, VENUS_MU_KM3_S2, 6100) is None


def test_gravity_assist_legs_close_and_beat_direct_at_the_same_departure():
    result = search_gravity_assist(date(2030, 1, 10), date(2030, 2, 9), (140, 180), (180, 230), 10)
    best = result["best"]
    assert best["total_delta_v_km_s"] == pytest.approx(7.72, abs=0.1)
    assert best["flyby_altitude_km"] >= 300
    assert best["total_delta_v_km_s"] <= min(
        option["total_delta_v_km_s"] for option in result["by_departure"]
    )
    # The planets are poorly placed for a direct departure in this window, even when the direct
    # flight may take the long way round. Its cost must not be exaggerated by a short time limit.
    same_day = result["direct_same_day"]
    assert same_day["departure_date"] == best["departure_date"]
    assert same_day["tof_days"] > 420
    assert 1.5 * best["total_delta_v_km_s"] < same_day["total_delta_v_km_s"] < 16

    # Venus turns the path. Relative to Venus the speed stays, around the Sun it grows.
    assert best["flyby_v_inf_out_km_s"] == pytest.approx(best["flyby_v_inf_in_km_s"], abs=0.1)
    gain = result["heliocentric_speed_gain_km_s"]
    turn = 2 * best["flyby_v_inf_in_km_s"] * np.sin(np.radians(best["flyby_turn_deg"] / 2))
    assert 4.5 < gain <= turn + 0.1

    # Independent numerical propagation must bring both legs to the planet centres.
    start, middle = (date.fromisoformat(best[k]) for k in ("departure_date", "flyby_date"))
    for origin, target, begin, days in (
        ("earth", "venus", start, best["leg_1_days"]),
        ("venus", "mars", middle, best["leg_2_days"]),
    ):
        end = begin + timedelta(days=days)
        a = get_heliocentric_state(origin, date_to_utc_iso(begin))
        b = get_heliocentric_state(target, date_to_utc_iso(end))
        duration = tdb_elapsed_seconds(begin, end)
        leg = solve_zero_revolution_lambert(SUN_MU_KM3_S2, a.position_km, b.position_km, duration)
        path = propagate_two_body(
            a.position_km, leg.departure_velocity_km_s, np.array([0, duration]), SUN_MU_KM3_S2
        )
        assert np.linalg.norm(path.positions_km[-1] - b.position_km) < 20
    index = result["flyby_index"]
    np.testing.assert_allclose(
        result["spacecraft_km"][index], result["planets_km"]["venus"][index], atol=50
    )
    closest = min(np.hypot(x, y) for x, y in result["flyby_path_km"])
    assert closest == pytest.approx(best["flyby_altitude_km"] + VENUS.mean_radius_km, rel=1e-9)


def test_gravity_assist_rejects_oversized_search():
    with pytest.raises(ValidationError, match="too large"):
        search_gravity_assist(date(2029, 1, 1), date(2031, 1, 1), (40, 700), (40, 700), 2)


# Low thrust


@pytest.fixture(scope="module")
def low_thrust():
    design = LowThrustDesign(date(2033, 4, 1), 400, segments=20)
    return design, design_low_thrust(design)


def test_low_thrust_replay_reaches_mars_with_an_independent_integrator(low_thrust):
    design, result = low_thrust
    earth = get_heliocentric_state("earth", date_to_utc_iso(design.departure_date))
    arrival = date.fromisoformat(result["arrival_date"])
    mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))
    duration = tdb_elapsed_seconds(design.departure_date, arrival)
    h = duration / design.segments
    position = earth.position_km
    velocity = earth.velocity_km_s + np.array(result["departure_v_inf_vector_km_s"])
    for segment, direction in zip(result["segments"], result["thrust_direction"], strict=True):
        for kick in (True, False):
            step = propagate_two_body(position, velocity, np.array([0, h / 2]), SUN_MU_KM3_S2)
            position, velocity = step.positions_km[-1], step.velocities_km_s[-1]
            if kick and direction:
                velocity = velocity + segment["delta_v_km_s"] * np.array(direction)
    assert np.linalg.norm(position - mars.position_km) < 500
    assert np.linalg.norm(velocity - mars.velocity_km_s) < 1e-4


def test_low_thrust_obeys_thrust_mass_and_launch_limits(low_thrust):
    design, result = low_thrust
    exhaust = STANDARD_GRAVITY_KM_S2 * design.specific_impulse_s
    ratio = result["final_mass_kg"] / design.initial_mass_kg
    assert result["thrust_delta_v_km_s"] == pytest.approx(-exhaust * np.log(ratio), rel=1e-9)
    assert result["departure_v_inf_km_s"] <= design.departure_v_inf_limit_km_s + 1e-4
    h = 400 * DAY_S / design.segments
    for segment in result["segments"]:
        assert segment["delta_v_km_s"] <= (
            design.maximum_thrust_n / result["final_mass_kg"] / 1000 * h * 1.0001
        )
    assert 100 < result["propellant_kg"] < 200
    assert result["position_defect_km"] < 150
    assert np.all(np.diff(result["elapsed_days"]) > 0)
    assert len(result["elapsed_days"]) == len(result["spacecraft_km"]) == len(result["mass_kg"])


def test_low_thrust_jacobian_matches_finite_differences():
    design = LowThrustDesign(date(2033, 4, 1), 400, segments=10)
    earth = get_heliocentric_state("earth", "2033-04-01T00:00:00+00:00")
    mars = get_heliocentric_state("mars", "2034-05-06T00:00:00+00:00")
    problem = _Transcription(design, earth, mars, 400 * DAY_S)
    x = np.random.default_rng(1).normal(0, 0.01, 33)
    _, jacobian = problem.defects(x, derivative=True)
    limits = problem.limits_jacobian(x)
    for k in range(33):
        step = np.zeros(33)
        step[k] = 1e-6
        numeric = (problem.defects(x + step) - problem.defects(x - step)) / 2e-6
        np.testing.assert_allclose(jacobian[:, k], numeric, atol=1e-6)
        numeric = (problem.limits(x + step) - problem.limits(x - step)) / 2e-6
        np.testing.assert_allclose(limits[:, k], numeric, atol=1e-4)


def test_low_thrust_reports_an_impossible_mission():
    with pytest.raises(PropagationError, match="No thrust-limited"):
        design_low_thrust(
            LowThrustDesign(date(2033, 4, 1), 200, maximum_thrust_n=0.02, segments=10)
        )


# Mars arrival


@pytest.mark.parametrize(("inclination", "southern"), [(93, False), (93, True), (60, True)])
def test_b_plane_aim_produces_requested_periapsis_and_inclination(inclination, southern):
    v_inf = np.array([2.1, -3.0, 1.1])
    speed, rp = np.linalg.norm(v_inf), 3800.0
    b_vector, bt, br, _ = aim_point(v_inf, rp, inclination, southern)
    assert b_vector @ v_inf == pytest.approx(0, abs=1e-8)
    assert np.hypot(bt, br) == pytest.approx(impact_parameter(rp, speed))
    # Start far out on the asymptote, where the straight-line offset is nearly exact.
    start = b_vector - v_inf / speed * 4e8
    momentum = np.cross(start, v_inf)
    e_vector = np.cross(v_inf, momentum) / MARS_MU_KM3_S2 - start / np.linalg.norm(start)
    reached = (momentum @ momentum) / MARS_MU_KM3_S2 / (1 + np.linalg.norm(e_vector))
    assert reached == pytest.approx(rp, rel=1e-4)
    tilt = np.degrees(np.arccos(momentum @ MARS_POLE / np.linalg.norm(momentum)))
    assert tilt == pytest.approx(inclination, abs=1e-8)
    assert (b_vector @ MARS_POLE < 0) == southern


def test_periapsis_and_b_are_inverse():
    radii = np.array([10.0, 3500.0, 90000.0])
    np.testing.assert_allclose(periapsis_from_b(impact_parameter(radii, 3.1), 3.1), radii)


def test_unreachable_inclination_names_the_allowed_range():
    with pytest.raises(ValidationError, match="inclinations from"):
        aim_point(MARS_POLE * 2 + np.array([0.5, 0, 0]), 3800, 5)


@pytest.mark.parametrize("apoapsis_altitude", [600, 45000])
def test_drag_quadrature_matches_numerical_pass(apoapsis_altitude):
    rp, ra = MARS.mean_radius_km + 110, MARS.mean_radius_km + apoapsis_altitude
    a = (rp + ra) / 2
    speed = np.sqrt(MARS_MU_KM3_S2 * (2 / ra - 1 / a))
    area, density, scale = 0.05, 2e-9, 8.0

    def derivative(_t, y):
        r, v = y[:3], y[3:]
        radius = np.linalg.norm(r)
        rho = density * np.exp(-(radius - MARS.mean_radius_km - 110) / scale)
        return np.r_[v, -MARS_MU_KM3_S2 * r / radius**3 - 500 * rho * area * np.linalg.norm(v) * v]

    period = 2 * np.pi * np.sqrt(a**3 / MARS_MU_KM3_S2)
    y0 = np.array([-ra, 0, 0, 0, -speed, 0])
    end = solve_ivp(
        derivative, (0, period), y0, method="DOP853", rtol=1e-12, atol=1e-10, max_step=period / 400
    ).y[:, -1]
    energy = end[3:] @ end[3:] / 2 - MARS_MU_KM3_S2 / np.linalg.norm(end[:3])
    loss, _, _ = drag_energy_loss(rp, ra, area, density, scale)
    assert loss == pytest.approx(-MARS_MU_KM3_S2 / (2 * a) - energy, rel=0.01)


def test_arrival_budget_and_aerobraking_history():
    result = plan_mars_arrival(MarsArrivalDesign(date(2033, 5, 6), 271))
    # The direct burn repeats Mission Builder's ideal 400 km circular capture.
    plan = client.post(
        "/api/v1/missions/earth-mars/plan",
        json={
            "departure_date": "2033-05-06",
            "arrival_start_date": "2034-02-01",
            "arrival_end_date": "2034-02-01",
            "c3_limit_km2_s2": 20,
            "parking_altitude_km": 300,
            "dry_mass_kg": 1000,
            "propellant_kg": 2000,
            "specific_impulse_s": 320,
            "capture_altitude_km": 400,
        },
    ).json()
    assert result["propulsive_delta_v_km_s"] == pytest.approx(
        plan["selected"]["capture_delta_v_km_s"], rel=1e-9
    )
    assert result["aerobraking_delta_v_km_s"] == pytest.approx(sum(result["budget_km_s"].values()))
    assert result["aerobraking_delta_v_km_s"] < result["propulsive_delta_v_km_s"]
    altitudes = result["aerobraking"]["apoapsis_altitude_km"]
    assert np.all(np.diff(altitudes) < 0)
    assert altitudes[-1] <= 400 < altitudes[-2]
    assert min(result["approach_altitude_km"]) == pytest.approx(400, abs=1e-6)
    with pytest.raises(PropagationError, match="more than"):
        plan_mars_arrival(MarsArrivalDesign(date(2033, 5, 6), 271, density_at_110_kg_m3=1e-10))


# Dispersion


def test_zero_errors_hit_the_aim_point():
    result = simulate_dispersion(
        DispersionStudy(date(2033, 5, 6), 271, 0, 15, 20, 0, 0, 0, 0, samples=100)
    )
    for stage in result["stages"].values():
        np.testing.assert_allclose(stage["points_km"], [result["aim_km"]] * 100, atol=0.1)
        assert stage["median_altitude_km"] == pytest.approx(400, abs=0.1)
        assert stage["corridor_fraction"] == 1


def test_corrections_shrink_delivery_and_seed_reproduces():
    study = DispersionStudy(date(2033, 5, 6), 271, samples=400)
    result = simulate_dispersion(study)
    assert result == simulate_dispersion(study)
    sizes = [stage["semi_axes_95_km"][0] for stage in result["stages"].values()]
    assert sizes[0] > 20 * sizes[1] > 400 * sizes[2]
    assert result["corrections_m_s"][0]["median"] > result["corrections_m_s"][1]["median"]
    doubled = simulate_dispersion(
        DispersionStudy(date(2033, 5, 6), 271, injection_sigma_m_s=10, samples=400)
    )
    ratio = doubled["corrections_m_s"][0]["median"] / result["corrections_m_s"][0]["median"]
    assert ratio == pytest.approx(2, rel=0.02)
    inside = np.array(result["stages"]["two_corrections"]["points_km"])
    centred = inside - inside.mean(axis=0)
    distance = np.einsum("ni,ij,nj->n", centred, np.linalg.inv(np.cov(inside.T)), centred)
    assert np.mean(distance < -2 * np.log(0.05)) == pytest.approx(0.95, abs=0.04)


def test_corrections_must_be_ordered():
    with pytest.raises(ValidationError, match="correction"):
        simulate_dispersion(DispersionStudy(date(2033, 5, 6), 271, 5, 260, 20))


# Rendezvous


def test_cw_matrix_satisfies_its_differential_equation():
    n, t = 0.0011, 2300.0
    a = np.zeros((6, 6))
    a[:3, 3:] = np.eye(3)
    a[3, 0], a[3, 4], a[4, 3], a[5, 2] = 3 * n * n, 2 * n, -2 * n, -n * n
    numeric = (cw_matrix(n, t + 0.01) - cw_matrix(n, t - 0.01)) / 0.02
    np.testing.assert_allclose(numeric, a @ cw_matrix(n, t), atol=1e-7)
    np.testing.assert_allclose(cw_matrix(n, 0), np.eye(6))


def test_cw_error_falls_quadratically_with_distance():
    radius = EARTH_RADIUS + 420
    n = np.sqrt(EARTH_MU / radius**3)
    errors = []
    for scale in (1.0, 0.1):
        state = scale * np.array([-2, -15, 0.5, 0.001, 0.0034, 0])
        exact = nonlinear_relative(state, radius, n, np.array([0, 3000.0]))[-1, :3]
        errors.append(np.linalg.norm(exact - (cw_matrix(n, 3000.0) @ state)[:3]))
    assert errors[0] / errors[1] == pytest.approx(100, rel=0.05)


def test_rendezvous_reaches_hold_point_and_flags_singularity():
    result = plan_rendezvous(RendezvousDesign())
    np.testing.assert_allclose(result["path_km"][-1], [0, -0.25, 0], atol=1e-6)
    assert 300 < result["linear_miss_m"] < 500  # the linear estimate alone is not enough
    total = result["burn_1_size_m_s"] + result["burn_2_size_m_s"]
    assert result["total_delta_v_m_s"] == pytest.approx(total)
    assert result["cheapest_scan"]["total_delta_v_m_s"] <= total
    with pytest.raises(PropagationError, match="singular"):
        plan_rendezvous(RendezvousDesign(transfer_minutes=result["orbital_period_min"]))


def test_corrected_burn_reaches_hold_point_in_independent_integration():
    design = RendezvousDesign()
    result = plan_rendezvous(design)
    radius = EARTH_RADIUS + design.target_altitude_km
    n = np.sqrt(EARTH_MU / radius**3)
    burned = (np.array(design.velocity_m_s) + result["burn_1_m_s"]) / 1000
    _, chaser = relative_to_inertial(np.r_[design.position_km, burned], radius, n, 0.0)
    end = np.array([0.0, design.transfer_minutes * 60])
    flown = propagate_two_body(chaser[:3], chaser[3:], end, EARTH_MU)
    stopped = flown.velocities_km_s[-1]
    _, held = relative_to_inertial(np.r_[design.hold_position_km, 0, 0, 0], radius, n, n * end[-1])
    np.testing.assert_allclose(flown.positions_km[-1], held[:3], atol=1e-4)
    impulse = np.linalg.norm(held[3:] - stopped) * 1000
    assert impulse == pytest.approx(result["burn_2_size_m_s"], abs=1e-3)


# Eclipse and power


def test_eclipse_duration_matches_cylindrical_estimate():
    orbit = EarthOrbit(500, 500, 23.4, 0, 0, 0, 12, 721, "2026-03-20T15:00:00Z")
    result = analyze_eclipse_power(orbit, PowerSystem())
    assert abs(result["beta_deg"]) < 24
    ratio = np.sqrt(1 - (EARTH_RADIUS / orbit.a) ** 2) / np.cos(np.radians(result["beta_deg"]))
    expected = np.arccos(ratio) / np.pi * orbit.period_s / 60
    full = [e["duration_min"] for e in result["eclipses"][1:-1]]
    assert full and np.allclose(full, expected, atol=0.4)
    assert result["year"]["eclipse_minutes_per_orbit"][0] == pytest.approx(expected, abs=1e-6)
    assert result["umbra_total_s"] < result["shadow_total_s"]


def test_illumination_is_continuous_and_bounded():
    sun = np.tile([AU_KM, 0, 0], (4001, 1))
    height = np.linspace(6000, 6800, 4001)
    position = np.column_stack((np.full(4001, -7000.0), height, np.zeros(4001)))
    light = illumination(position, sun)
    assert light[0] == 0 and light[-1] == 1
    assert np.all(np.diff(light) >= -1e-12) and np.diff(light).max() < 0.01
    assert illumination([[7000.0, 0, 0]], sun[:1])[0] == 1


def test_battery_energy_balance_and_shortfall():
    orbit = EarthOrbit(duration_hours=3)
    large = PowerSystem(array_area_m2=0.001, load_w=100, battery_wh=1000, initial_charge_percent=50)
    drained = analyze_eclipse_power(orbit, large)
    generated = drained["average_generation_w"] * 3
    assert drained["battery_change_wh"] == pytest.approx(generated - 300, rel=1e-6)
    empty = analyze_eclipse_power(
        orbit, PowerSystem(array_area_m2=0.001, load_w=100, battery_wh=10)
    )
    assert empty["minimum_battery_percent"] == 0
    assert empty["unmet_energy_wh"] == pytest.approx(290 - generated, rel=1e-3)


# HTTP boundary


@pytest.mark.parametrize(
    ("path", "body", "field"),
    [
        (
            "missions/earth-venus-mars/search",
            {
                "departure_start_date": "2030-01-20",
                "departure_end_date": "2030-02-09",
                "leg_1_min_days": 150,
                "leg_1_max_days": 170,
                "leg_2_min_days": 190,
                "leg_2_max_days": 220,
            },
            "best",
        ),
        ("missions/earth-mars/low-thrust", {"segments": 10}, "final_mass_kg"),
        ("missions/mars-arrival/plan", {}, "b_dot_t_km"),
        ("missions/mars-arrival/dispersion", {"samples": 100}, "stages"),
        ("rendezvous/plan", {}, "burn_1_m_s"),
        ("eclipse-power/analyze", {"duration_hours": 3}, "battery_percent"),
    ],
)
def test_advanced_routes(path, body, field):
    response = client.post(f"/api/v1/{path}", json=body)
    assert response.status_code == 200, response.text
    assert field in response.json()
    assert response.json()["notices"]
    assert client.post(f"/api/v1/{path}", json={**body, "unknown": 1}).status_code == 422


def test_advanced_routes_explain_domain_errors():
    response = client.post("/api/v1/missions/mars-arrival/plan", json={"inclination_deg": 2})
    assert response.status_code == 422
    assert "inclinations from" in response.json()["detail"]


def test_suggested_power_sizes_balance_the_orbit():
    from dataclasses import replace

    orbit = EarthOrbit(500, 500, 51.6, 40, 0, 0, 24, 1441, "2026-12-16T00:00:00Z")
    system = PowerSystem()
    sizing = analyze_eclipse_power(orbit, system)["sizing"]
    exact = replace(system, array_area_m2=sizing["array_area_m2"], battery_wh=sizing["battery_wh"])
    balanced = analyze_eclipse_power(orbit, exact)
    # The charge returns to its start after every lap and dips to the chosen limit, 40 %.
    assert balanced["minimum_battery_percent"] == pytest.approx(60, abs=1.5)
    assert balanced["unmet_energy_wh"] == 0
    smaller = replace(exact, array_area_m2=0.9 * exact.array_area_m2)
    assert analyze_eclipse_power(orbit, smaller)["minimum_battery_percent"] < 50


@pytest.mark.parametrize("lab", ["propagation", "ground-tracks", "perturbations", "eclipse-power"])
def test_study_may_end_inside_a_leap_second(lab):
    response = client.post(
        f"/api/v1/{lab}/analyze", json={"epoch_utc": "2016-12-31T00:00:00Z", "duration_hours": 24}
    )
    assert response.status_code == 200, response.text
