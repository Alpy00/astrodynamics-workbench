"""Powered descent from a circular lunar orbit to the surface, and the landing site's light.

Model
-----
* Origin and axes: the Moon's centre with inertial axes in the orbit plane. The descent is
  planar: x points to the descent-orbit insertion (DOI) point and y along the orbital
  velocity. Positions are km, velocities km/s, masses kg, thrust N and time SI seconds.
* Gravity: the Moon as a point mass (mu = 4902.800066 km^3/s^2, mean radius 1737.4 km). The
  Moon's rotation (4.6 m/s at the equator), mascons and terrain are left out, so the landing
  site is a fixed point of the inertial plane.
* Phases:
  1. An impulsive DOI burn lowers perilune from the circular orbit to the descent perilune.
  2. A half-revolution coast to perilune, where powered descent initiation (PDI) occurs.
  3. Braking: a closed-loop energy-optimal guidance law with a linear acceleration profile
     (D'Souza 1997), recomputed every guidance step and limited to the engine's throttle range.
     It reaches the terminal gate above the site moving straight down at the touchdown speed.
  4. Terminal descent at constant vertical speed, with thrust equal to the local weight. The
     weight falls as propellant burns. If it falls below the lowest thrust of the engine, the
     engine stays at that lowest thrust and the lander slows down. It then either touches down
     more softly, or stops above the ground and climbs away, which is not a landing. The engine
     burns without pulses, and there is no second, smaller engine.
* Propellant: constant specific impulse; mass flow = thrust / (Isp g0).

Altitude errors: guidance and the terminal phase can use an altitude estimate offset by a
constant bias from the truth, while the motion uses the true altitude. This reproduces the
failure class reported for ispace's HAKUTO-R Mission 1 (2023), where the lander estimated zero
altitude about 5 km above the surface, descended slowly until its propellant ran out and fell.

Site light: Sun and Earth elevation at a selenographic site from Astropy's built-in ephemeris
and the IAU Moon orientation model used by the Sun, Earth and Moon laboratory.
"""

from copy import deepcopy
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from scipy.optimize import brentq

from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU, parse_epoch
from astrodynamics.exceptions import TransferNotFoundError, ValidationError
from astrodynamics.sun_earth_moon import body_to_frame, days, geocentric_state, moon_orientation

MOON_RADIUS_KM = 1737.4
GUIDANCE_STEPS = 400
SEARCH_DURATIONS_S = (240.0, 1500.0)
SEARCH_RANGES_DEG = (2.0, 30.0)
SEARCH_GRID = 30
SEARCH_CANDIDATES = 6
REFINED_GRID = 14
REFINEMENTS = 4
POSITION_TOLERANCE_KM = 0.02
VELOCITY_TOLERANCE_KM_S = 0.0005
BIAS_SWEEP_M = (-5000, -3000, -2000, -1000, -500, -200, -100, -50, 0, 50, 100, 200, 500, 1000)
SITE_SPAN_DAYS = 15.0
SITE_STEP_HOURS = 2.0
TRAJECTORY_SAMPLES = 201


@dataclass(frozen=True)
class LandingDesign:
    """Landing time (UTC, ISO 8601 with a timezone), site, orbits, vehicle and altitude error."""

    landing_utc: str = "2027-04-14T12:00:00Z"
    site_latitude_deg: float = 0.674
    site_longitude_deg: float = 23.473
    orbit_altitude_km: float = 100.0
    perilune_altitude_km: float = 15.0
    gate_altitude_m: float = 100.0
    touchdown_speed_m_s: float = 1.5
    initial_mass_kg: float = 1000.0
    dry_mass_kg: float = 450.0
    max_thrust_n: float = 3000.0
    min_throttle: float = 0.1
    isp_s: float = 320.0
    altitude_bias_m: float = 0.0
    safe_speed_m_s: float = 3.0

    def validate(self):
        values = np.array([getattr(self, name) for name in self.__dataclass_fields__][1:], float)
        if not np.all(np.isfinite(values)):
            raise ValidationError("Landing inputs must be finite numbers.")
        checks = (
            (-90 <= self.site_latitude_deg <= 90, "Site latitude must be between -90 and 90°."),
            (-180 <= self.site_longitude_deg <= 360, "Site longitude must be -180 to 360°."),
            (20 <= self.orbit_altitude_km <= 500, "Orbit altitude must be 20 to 500 km."),
            (
                5 <= self.perilune_altitude_km < self.orbit_altitude_km,
                "Descent perilune must be at least 5 km and below the orbit altitude.",
            ),
            (10 <= self.gate_altitude_m <= 2000, "Terminal gate must be 10 to 2000 m high."),
            (0.3 <= self.touchdown_speed_m_s <= 5, "Touchdown speed must be 0.3 to 5 m/s."),
            (50 <= self.initial_mass_kg <= 50_000, "Initial mass must be 50 to 50000 kg."),
            (
                0 < self.dry_mass_kg < self.initial_mass_kg,
                "Dry mass must be positive and below the initial mass.",
            ),
            (100 <= self.max_thrust_n <= 200_000, "Maximum thrust must be 100 to 200000 N."),
            (0 <= self.min_throttle <= 0.9, "Minimum throttle must be 0 to 0.9."),
            (150 <= self.isp_s <= 460, "Specific impulse must be 150 to 460 s."),
            (-6000 <= self.altitude_bias_m <= 2000, "Altitude error must be -6000 to 2000 m."),
            (0.5 <= self.safe_speed_m_s <= 10, "Safe touchdown speed must be 0.5 to 10 m/s."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        weight = self.initial_mass_kg * MOON_MU / MOON_RADIUS_KM**2 * 1000
        if self.max_thrust_n < 1.2 * weight:
            raise ValidationError(
                f"Maximum thrust must exceed 1.2 times the lunar weight ({1.2 * weight:.0f} N)."
            )
        return parse_epoch(self.landing_utc)


def surface_gravity_km_s2(radius_km=MOON_RADIUS_KM):
    """Point-mass gravitational acceleration magnitude (km/s^2) at ``radius_km``."""
    return MOON_MU / radius_km**2


def descent_orbit(design: LandingDesign):
    """DOI burn (km/s) and coast time (s) from the circular orbit to the descent perilune.

    Two-body Hohmann half: the burn at the circular radius makes it the apolune.
    """
    r0 = MOON_RADIUS_KM + design.orbit_altitude_km
    rp = MOON_RADIUS_KM + design.perilune_altitude_km
    a = (r0 + rp) / 2
    circular = np.sqrt(MOON_MU / r0)
    apolune = np.sqrt(MOON_MU * (2 / r0 - 1 / a))
    perilune = np.sqrt(MOON_MU * (2 / rp - 1 / a))
    return circular - apolune, np.pi * np.sqrt(a**3 / MOON_MU), perilune


def guidance_acceleration(position, velocity, target_position, target_velocity, time_to_go):
    """Total acceleration (km/s^2) of the energy-optimal linear-acceleration profile.

    a(τ) = c0 + c1 τ reaches the target position and velocity after ``time_to_go`` seconds:
    c0 = 6 (r_f - r - v t_go) / t_go² - 2 (v_f - v) / t_go. Arrays broadcast over rows.
    """
    t = np.asarray(time_to_go, dtype=float)[..., None]
    return (
        6 * (target_position - position - velocity * t) / t**2
        - 2 * (target_velocity - velocity) / t
    )


def _braking(design, start, durations, ranges, bias_km=0.0, record=False):
    """Fly the braking phase for arrays of durations (s) and downrange angles (rad).

    Fixed-step RK4 with the thrust held over each guidance step. Guidance sees the radius
    raised by ``bias_km``; the motion uses the true radius. Returns final states and flags.
    """
    durations = np.asarray(durations, dtype=float)
    n = len(durations)
    bias = np.broadcast_to(np.asarray(bias_km, dtype=float), (n,))
    r = np.repeat(start[None, :2], n, axis=0)
    v = np.repeat(start[None, 2:], n, axis=0)
    m = np.full(n, design.initial_mass_kg - _doi_propellant(design))
    gate = MOON_RADIUS_KM + design.gate_altitude_m / 1000
    angle = np.asarray(ranges, dtype=float)
    up = np.column_stack((np.cos(angle), np.sin(angle)))
    target_r = gate * up
    target_v = -design.touchdown_speed_m_s / 1000 * up
    flow = 1 / (design.isp_s * STANDARD_GRAVITY_KM_S2 * 1000)  # kg/s per newton
    high, low = design.max_thrust_n, design.max_thrust_n * design.min_throttle
    dt = durations / GUIDANCE_STEPS
    impacted = np.zeros(n, dtype=bool)
    impact_speed = np.full(n, np.nan)
    impact_time = np.full(n, np.nan)
    history = []

    def derivative(r, v, m, force):
        radius = np.linalg.norm(r, axis=1, keepdims=True)
        thrust = np.where(m[:, None] > design.dry_mass_kg, force / m[:, None] / 1000, 0.0)
        return v, -MOON_MU * r / radius**3 + thrust, -np.linalg.norm(force, axis=1) * flow

    for step in range(GUIDANCE_STEPS):
        radius = np.linalg.norm(r, axis=1)
        sensed = r * ((radius + bias) / radius)[:, None]
        go = durations - step * dt
        total = guidance_acceleration(sensed, v, target_r, target_v, go)
        thrust_acc = total + MOON_MU * r / radius[:, None] ** 3
        size = np.linalg.norm(thrust_acc, axis=1)
        force = np.clip(size * 1000 * m, low, high)
        direction = thrust_acc / np.maximum(size, 1e-15)[:, None]
        force_vec = np.where(m[:, None] > design.dry_mass_kg, direction * force[:, None], 0.0)
        force_vec[impacted] = 0.0
        if record:
            history.append((step * dt[0], r[0].copy(), v[0].copy(), m[0], force[0], direction[0]))
        h = dt[:, None]
        k1 = derivative(r, v, m, force_vec)
        k2 = derivative(r + h / 2 * k1[0], v + h / 2 * k1[1], m + dt / 2 * k1[2], force_vec)
        k3 = derivative(r + h / 2 * k2[0], v + h / 2 * k2[1], m + dt / 2 * k2[2], force_vec)
        k4 = derivative(r + h * k3[0], v + h * k3[1], m + dt * k3[2], force_vec)
        moving = ~impacted
        r_next = r + h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
        v_next = v + h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
        m_next = np.maximum(m + dt / 6 * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]), 0.0)
        r[moving], v[moving], m[moving] = r_next[moving], v_next[moving], m_next[moving]
        below = moving & (np.linalg.norm(r, axis=1) < MOON_RADIUS_KM)
        impact_speed[below] = np.linalg.norm(v[below], axis=1)
        impact_time[below] = (step + 1) * dt[below]
        impacted |= below
    if record:
        history.append((durations[0], r[0].copy(), v[0].copy(), m[0], 0.0, history[-1][5]))
    error_r = np.linalg.norm(r - target_r, axis=1)
    error_v = np.linalg.norm(v - target_v, axis=1)
    return {
        "r": r,
        "v": v,
        "m": m,
        "position_error_km": error_r,
        "velocity_error_km_s": error_v,
        "impacted": impacted,
        "impact_speed_km_s": impact_speed,
        "impact_time_s": impact_time,
        "history": history,
    }


def _doi_propellant(design):
    burn, _, _ = descent_orbit(design)
    return design.initial_mass_kg * (1 - np.exp(-burn / (design.isp_s * STANDARD_GRAVITY_KM_S2)))


def _pdi_state(design):
    """Planar state at PDI: perilune of the descent orbit, which lies opposite the DOI point."""
    _, _, perilune_speed = descent_orbit(design)
    rp = MOON_RADIUS_KM + design.perilune_altitude_km
    return np.array([-rp, 0.0, 0.0, -perilune_speed])


def _search(design):
    """Cheapest (duration, range) whose braking reaches the gate within tolerance.

    The cost has several shallow dips along the throttle limits. A coarse grid finds the
    candidates, each is refined on its own and the lightest use of propellant wins.
    """
    start = _pdi_state(design)
    # Ranges are measured from PDI in the direction of motion (counter-clockwise about +z).
    (low_t, high_t), (low_a, high_a) = SEARCH_DURATIONS_S, np.deg2rad(SEARCH_RANGES_DEG)

    def best_on(boxes, count):
        """Best (duration, range, mass) on a ``count`` by ``count`` grid in every box."""
        grids = [
            np.meshgrid(np.linspace(t0, t1, count), np.linspace(a0, a1, count))
            for t0, t1, a0, a1 in boxes
        ]
        durations = np.concatenate([t.ravel() for t, _ in grids])
        ranges = np.concatenate([a.ravel() for _, a in grids])
        flown = _braking(design, start, durations, np.pi + ranges)
        ok = (
            (flown["position_error_km"] < POSITION_TOLERANCE_KM)
            & (flown["velocity_error_km_s"] < VELOCITY_TOLERANCE_KM_S)
            & ~flown["impacted"]
            & (flown["m"] > design.dry_mass_kg)
        )
        return durations, ranges, np.where(ok, flown["m"], -np.inf)

    durations, ranges, mass = best_on([(low_t, high_t, low_a, high_a)], SEARCH_GRID)
    step_t, step_a = (high_t - low_t) / SEARCH_GRID, (high_a - low_a) / SEARCH_GRID
    candidates = []
    for index in np.argsort(-mass):
        if not np.isfinite(mass[index]) or len(candidates) == SEARCH_CANDIDATES:
            break
        here = (durations[index], ranges[index], mass[index])
        if all(
            abs(here[0] - t) > 1.5 * step_t or abs(here[1] - a) > 1.5 * step_a
            for t, a, _ in candidates
        ):
            candidates.append(here)
    if not candidates:
        raise TransferNotFoundError(
            "No braking trajectory reaches the gate within the thrust limits. Raise the maximum "
            "thrust, lower the minimum throttle or start from a lower perilune."
        )
    for _ in range(REFINEMENTS):
        boxes = [
            (max(30.0, t - 2 * step_t), t + 2 * step_t, max(1e-3, a - 2 * step_a), a + 2 * step_a)
            for t, a, _ in candidates
        ]
        durations, ranges, mass = best_on(boxes, REFINED_GRID)
        for k, old in enumerate(candidates):
            part = slice(k * REFINED_GRID**2, (k + 1) * REFINED_GRID**2)
            top = part.start + int(np.argmax(mass[part]))
            if mass[top] > old[2]:
                candidates[k] = (durations[top], ranges[top], mass[top])
        step_t, step_a = 4 * step_t / REFINED_GRID, 4 * step_a / REFINED_GRID
    return max(candidates, key=lambda item: item[2])


def _terminal(design, mass_kg, true_altitude_m):
    """Constant-speed vertical descent below the gate (analytic, uniform surface gravity).

    The lander descends at the touchdown speed until it touches down. If its propellant runs
    out first, it falls freely. If it gets lighter than the lowest thrust, ``_lowest_thrust``
    takes over. Returns touchdown speed (m/s), Δv (m/s), propellant (kg), time (s) and the outcome.
    """
    g = surface_gravity_km_s2() * 1000
    speed = design.touchdown_speed_m_s
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2 * 1000
    lightest = max(design.dry_mass_kg, design.min_throttle * design.max_thrust_n / g)
    hover_s = max(0.0, exhaust / g * np.log(mass_kg / lightest))
    needed_s = max(true_altitude_m, 0.0) / speed
    if needed_s <= hover_s:
        used = mass_kg * (1 - np.exp(-g * needed_s / exhaust))
        return speed, g * needed_s, used, needed_s, "landed"
    drop = true_altitude_m - speed * hover_s
    if lightest > design.dry_mass_kg and mass_kg > design.dry_mass_kg:
        mass = min(mass_kg, lightest)
        touch, dv, used, seconds, outcome = _lowest_thrust(design, mass, drop)
        return touch, g * hover_s + dv, mass_kg - mass + used, hover_s + seconds, outcome
    impact = np.sqrt(speed**2 + 2 * g * drop)
    fall_s = (impact - speed) / g
    return impact, g * hover_s, mass_kg - design.dry_mass_kg, hover_s + fall_s, "propellant"


def _lowest_thrust(design, mass_kg, altitude_m):
    """The rest of the descent with the engine at its lowest thrust T, which exceeds the weight.

    Downward speed and altitude with u = exhaust speed, m = m0 - T t / u and L = ln(m0 / m):
    v = v0 + g t - u L, h = h0 - v0 t - g t^2 / 2 + u (t - m u L / T). The speed only falls. Returns
    the same as ``_terminal``. ``too-strong``: the lander stopped above the ground, climbed until
    its propellant ran out and fell.
    """
    g = surface_gravity_km_s2() * 1000
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2 * 1000
    flow = design.min_throttle * design.max_thrust_n / exhaust
    empty_s = (mass_kg - design.dry_mass_kg) / flow

    def speed(t):
        return design.touchdown_speed_m_s + g * t - exhaust * np.log(mass_kg / (mass_kg - flow * t))

    def altitude(t):
        mass = mass_kg - flow * t
        gained = exhaust * (t - mass / flow * np.log(mass_kg / mass))
        return altitude_m - design.touchdown_speed_m_s * t - g * t**2 / 2 + gained

    stops = speed(empty_s) < 0
    lowest_s = brentq(speed, 0.0, empty_s) if stops else empty_s
    if altitude(lowest_s) <= 0:
        t = brentq(altitude, 0.0, lowest_s)
        used = flow * t
        return speed(t), exhaust * np.log(mass_kg / (mass_kg - used)), used, t, "landed"
    impact = np.sqrt(speed(empty_s) ** 2 + 2 * g * altitude(empty_s))
    return (
        impact,
        exhaust * np.log(mass_kg / design.dry_mass_kg),
        mass_kg - design.dry_mass_kg,
        empty_s + (impact - speed(empty_s)) / g,
        "too-strong" if stops else "propellant",
    )


def _outcome(design, braking, bias_m):
    """Touchdown speed (m/s), outcome and propellant left (kg) for one biased braking run.

    Outcomes: ``landed``, ``landed-early`` (touched down above the sensed surface),
    ``propellant`` (fell after the propellant ran out), ``too-strong`` (could not throttle down
    enough to descend) and ``impact`` (hit during braking).
    """
    if braking["impacted"]:
        speed = float(braking["impact_speed_km_s"] * 1000)
        outcome = "landed-early" if speed <= design.safe_speed_m_s else "impact"
        return speed, outcome, float(braking["m"] - design.dry_mass_kg)
    true_gate_m = (np.linalg.norm(braking["r"]) - MOON_RADIUS_KM) * 1000
    # Guidance stops at the sensed gate; the terminal descent continues until true touchdown.
    speed, _, used, _, outcome = _terminal(design, braking["m"], true_gate_m)
    if outcome == "landed" and bias_m > 0:
        outcome = "landed-early"
    return float(speed), outcome, float(braking["m"] - used - design.dry_mass_kg)


def site_light(epoch, latitude_deg, longitude_deg, span_days=SITE_SPAN_DAYS):
    """Sun and Earth elevation (degrees) at a lunar surface site around ``epoch``.

    The site is on the mean sphere (1737.4 km) in the IAU mean-Earth/polar-axis frame,
    longitude east-positive. Elevations are geometric, for the body centres, without
    terrain or refraction. Returns hours from ``epoch``, Sun and Earth elevations.
    """
    hours = np.arange(-span_days * 24, span_days * 24 + 1e-9, SITE_STEP_HOURS)
    times = epoch + days(hours / 24)
    moon, sun = geocentric_state(times)
    pole, spin = moon_orientation(times)
    lat, lon = np.deg2rad(latitude_deg), np.deg2rad(longitude_deg)
    local = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
    up = body_to_frame(pole, spin) @ local
    site = moon + MOON_RADIUS_KM * up

    def elevation(target):
        direction = target - site
        direction /= np.linalg.norm(direction, axis=1, keepdims=True)
        return np.rad2deg(np.arcsin(np.clip(np.sum(up * direction, axis=1), -1, 1)))

    return hours, elevation(sun), elevation(np.zeros(3))


def _crossings(hours, values, rising):
    """Times (h) where ``values`` crosses zero upward (rising) or downward."""
    sign = np.sign(values)
    found = []
    for i in range(len(values) - 1):
        if sign[i] != sign[i + 1] and (values[i + 1] > values[i]) == rising:
            found.append(
                hours[i] - values[i] * (hours[i + 1] - hours[i]) / (values[i + 1] - values[i])
            )
    return found


def _round(values, digits):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _plan(design: LandingDesign):
    epoch = design.validate()
    doi, coast_s, perilune_speed = descent_orbit(design)
    duration, angle, _ = _search(design)
    start = _pdi_state(design)
    nominal = _braking(design, start, [duration], [np.pi + angle], record=True)
    history = nominal["history"]
    m_pdi = design.initial_mass_kg - _doi_propellant(design)
    m_gate = float(nominal["m"][0])
    exhaust = design.isp_s * STANDARD_GRAVITY_KM_S2
    braking_dv = exhaust * np.log(m_pdi / m_gate)
    touch, terminal_dv, terminal_prop, terminal_s, outcome = _terminal(
        design, m_gate, design.gate_altitude_m
    )
    if outcome == "too-strong":
        gravity = surface_gravity_km_s2() * 1000
        raise TransferNotFoundError(
            f"The engine cannot throttle down enough to land. Its lowest thrust is "
            f"{design.min_throttle * design.max_thrust_n:,.0f} N, but at the terminal gate the "
            f"lander weighs only {m_gate * gravity:,.0f} N on the Moon. It would stop above the "
            "ground and climb. Lower the minimum throttle or choose a smaller engine."
        )
    if outcome != "landed":
        raise TransferNotFoundError(
            "The propellant runs out during the terminal descent. Load more propellant or lower "
            "the terminal gate."
        )
    final_mass = m_gate - terminal_prop
    times = np.array([row[0] for row in history])
    position = np.array([row[1] for row in history])
    velocity = np.array([row[2] for row in history])
    mass = np.array([row[3] for row in history])
    force = np.array([row[4] for row in history])
    direction = np.array([row[5] for row in history])
    radius = np.linalg.norm(position, axis=1)
    up = position / radius[:, None]
    east = np.column_stack((-up[:, 1], up[:, 0]))  # local horizontal, direction of motion
    downrange = MOON_RADIUS_KM * np.unwrap(np.arctan2(position[:, 1], position[:, 0]))
    downrange -= downrange[0]
    pick = np.unique(np.linspace(0, len(times) - 1, TRAJECTORY_SAMPLES).round().astype(int))
    pitch = np.rad2deg(np.arctan2(np.sum(direction * east, axis=1), np.sum(direction * up, axis=1)))
    # Orbit and coast for the scene: circular orbit, then the descent ellipse to PDI.
    r0 = MOON_RADIUS_KM + design.orbit_altitude_km
    rp = MOON_RADIUS_KM + design.perilune_altitude_km
    a, e = (r0 + rp) / 2, (r0 - rp) / (r0 + rp)
    theta = np.linspace(0, np.pi, 91)
    coast_r = a * (1 - e**2) / (1 - e * np.cos(theta))
    ring = np.linspace(0, 2 * np.pi, 121)
    biases = np.array(sorted({*BIAS_SWEEP_M, round(design.altitude_bias_m)}), dtype=float)
    sweep = _braking(
        design,
        start,
        np.full(len(biases), duration),
        np.full(len(biases), np.pi + angle),
        bias_km=biases / 1000,
    )
    rows = []
    for i, bias in enumerate(biases):
        single = {key: value[i] for key, value in sweep.items() if key != "history"}
        speed, result, left = _outcome(design, single, bias)
        rows.append(
            {
                "bias_m": float(bias),
                "touchdown_speed_m_s": round(speed, 2),
                "outcome": result,
                "propellant_left_kg": round(max(left, 0.0), 1),
                "safe": bool(speed <= design.safe_speed_m_s),
            }
        )
    chosen = next(row for row in rows if row["bias_m"] == round(design.altitude_bias_m))
    hours, sun_el, earth_el = site_light(epoch, design.site_latitude_deg, design.site_longitude_deg)
    sunsets = [h for h in _crossings(hours, sun_el, rising=False) if h > 0]
    sunrises = [h for h in _crossings(hours, sun_el, rising=True) if h < 0]
    centre = len(hours) // 2
    propellant = {
        "doi_kg": round(_doi_propellant(design), 2),
        "braking_kg": round(m_pdi - m_gate, 2),
        "terminal_kg": round(terminal_prop, 2),
    }
    total_prop = sum(propellant.values())
    return {
        "doi": {"delta_v_m_s": round(doi * 1000, 2), "coast_min": round(coast_s / 60, 2)},
        "pdi": {
            "altitude_km": design.perilune_altitude_km,
            "speed_m_s": round(perilune_speed * 1000, 1),
            "mass_kg": round(m_pdi, 2),
        },
        "braking": {
            "delta_v_m_s": round(braking_dv * 1000, 1),
            "duration_s": round(duration, 1),
            "downrange_km": round(MOON_RADIUS_KM * angle, 1),
            "gate_mass_kg": round(m_gate, 2),
            "max_throttle": round(float(force.max() / design.max_thrust_n), 3),
            "gate_error_m": round(float(nominal["position_error_km"][0] * 1000), 2),
            "gate_speed_error_m_s": round(float(nominal["velocity_error_km_s"][0] * 1000), 3),
        },
        "terminal": {
            "delta_v_m_s": round(terminal_dv, 1),
            "duration_s": round(terminal_s, 1),
            "touchdown_speed_m_s": round(touch, 2),
        },
        "total_delta_v_m_s": round((doi + braking_dv) * 1000 + terminal_dv, 1),
        "propellant": {**propellant, "total_kg": round(total_prop, 2)},
        "final_mass_kg": round(final_mass, 2),
        "propellant_margin_kg": round(final_mass - design.dry_mass_kg, 2),
        "descent": {
            "time_s": _round(times[pick], 2),
            "altitude_km": _round(radius[pick] - MOON_RADIUS_KM, 4),
            "downrange_km": _round(downrange[pick], 3),
            "horizontal_speed_m_s": _round(np.sum(velocity * east, axis=1)[pick] * 1000, 2),
            "vertical_speed_m_s": _round(np.sum(velocity * up, axis=1)[pick] * 1000, 2),
            "throttle": _round(force[pick] / design.max_thrust_n, 4),
            "pitch_deg": _round(pitch[pick], 2),
            "mass_kg": _round(mass[pick], 2),
            "position_km": _round(np.column_stack((position[pick], np.zeros(len(pick)))), 2),
        },
        "scene": {
            "orbit_km": _round(
                np.column_stack((r0 * np.cos(ring), r0 * np.sin(ring), 0 * ring)), 1
            ),
            "coast_km": _round(
                np.column_stack((coast_r * np.cos(theta), coast_r * np.sin(theta), 0 * theta)), 1
            ),
        },
        "altitude_error": {
            "chosen": chosen,
            "sweep": rows,
            "safe_speed_m_s": design.safe_speed_m_s,
        },
        "site": {
            "hours": _round(hours, 2),
            "sun_elevation_deg": _round(sun_el, 3),
            "earth_elevation_deg": _round(earth_el, 3),
            "sun_at_landing_deg": round(float(sun_el[centre]), 2),
            "earth_at_landing_deg": round(float(earth_el[centre]), 2),
            "hours_to_sunset": round(sunsets[0], 1) if sunsets else None,
            "hours_since_sunrise": round(-sunrises[-1], 1) if sunrises else None,
        },
        "moon_radius_km": MOON_RADIUS_KM,
        "landing_utc": epoch.isot[:16] + "Z",
    }


@lru_cache(maxsize=16)
def _cached(design: LandingDesign):
    return _plan(design)


def plan_lunar_landing(design: LandingDesign | None = None) -> dict:
    """Plan DOI, coast, braking and terminal descent, the altitude-error study and site light."""
    result = deepcopy(_cached(design or LandingDesign()))
    result["frame"] = (
        "Moon-centred inertial axes in the descent plane; km, km/s, kg, N and SI seconds. Site "
        "light uses the IAU mean-Earth/polar-axis frame and Astropy's built-in ephemeris."
    )
    result["notices"] = [
        "The Moon is a uniform sphere: mascons, terrain and the Moon's rotation are left out.",
        "DOI is impulsive. Braking uses closed-loop energy-optimal guidance with a "
        f"{GUIDANCE_STEPS}-step fixed RK4 integration; the terminal descent is analytic.",
        "The engine burns steadily and never below its minimum throttle. A lander that weighs less "
        "than this lowest thrust cannot keep its speed: it slows down, or stops and climbs.",
        "The altitude error is constant. Real landers also correct their estimate with radar or "
        "laser altimeters; HAKUTO-R Mission 1 rejected those readings as faulty.",
        "Elevations are for the centres of the Sun and Earth over a smooth sphere; local terrain "
        "can hide both.",
    ]
    return result
