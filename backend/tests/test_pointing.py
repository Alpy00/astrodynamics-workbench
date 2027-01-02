from dataclasses import replace
from math import pi, radians

import numpy as np
import pytest
from fastapi.testclient import TestClient
from scipy.spatial.transform import Rotation

from api.main import app
from astrodynamics.exceptions import ValidationError
from astrodynamics.pointing import (
    PointingDesign,
    Turn,
    advance,
    analyze_pointing,
    make_plan,
    multiply,
    plan_turn,
    rotate,
    settling_s,
    simulate,
    turn_time_s,
    wheels_for_turn,
    wheels_full_s,
)

DESIGN = PointingDesign()


def spin(torque=(0, 0, 0), wheels=(0.6, -0.4, 0.9), steps=4000):
    inertia = (3.0, 5.0, 7.0)
    state = [1.0, 0.0, 0.0, 0.0, 0.3, -0.2, 0.25, *wheels]
    history = [state]
    for _ in range(steps):
        state = advance(state, inertia, torque, (0, 0, 0), 0.02)
        history.append(state)
    return np.array(inertia), np.array(history)


def total_momentum(inertia, history):
    body = inertia * history[:, 4:7] + history[:, 7:10]
    return np.array([rotate(q, h) for q, h in zip(history[:, :4], body, strict=True)])


def test_angular_momentum_is_kept_without_outside_torque():
    """Also while the wheels work: they only move momentum between themselves and the body."""
    for torque in ((0, 0, 0), (0.01, -0.02, 0.015)):
        inertia, history = spin(torque, steps=1500)
        momentum = total_momentum(inertia, history)
        assert np.abs(momentum - momentum[0]).max() < 1e-7


def test_energy_is_kept_while_the_wheels_rest():
    inertia, history = spin()
    energy = np.sum(inertia * history[:, 4:7] ** 2, axis=1) / 2
    assert np.abs(energy / energy[0] - 1).max() < 1e-7
    # The motion itself is far from simple: the turning axis wanders through the body.
    assert np.ptp(history[:, 4]) > 0.1


def test_quaternions_agree_with_scipy():
    random = np.random.default_rng(3)
    for _ in range(20):
        p, q = (value / np.linalg.norm(value) for value in random.normal(size=(2, 4)))
        v = random.normal(size=3)
        a, b = Rotation.from_quat(np.roll(p, -1)), Rotation.from_quat(np.roll(q, -1))
        assert np.allclose(rotate(p, v), a.apply(v))
        assert np.allclose(rotate(multiply(p, q), v), (a * b).apply(v))


def test_turn_time_with_and_without_coasting():
    # 10 kg m^2, 1 rad, 0.1 N m: 2 * sqrt(1 * 10 / 0.1) = 20 s at a peak momentum of 1 N m s.
    assert turn_time_s(10, 1, 0.1, 5) == pytest.approx(20)
    assert turn_time_s(10, 1, 0.1, 1) == pytest.approx(20)
    # Half the momentum: 1 * 10 / 0.5 + 0.5 / 0.1.
    assert turn_time_s(10, 1, 0.1, 0.5) == pytest.approx(25)


def test_sizing_wheels_is_the_inverse_of_the_turn_time():
    torque, momentum = wheels_for_turn(28.5, radians(60), 25)
    assert turn_time_s(28.5, radians(60), torque, momentum) == pytest.approx(25)


def test_a_planned_turn_is_smooth_and_ends_where_it_should():
    for design in (DESIGN, replace(DESIGN, wheel_momentum_nms=1)):
        turn = plan_turn(design, 10, radians(-30), radians(30))
        assert isinstance(turn, Turn)
        times = np.linspace(5, turn.end_s + 5, 20001)
        angle, rate, change = np.array([turn.at(t) for t in times]).T
        assert angle[0] == radians(-30)
        assert angle[-1] == radians(30)
        assert np.abs(np.gradient(angle, times) - rate).max() < 1e-4
        assert np.abs(change).max() * design.inertia[0] <= design.wheel_torque_nm
        assert np.abs(rate).max() * design.inertia[0] <= design.wheel_momentum_nms


def test_inertia_of_the_body_and_its_panels():
    bare = PointingDesign(mass_kg=120, width_m=1, height_m=2, panel_mass_kg=0)
    assert bare.inertia == pytest.approx((50, 50, 20))
    # Two thin rods from the middle outward give m * span^2 / 12.
    thin = PointingDesign(mass_kg=120, width_m=0.1, height_m=0.1, panel_mass_kg=60, panel_span_m=6)
    assert thin.inertia[0] == pytest.approx(60 * 36 / 12, rel=0.02)


def test_the_error_stays_small_when_nothing_disturbs():
    calm = replace(DESIGN, noise_arcsec=0, outside_torque_nm=0, model_error_percent=0)
    _, turns = make_plan(calm)
    # The second picture ends at 91.5 s. Until then the satellite rests.
    flight = simulate(calm, turns, 91)
    assert np.degrees(flight["error_rad"].max()) < 0.2
    assert np.degrees(flight["error_rad"][-20:].max()) < 0.002


def test_limits_of_the_wheels_are_respected():
    for design in (DESIGN, replace(DESIGN, wheel_fill_percent=70), replace(DESIGN, strength_hz=1)):
        _, turns = make_plan(design)
        flight = simulate(design, turns, 120)
        assert np.abs(flight["torque"]).max() <= design.wheel_torque_nm + 1e-12
        assert np.abs(flight["wheels"]).max() <= design.wheel_momentum_nms * (1 + 1e-12)


@pytest.mark.parametrize(
    "limits",
    [
        {},
        {"wheel_torque_nm": 100},
        {"wheel_momentum_nms": 1e-4},
        {"wheel_torque_nm": 100, "wheel_fill_percent": 70, "strength_hz": 1},
    ],
)
def test_wheels_never_pass_their_room_and_keep_the_total_momentum(limits):
    """Strong motors and tiny wheels: what the body gains, the wheels lose, and never too much."""
    design = replace(DESIGN, outside_torque_nm=0, **limits)
    _, turns = make_plan(design)
    flight = simulate(design, turns, 150)
    wheels, room = flight["wheels"], design.wheel_momentum_nms
    assert np.abs(wheels).max() <= room * (1 + 1e-12)
    assert np.abs(flight["torque"]).max() <= design.wheel_torque_nm + 1e-12
    # dh/dt = -u, with the command that holds during each step.
    change = -flight["torque"][:-1] * 0.1
    assert np.allclose(np.diff(wheels, axis=0), change, rtol=0, atol=1e-9 * max(1, room))
    # Body and wheels together, in axes that do not turn.
    body = flight["rate"] * np.array(design.inertia) + wheels
    total = Rotation.from_quat(np.roll(flight["quaternion"], -1, axis=1)).apply(body)
    largest = np.linalg.norm(body, axis=1).max()
    assert np.abs(total - total[0]).max() < 1e-4 * largest


def test_strong_motors_do_not_overfill_the_wheels_in_the_answer():
    strong = analyze_pointing(replace(DESIGN, wheel_torque_nm=100))["summary"]
    assert strong["largest_fill_percent"] <= 100
    tiny = analyze_pointing(replace(DESIGN, wheel_momentum_nms=1e-4))["summary"]
    assert tiny["largest_fill_percent"] <= 100 and tiny["taken"] == 0


def test_small_satellite_makes_every_picture_and_a_large_weak_one_does_not():
    small = analyze_pointing(DESIGN)["summary"]
    assert (small["taken"], small["skipped"], small["blurred"]) == (6, 0, 0)
    large = analyze_pointing(
        PointingDesign(
            mass_kg=1500,
            width_m=2,
            height_m=3,
            panel_mass_kg=80,
            panel_span_m=12,
            wheel_torque_nm=0.3,
            wheel_momentum_nms=25,
        )
    )["summary"]
    assert large["skipped"] >= 4
    assert large["turn_s"] > 5 * small["turn_s"]


def test_control_can_be_too_weak_and_too_strong():
    result = analyze_pointing(DESIGN)
    ready = dict(zip(result["strength"]["strength_hz"], result["strength"]["ready_s"], strict=True))
    assert ready[0.01] is None
    assert ready[1.8] is None
    assert ready[0.2] < ready[0.03]
    assert min(value for value in ready.values() if value) >= result["strength"]["turn_s"] - 0.1
    wild = analyze_pointing(replace(DESIGN, strength_hz=1.2))["summary"]
    assert wild["blurred"] > 0


def test_steady_torque_fills_the_wheels():
    pushed = replace(DESIGN, outside_torque_nm=0.01, pictures=1, turn_deg=0.5, interval_s=300)
    _, turns = make_plan(pushed)
    flight = simulate(pushed, turns, 300)
    # x keeps its direction in space. All of the push along it ends in one wheel.
    gained = 0.01 / 3**0.5 * 300
    assert flight["wheels"][-1].sum() == pytest.approx(3 * gained, rel=0.15)


@pytest.mark.parametrize(("fill", "torque"), [(0, 0.01), (50, 0.004)])
def test_filling_time_agrees_with_the_flight(fill, torque):
    pushed = replace(DESIGN, wheel_fill_percent=fill, outside_torque_nm=torque)
    flight = simulate(pushed, [], 900)
    full = np.abs(flight["wheels"]).max(axis=1) >= 0.999 * pushed.wheel_momentum_nms
    assert wheels_full_s(pushed) == pytest.approx(flight["time_s"][np.argmax(full)], rel=0.01)


def test_momentum_along_the_path_does_not_fill_the_wheels():
    """It wanders between two wheels once per lap. Only the third one keeps filling."""
    for fill in (0, 70):
        pushed = replace(DESIGN, wheel_fill_percent=fill, outside_torque_nm=1e-4)
        assert wheels_full_s(pushed) == pytest.approx(pushed.wheel_momentum_nms / (1e-4 / 3**0.5))


def test_too_much_damping_settles_more_slowly():
    """The slower root of s² + 2ζωs + ω² decides."""
    for damping in (0.5, 1.0, 1.5, 2.0):
        design = replace(DESIGN, damping=damping)
        natural = 2 * np.pi * design.strength_hz
        slowest = np.abs(np.roots([1, 2 * damping * natural, natural**2]).real).min()
        assert settling_s(design) == pytest.approx(3 / slowest)


def test_ground_points_lie_on_the_earth_in_the_camera_direction():
    result = analyze_pointing(DESIGN)
    for picture in result["pictures"]:
        point = np.array(picture["ground_km"])
        assert np.linalg.norm(point) == pytest.approx(result["earth_radius_km"], abs=0.01)
        ray = point - [0, 0, result["orbit_radius_km"]]
        assert np.degrees(np.arctan2(ray[1], -ray[2])) == pytest.approx(
            picture["angle_deg"], abs=1e-3
        )
        # At the moment of the picture the real camera looks there too.
        index = int(np.argmin(np.abs(np.array(result["flight"]["time_s"]) - picture["time_s"])))
        camera = -np.array(result["flight"]["pose"][index][2])
        assert camera @ ray / np.linalg.norm(ray) > np.cos(0.3 * pi / 180)


@pytest.mark.parametrize(
    "change",
    [
        {"mass_kg": 0},
        {"mass_kg": float("nan")},
        {"wheel_torque_nm": 0},
        {"panel_mass_kg": 200},
        {"panel_span_m": 0.1},
        {"pictures": 10, "interval_s": 300},
        {"strength_hz": 10},
    ],
)
def test_impossible_satellites_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_pointing(replace(DESIGN, **change))


def test_api_round_trip():
    client = TestClient(app)
    response = client.post("/api/v1/pointing/analyze", json={"pictures": 2, "turn_deg": 40})
    assert response.status_code == 200
    body = response.json()
    assert len(body["pictures"]) == 2
    assert len(body["flight"]["pose"]) == len(body["flight"]["time_s"])
    assert client.post("/api/v1/pointing/analyze", json={"turn_deg": 200}).status_code == 422
