"""Launch from any point on the Moon into a chosen circular orbit.

Phases
------
1. Rise: straight up for a few seconds, to clear the lander and the ground.
2. Powered ascent: constant thrust. The tangent of the steering angle changes linearly with
   time, the classic near-optimal law. Five numbers (two for pitch, two for yaw, and the burn
   time) are solved so that the engine stops at the insertion height, in the launch plane, with
   the speed of an ellipse that touches the target height.
3. Coast for half a lap to the highest point, then a short burn makes the orbit round.
4. If the target orbit is tilted differently, a second short burn turns the orbit where the two
   planes cross.

Axes: Moon-centred and inertial. They coincide with the Moon's body-fixed mean-Earth/polar axes
at lift-off: x toward 0° longitude, z along the rotation axis. The Moon turns below at its
sidereal rate. Units: km, km/s, s, kg, N; degrees and m/s where a name says so.

Model limits: the Moon is a point mass and a sphere of 1737.4 km. Mountains, mascons, the Earth's
pull and engine start-up are left out. Burns after insertion are instantaneous. Meeting a waiting
ship also needs the right moment along the orbit, which is not solved here.

Steering law and phases follow Bennett, "Apollo Experience Report: Mission Planning for Lunar
Module Descent and Ascent" (NASA TN D-6846, 1972), which also gives the values used in the tests.
"""

from copy import deepcopy
from dataclasses import dataclass, replace
from functools import lru_cache

import numpy as np
from scipy.optimize import minimize_scalar

from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU, parse_epoch
from astrodynamics.exceptions import TransferNotFoundError, ValidationError
from astrodynamics.kepler import propagate_universal
from astrodynamics.lunar_landing import MOON_RADIUS_KM
from astrodynamics.sun_earth_moon import (
    body_to_frame,
    days,
    geocentric_state,
    in_body_frame,
    moon_orientation,
)

MOON_ROTATION_RAD_S = np.deg2rad(13.17635815) / 86400  # IAU WGCCRE sidereal rate
SIDEREAL_MONTH_DAYS = 360 / 13.17635815
IN_PLANE_DEG = 0.01  # closer than this the site counts as lying in the orbit plane
PITCH_OVER_S = 6.0  # time to turn from straight up to the steering law
TIME_SCALE_S = 400.0  # keeps the steering slopes near one
STEPS = 110
HEADINGS = ("north", "south")
TOLERANCE = 1e-5  # 1 cm in position, 0.1 mm/s in speed


@dataclass(frozen=True)
class AscentDesign:
    """Site, target orbit and vehicle. ``node_longitude_deg`` describes a ship that waits.

    The node is the Moon-fixed longitude, at ``launch_utc``, where the waiting ship crosses the
    equator going north. Without a waiting ship any orbit with the wanted tilt is accepted.
    """

    launch_utc: str = "2028-03-10T12:00:00Z"
    latitude_deg: float = 0.674
    longitude_deg: float = 23.473
    orbit_altitude_km: float = 100.0
    inclination_deg: float = 90.0
    heading: str = "north"
    waiting_ship: bool = False
    node_longitude_deg: float = 0.0
    wait_for_plane: bool = True
    insertion_altitude_km: float = 18.0
    mass_kg: float = 4960.0
    propellant_kg: float = 2350.0
    thrust_n: float = 15570.0
    isp_s: float = 311.0
    rise_s: float = 10.0

    def validate(self):
        numbers = [
            value
            for name, value in self.__dict__.items()
            if name not in ("launch_utc", "heading", "waiting_ship", "wait_for_plane")
        ]
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Ascent inputs must be finite numbers.")
        checks = (
            (-90 <= self.latitude_deg <= 90, "Latitude must be between -90 and 90°."),
            (-180 <= self.longitude_deg <= 360, "Longitude must be between -180 and 360°."),
            (20 <= self.orbit_altitude_km <= 5000, "Orbit height must be 20 to 5000 km."),
            (0 <= self.inclination_deg <= 180, "Orbit tilt must be 0 to 180°."),
            (self.heading in HEADINGS, "Heading must be north or south."),
            (-360 <= self.node_longitude_deg <= 360, "Node longitude must be -360 to 360°."),
            (
                5 <= self.insertion_altitude_km <= min(100.0, self.orbit_altitude_km),
                "Engine cut-off height must be 5 to 100 km and not above the target orbit.",
            ),
            (50 <= self.mass_kg <= 200_000, "Lift-off mass must be 50 to 200000 kg."),
            (
                0 < self.propellant_kg < self.mass_kg,
                "Propellant must be positive and below the lift-off mass.",
            ),
            (150 <= self.isp_s <= 470, "Specific impulse must be 150 to 470 s."),
            (1 <= self.rise_s <= 30, "The vertical rise must last 1 to 30 s."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        ratio = thrust_to_weight(self)
        if ratio < 1.25:
            raise ValidationError(
                f"The engine pushes only {ratio:.2f} times the lunar weight. It needs at least "
                f"{1.25 * self.mass_kg * _gravity() * 1000:.0f} N to climb usefully."
            )
        if ratio > 12:
            raise ValidationError("Thrust must be below 12 times the lunar weight.")
        return parse_epoch(self.launch_utc)


def _gravity():
    return MOON_MU / MOON_RADIUS_KM**2


def thrust_to_weight(design: AscentDesign) -> float:
    """Thrust over the weight on the Moon at lift-off."""
    return design.thrust_n / (design.mass_kg * _gravity() * 1000)


def _unit(vector):
    return vector / np.linalg.norm(vector, axis=-1, keepdims=True)


def site_direction(latitude_deg, longitude_deg):
    """Unit vector from the Moon's centre to a point on the mean sphere, in body axes."""
    lat, lon = np.deg2rad(latitude_deg), np.deg2rad(longitude_deg)
    return np.stack(
        np.broadcast_arrays(np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)), -1
    )


def orbit_normal(inclination_deg, node_longitude_deg):
    """Unit normal of an orbit plane from its tilt and the longitude of its ascending node."""
    i, node = np.deg2rad(inclination_deg), np.deg2rad(node_longitude_deg)
    return np.array([np.sin(i) * np.sin(node), -np.sin(i) * np.cos(node), np.cos(i)])


def target_normal(design: AscentDesign):
    """Normal of the target plane. Without a waiting ship, the plane that suits the site best."""
    if design.waiting_ship:
        return orbit_normal(design.inclination_deg, design.node_longitude_deg)
    lat, i = np.deg2rad(design.latitude_deg), np.deg2rad(design.inclination_deg)
    # The site crosses the plane where sin(latitude) = sin(tilt) · sin(angle from the node).
    if abs(np.sin(i)) < 1e-12:
        return orbit_normal(design.inclination_deg, 0.0)
    ratio = np.sin(lat) / np.sin(i)
    angle = np.arcsin(np.clip(ratio, -1, 1))
    if design.heading == "south":
        angle = np.pi - angle
    offset = np.arctan2(np.cos(i) * np.sin(angle), np.cos(angle))
    return orbit_normal(design.inclination_deg, design.longitude_deg - np.rad2deg(offset))


def launch_plane(site, normal):
    """The plane through ``site`` closest to the target plane, and the angle between them (rad).

    That angle equals the site's angular distance from the target plane, so no launch
    direction can do better.
    """
    distance = float(np.arcsin(np.clip(site @ normal, -1, 1)))
    flat = normal - (site @ normal) * site
    if np.linalg.norm(flat) < 1e-9:  # the site is the pole of the target plane
        flat = np.cross(site, [1.0, 0, 0] if abs(site[0]) < 0.9 else [0, 1.0, 0])
    return _unit(flat), abs(distance)


def _steer(t, position, normal, law, rise_s):
    """Unit thrust direction. ``law`` rows hold tan(pitch) and tan(yaw) at pitch-over and slopes."""
    up = _unit(position)
    along = np.cross(normal, up)
    along = _unit(along)
    side = np.cross(up, along)
    tau = (t - rise_s) / TIME_SCALE_S
    aim = (
        along
        + (law[:, 0] + law[:, 1] * tau)[:, None] * up
        + (law[:, 2] + law[:, 3] * tau)[:, None] * side
    )
    aim = _unit(aim)
    share = np.clip((t - rise_s) / PITCH_OVER_S, 0, 1)
    share = np.reshape(share * share * (3 - 2 * share), (-1, 1))
    return _unit((1 - share) * up + share * aim)


def fly(design: AscentDesign, normal, law, duration_s, record=False, steps=STEPS):
    """Integrate the powered ascent (RK4) for rows of steering laws and burn times (s).

    Returns final position (km), velocity (km/s) and mass (kg) in inertial axes, and with
    ``record`` the history of row 0. Thrust and mass flow are constant.
    """
    law, duration = np.atleast_2d(law).astype(float), np.atleast_1d(duration_s).astype(float)
    n = len(duration)
    site = site_direction(design.latitude_deg, design.longitude_deg)
    r = np.repeat(MOON_RADIUS_KM * site[None], n, 0)
    v = np.cross([0, 0, MOON_ROTATION_RAD_S], r)
    m = np.full(n, float(design.mass_kg))
    flow = design.thrust_n / (design.isp_s * STANDARD_GRAVITY_KM_S2 * 1000)  # kg/s

    def slope(t, r, v):
        mass = design.mass_kg - flow * t
        push = design.thrust_n / np.maximum(mass, 1e-3 * design.mass_kg) / 1000  # km/s²
        pull = -MOON_MU * r / np.linalg.norm(r, axis=1, keepdims=True) ** 3
        return v, pull + push[:, None] * _steer(t, r, normal, law, design.rise_s)

    history = []
    share = steps / STEPS
    rise = min(design.rise_s, float(duration.min()))
    turn = np.minimum(PITCH_OVER_S, duration - rise)
    # Step boundaries sit on the corners of the steering law, so RK4 keeps its accuracy.
    pieces = [
        (np.zeros(n), np.full(n, rise), max(4, round(24 * share))),
        (np.full(n, rise), rise + turn, max(4, round(16 * share))),
        (rise + turn, duration, steps),
    ]
    for start, end, count in pieces:
        h = (end - start) / count
        for k in range(count):
            t = start + k * h
            if record:
                aim = _steer(t, r, normal, law, design.rise_s)
                history.append((t[0], r[0].copy(), v[0].copy(), m[0], aim[0]))
            w = h[:, None]
            k1 = slope(t, r, v)
            k2 = slope(t + h / 2, r + w / 2 * k1[0], v + w / 2 * k1[1])
            k3 = slope(t + h / 2, r + w / 2 * k2[0], v + w / 2 * k2[1])
            k4 = slope(t + h, r + w * k3[0], v + w * k3[1])
            r = r + w / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
            v = v + w / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
            m = design.mass_kg - flow * (t + h)
    if record:
        aim = _steer(duration, r, normal, law, design.rise_s)
        history.append((duration[0], r[0].copy(), v[0].copy(), m[0], aim[0]))
    return r, v, m, history


def solve_ascent(
    design: AscentDesign, normal, radius_km, radial_km_s, along_km_s, near=None, steps=STEPS
):
    """Steering law and burn time that end at the given radius and speeds, in the plane.

    Damped Newton iteration on five residuals: radius, distance from the plane, radial speed,
    speed along the orbit and speed across it. ``near`` is an optional (law, burn time) of a
    similar case to start from, ``steps`` the number of integration steps.
    Returns (law, burn time s).
    """
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2
    flow = design.thrust_n / (exhaust * 1000)
    limit = 0.98 * design.mass_kg / flow

    def miss(unknown):
        r, v, _, _ = fly(design, normal, unknown[:, :4], unknown[:, 4] * TIME_SCALE_S, steps=steps)
        up = _unit(r)
        along = _unit(np.cross(normal, up))
        height = np.linalg.norm(r, axis=1) - radius_km
        # Kilometres and 0.01 km/s have similar weight.
        return np.column_stack(
            (
                height,
                r @ normal,
                100 * (np.sum(v * up, 1) - radial_km_s),
                100 * (np.sum(v * along, 1) - along_km_s),
                100 * (v @ normal),
            )
        )

    ratio = thrust_to_weight(design)
    guesses = [] if near is None else [np.r_[near[0], near[1] / TIME_SCALE_S]]
    for losses in (0.12, 0.3, 0.6):
        burn = design.mass_kg / flow * (1 - np.exp(-along_km_s * (1 + losses) / exhaust))
        burn = min(burn, 0.95 * limit)
        for pitch in (1.6 / ratio, 0.6 / ratio, 3 / ratio):
            slope = -pitch * TIME_SCALE_S / burn
            guesses.append(np.array([pitch, slope, 0, 0, burn / TIME_SCALE_S]))
    for x in guesses:
        value = miss(x[None])[0]
        for _ in range(40):
            step = 1e-6
            rows = np.repeat(x[None], 5, 0) + step * np.eye(5)
            jacobian = (miss(rows) - value).T / step
            try:
                move = np.linalg.solve(jacobian, -value)
            except np.linalg.LinAlgError:
                break
            # Try several step lengths at once and keep the best.
            scales = np.array([1, 0.5, 0.25, 0.1, 0.03])
            trial = x + scales[:, None] * move
            trial[:, 4] = np.clip(
                trial[:, 4], (design.rise_s + 2 * PITCH_OVER_S) / TIME_SCALE_S, None
            )
            trial[:, 4] = np.minimum(trial[:, 4], limit / TIME_SCALE_S)
            values = miss(trial)
            size = np.linalg.norm(values, axis=1)
            size[~np.isfinite(size)] = np.inf
            best = int(np.argmin(size))
            if size[best] >= np.linalg.norm(value):
                break
            x, value = trial[best], values[best]
            if np.linalg.norm(value) < 1e-7:
                break
        if np.linalg.norm(value) < TOLERANCE:
            return x[:4], float(x[4] * TIME_SCALE_S)
    raise TransferNotFoundError(
        "No steering reaches that height and speed with this engine. Use more thrust, less mass "
        "or a different cut-off height."
    )


def plane_distance_deg(design: AscentDesign, elapsed_days):
    """Angle (deg) between the site and a waiting ship's plane after some days of Moon rotation."""
    normal = orbit_normal(design.inclination_deg, design.node_longitude_deg)
    turned = design.longitude_deg + 13.17635815 * np.asarray(elapsed_days)
    return np.rad2deg(np.arcsin(site_direction(design.latitude_deg, turned) @ normal))


def launch_windows(design: AscentDesign):
    """Days until the site next lies in the waiting ship's plane, within one sidereal month."""
    grid = np.linspace(0, SIDEREAL_MONTH_DAYS, 1441)
    value = plane_distance_deg(design, grid)
    if np.abs(value).max() < IN_PLANE_DEG:
        return [0.0]  # the site never leaves the plane, so any moment will do
    found = []
    for k in np.flatnonzero(np.sign(value[:-1]) * np.sign(value[1:]) <= 0):
        low, high = grid[k], grid[k + 1]
        for _ in range(50):
            middle = (low + high) / 2
            same = np.sign(plane_distance_deg(design, middle)) == np.sign(value[k])
            low, high = (middle, high) if same else (low, middle)
        if not found or high - found[-1] > 1e-3:
            found.append(float(high))
    # At its highest latitude the plane only touches the site's parallel and never crosses it.
    size = np.abs(value)
    for k in np.flatnonzero((size[1:-1] <= size[:-2]) & (size[1:-1] < size[2:])) + 1:
        touch = minimize_scalar(
            lambda day: abs(float(plane_distance_deg(design, day))),
            bounds=(grid[k - 1], grid[k + 1]),
            method="bounded",
        )
        if touch.fun < IN_PLANE_DEG and all(abs(touch.x - day) > 0.2 for day in found):
            found.append(float(touch.x))
    return sorted(found)


def _orbit_heights(position, velocity):
    """Lowest and highest height (km) of the orbit through a state, and its semi-major axis."""
    radius = np.linalg.norm(position)
    a = 1 / (2 / radius - velocity @ velocity / MOON_MU)
    spin = np.linalg.norm(np.cross(position, velocity))
    e = np.sqrt(max(0.0, 1 - spin**2 / (MOON_MU * a)))
    return [a * (1 - e) - MOON_RADIUS_KM, a * (1 + e) - MOON_RADIUS_KM], a


def _circular_km_s(radius_km):
    return float(np.sqrt(MOON_MU / radius_km))


def _coast(position, velocity, seconds):
    n = len(seconds)
    return propagate_universal(
        np.repeat(np.r_[position, velocity][None], n, 0), np.asarray(seconds, float), MOON_MU
    )


def _sky(epoch, site):
    """Sun direction in body axes, and Sun and Earth height above the site's horizon (deg)."""
    times = epoch + days(np.array([0.0]))
    moon, sun = geocentric_state(times)
    pole, spin = moon_orientation(times)
    axes = body_to_frame(pole, spin)
    to_sun = in_body_frame(axes, sun - moon)[0]
    to_earth = in_body_frame(axes, -moon)[0]
    place = MOON_RADIUS_KM * site

    def height(target):
        return float(np.rad2deg(np.arcsin(_unit(target - place) @ site)))

    return _unit(to_sun), height(to_sun), height(to_earth)


def _losses(history, design):
    """Split the engine's speed change (m/s): gained speed, gravity loss and steering loss."""
    t = np.array([row[0] for row in history])
    r, v = np.array([row[1] for row in history]), np.array([row[2] for row in history])
    mass, aim = np.array([row[3] for row in history]), np.array([row[4] for row in history])
    speed = np.linalg.norm(v, axis=1)
    push = design.thrust_n / mass / 1000
    along = np.sum(aim * v, 1) / speed
    pull = MOON_MU * np.sum(r * v, 1) / np.linalg.norm(r, axis=1) ** 3 / speed
    return {
        "gained_m_s": float((speed[-1] - speed[0]) * 1000),
        "gravity_m_s": float(np.trapezoid(pull, t) * 1000),
        "steering_m_s": float(np.trapezoid(push * (1 - along), t) * 1000),
    }


def _engine_sweep(design, normal, target, solved):
    """Speed change and propellant needed with weaker and stronger engines, same lift-off mass."""
    weight = design.mass_kg * _gravity() * 1000
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2
    rows = {"thrust_to_weight": [], "delta_v_m_s": [], "propellant_kg": [], "burn_s": []}
    own = thrust_to_weight(design)
    ratios = np.array([1.3, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0])
    found = {}
    # Walk away from the solved case in both directions, so each start is close to its answer.
    for side in (np.sort(ratios[ratios >= own]), np.sort(ratios[ratios < own])[::-1]):
        near, last = solved, own
        for ratio in side:
            law, burn = near
            guess = (np.asarray(law) * [last / ratio, 1, 1, 1], burn * last / ratio)
            other = replace(design, thrust_n=ratio * weight)
            try:
                near = solve_ascent(other, normal, *target, near=guess, steps=30)
            except TransferNotFoundError:
                break
            last, found[float(ratio)] = ratio, near[1]
    for ratio, burn in sorted(found.items()):
        used = ratio * weight / (exhaust * 1000) * burn
        rows["thrust_to_weight"].append(ratio)
        rows["delta_v_m_s"].append(
            round(float(-exhaust * np.log(1 - used / design.mass_kg) * 1000), 1)
        )
        rows["propellant_kg"].append(round(float(used), 1))
        rows["burn_s"].append(round(burn, 1))
    return rows


def _plan(design: AscentDesign) -> dict:
    epoch = design.validate()
    windows, waited = [], 0.0
    distance = None
    if design.waiting_ship:
        windows = launch_windows(design)
        grid = np.linspace(0, SIDEREAL_MONTH_DAYS, 165)
        off = np.abs(plane_distance_deg(design, grid))
        speed = _circular_km_s(MOON_RADIUS_KM + design.orbit_altitude_km)
        distance = {
            "days": np.round(grid, 3).tolist(),
            "angle_deg": np.round(off, 3).tolist(),
            "delta_v_m_s": np.round(2000 * speed * np.sin(np.deg2rad(off) / 2), 1).tolist(),
        }
        if design.wait_for_plane:
            waited = windows[0] if windows else float(grid[np.argmin(off)])
            epoch = epoch + days(waited)
            node = design.node_longitude_deg - 13.17635815 * waited
            design = replace(design, node_longitude_deg=(node + 180) % 360 - 180)
    site = site_direction(design.latitude_deg, design.longitude_deg)
    wanted = target_normal(design)
    normal, tilt = launch_plane(site, wanted)
    north = np.array([0, 0, 1.0]) - site[2] * site
    start = np.cross(normal, site)
    if np.linalg.norm(north) > 1e-6:
        east = np.cross([0, 0, 1.0], site)
        azimuth = float(np.rad2deg(np.arctan2(start @ _unit(east), start @ _unit(north))) % 360)
    else:
        azimuth = None  # at a pole every direction is the same

    low = MOON_RADIUS_KM + design.insertion_altitude_km
    high = MOON_RADIUS_KM + design.orbit_altitude_km
    a = (low + high) / 2
    insertion_speed = float(np.sqrt(MOON_MU * (2 / low - 1 / a)))
    target = (low, 0.0, insertion_speed)
    law, burn = solve_ascent(design, normal, *target)
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2
    flow = design.thrust_n / (exhaust * 1000)

    def spend(mass, change):
        return float(mass * (1 - np.exp(-change / exhaust)))

    used = flow * burn
    ascent_change = -exhaust * np.log(1 - used / design.mass_kg)
    round_change = _circular_km_s(high) - float(np.sqrt(MOON_MU * (2 / high - 1 / a)))
    turn_change = (
        float(2 * _circular_km_s(high) * np.sin(tilt / 2)) if tilt > np.deg2rad(0.02) else 0.0
    )
    burns = [("Climb", float(ascent_change), float(used))]
    mass = design.mass_kg - used
    for name, change in (("Make it round", round_change), ("Turn the orbit", turn_change)):
        if change > 0:
            burns.append((name, change, spend(mass, change)))
            mass -= burns[-1][2]
    needed = design.mass_kg - mass
    # Burns happen in order for as long as the propellant lasts.
    done = int(np.sum(np.cumsum([kg for _, _, kg in burns]) <= design.propellant_kg))
    rounded = done >= 1 and (round_change <= 0 or done >= 2)
    turned_over = turn_change > 0 and done == len(burns)

    empty = min(burn, design.propellant_kg / flow)
    _, _, _, history = fly(design, normal, law, empty, record=True)
    reached = [design.insertion_altitude_km, design.orbit_altitude_km]
    if done == 0:
        # An engine that stops a little early can still leave the ship in a lower orbit.
        reached, a = _orbit_heights(history[-1][1], history[-1][2])
    outcome = "orbit" if done == len(burns) else "unfinished" if reached[0] > 0 else "falls"
    time, position, velocity, nose, phase = [], [], [], [], []

    def add(name, t, r, v, direction):
        time.append(float(t))
        position.append(r)
        velocity.append(v)
        nose.append(direction)
        phase.append(name)

    for t, r, v, _, aim in history:
        add("rise" if t < design.rise_s - 1e-9 else "climb", t, r, v, aim)
    engine_off = len(time) - 1
    starts = {"rise": 0}
    if "climb" in phase:  # a nearly empty tank runs dry while the ship still rises
        starts["climb"] = phase.index("climb")

    def coast(name, seconds, samples):
        starts[name] = len(time)
        t0, r0, v0 = time[-1], position[-1], velocity[-1]
        grid = np.linspace(0, seconds, samples)
        for t, state in zip(grid, _coast(r0, v0, grid), strict=True):
            add(name, t0 + t, state[:3], state[3:], _unit(state[3:]))

    if outcome == "falls":
        # The engine stops too early: follow the arc until it meets the ground.
        grid = np.arange(0, 7200, 2.0)
        arc = _coast(position[-1], velocity[-1], grid)
        down = np.flatnonzero(np.linalg.norm(arc[:, :3], axis=1) < MOON_RADIUS_KM)
        end = float(grid[down[0]]) if len(down) else float(grid[-1])
        coast("fall", end, 160)
    else:
        coast("coast", np.pi * np.sqrt(a**3 / MOON_MU), 170)
        lap = 2 * np.pi * np.sqrt(high**3 / MOON_MU)
        if rounded:
            velocity[-1] = velocity[-1] / np.linalg.norm(velocity[-1]) * _circular_km_s(high)
            if turned_over:
                # Go on to the next place where both planes cross.
                here = _unit(position[-1])
                cross = _unit(np.cross(normal, wanted))
                angle = np.arctan2(np.cross(here, cross) @ normal, here @ cross) % np.pi
                angle = angle if angle > 0.02 else angle + np.pi
                coast("wait", float(lap * angle / (2 * np.pi)), 120)
                velocity[-1] = _circular_km_s(high) * np.cross(wanted, _unit(position[-1]))
            coast("orbit", lap, 200)
        else:
            coast("orbit", 2 * np.pi * np.sqrt(a**3 / MOON_MU), 200)

    time, position = np.array(time), np.array(position)
    velocity, nose = np.array(velocity), np.array(nose)
    radius = np.linalg.norm(position, axis=1)
    up = position / radius[:, None]
    angle = MOON_ROTATION_RAD_S * time
    longitude = (np.rad2deg(np.arctan2(position[:, 1], position[:, 0]) - angle) + 180) % 360 - 180
    turned = np.deg2rad(design.longitude_deg) + angle
    pad = MOON_RADIUS_KM * site_direction(design.latitude_deg, np.rad2deg(turned))
    climb = np.array([row[1] for row in history])
    heights = np.linalg.norm(climb, axis=1) - MOON_RADIUS_KM
    first = _unit(climb[0])
    downrange = MOON_RADIUS_KM * np.arccos(np.clip(_unit(climb) @ first, -1, 1))
    rates = np.array([row[2] for row in history])
    lift = np.sum(rates * _unit(climb), 1)
    speeds = np.linalg.norm(rates, axis=1)
    aims = np.array([row[4] for row in history])
    masses = np.array([row[3] for row in history])
    if heights[45:].min() < 0:
        raise TransferNotFoundError(
            "This engine is so weak that the ship would sink back to the ground. Use more thrust."
        )
    final_normal = _unit(np.cross(position[-1], velocity[-1]))
    sun, sun_height, earth_height = _sky(epoch, site)
    losses = _losses(history, design)
    result = {
        "outcome": outcome,
        "launch_utc": epoch.utc.isot[:19] + "Z",
        "waited_days": round(waited, 4),
        "azimuth_deg": None if azimuth is None else round(azimuth, 3),
        "thrust_to_weight": round(thrust_to_weight(design), 3),
        "burns": [
            {
                "name": name,
                "delta_v_m_s": round(change * 1000, 2),
                "propellant_kg": round(kg, 2),
                "done": index < done,
            }
            for index, (name, change, kg) in enumerate(burns)
        ],
        "total_delta_v_m_s": round(sum(change for _, change, _ in burns) * 1000, 2),
        "propellant_needed_kg": round(needed, 2),
        "propellant_left_kg": round(design.propellant_kg - needed, 2),
        "burn_s": round(burn, 2),
        "engine_ran_s": round(empty, 2),
        "engine_off_index": engine_off,
        "insertion": {
            "altitude_km": round(float(heights[-1]), 3),
            "speed_m_s": round(float(speeds[-1] * 1000), 2),
            "downrange_km": round(float(downrange[-1]), 2),
            "orbit_km": [round(float(value), 1) for value in reached],
        },
        "losses": {key: round(value, 2) for key, value in losses.items()},
        "tilt_change_deg": round(float(np.rad2deg(tilt)), 3) if turn_change else 0.0,
        "reached": {
            "inclination_deg": round(float(np.rad2deg(np.arccos(final_normal[2]))), 3),
            "lap_min": round(float(2 * np.pi * np.sqrt(high**3 / MOON_MU) / 60), 2),
            "speed_m_s": round(_circular_km_s(high) * 1000, 1),
        },
        "windows_days": [round(value, 4) for value in windows],
        "plane_distance": distance,
        "ascent": {
            "time_s": np.round([row[0] for row in history], 2).tolist(),
            "altitude_km": np.round(heights, 4).tolist(),
            "downrange_km": np.round(downrange, 3).tolist(),
            "horizontal_m_s": np.round(
                np.sqrt(np.maximum(speeds**2 - lift**2, 0)) * 1000, 2
            ).tolist(),
            "vertical_m_s": np.round(lift * 1000, 2).tolist(),
            "tilt_deg": np.round(
                np.rad2deg(np.arccos(np.clip(np.sum(aims * _unit(climb), 1), -1, 1))), 2
            ).tolist(),
            "load_g": np.round(
                design.thrust_n / masses / (STANDARD_GRAVITY_KM_S2 * 1000), 4
            ).tolist(),
            "propellant_kg": np.round(
                np.maximum(design.propellant_kg - (design.mass_kg - masses), 0), 2
            ).tolist(),
        },
        "engine_sweep": _engine_sweep(design, normal, target, (law, burn)),
        "flight": {
            "time_s": np.round(time, 2).tolist(),
            "phase": phase,
            "phase_start": starts,
            "position_km": np.round(position, 4).tolist(),
            "nose": np.round(nose, 5).tolist(),
            "altitude_km": np.round(radius - MOON_RADIUS_KM, 3).tolist(),
            "speed_m_s": np.round(np.linalg.norm(velocity, axis=1) * 1000, 1).tolist(),
            "longitude_deg": np.round(longitude, 3).tolist(),
            "latitude_deg": np.round(np.rad2deg(np.arcsin(up[:, 2])), 3).tolist(),
            "moon_angle_deg": np.round(np.rad2deg(angle), 4).tolist(),
            "site_km": np.round(pad, 3).tolist(),
        },
        "launch_axes": np.round([np.cross(normal, site), normal, site], 8).tolist(),
        "target_orbit_km": np.round(_ring(wanted, high), 2).tolist(),
        "sun_direction": np.round(sun, 5).tolist(),
        "sun_height_deg": round(sun_height, 2),
        "earth_height_deg": round(earth_height, 2),
        "moon_radius_km": MOON_RADIUS_KM,
        "frame": (
            "Moon-centred inertial axes that match the Moon's body-fixed mean-Earth/polar axes at "
            "lift-off: x toward 0° longitude, z along the rotation axis."
        ),
        "notices": [
            "The Moon is a smooth sphere of 1737.4 km with point-mass gravity. Mountains, mascons "
            "and the Earth's pull are left out.",
            "Thrust is constant and the engine starts at once. Later burns are instantaneous.",
            "The steering law is near-optimal, not a proven minimum.",
            "No propellant is set aside for reserves, attitude control or docking.",
            "A waiting ship must also be at the right place on its orbit. The Docking module shows "
            "that part.",
        ],
    }
    return result


def _ring(normal, radius_km, samples=181):
    """Points of a circular orbit with the given normal, in the direction of motion."""
    side = np.cross(normal, [0, 0, 1.0] if abs(normal[2]) < 0.9 else [1.0, 0, 0])
    side = _unit(side)
    angle = np.linspace(0, 2 * np.pi, samples)[:, None]
    return radius_km * (np.cos(angle) * side + np.sin(angle) * np.cross(normal, side))


@lru_cache(maxsize=16)
def _cached(design: AscentDesign) -> dict:
    return _plan(design)


def plan_lunar_ascent(design: AscentDesign | None = None) -> dict:
    """Plan a launch from the Moon. See the module description for phases and limits."""
    return deepcopy(_cached(design or AscentDesign()))
