"""Conjunction assessment and collision-avoidance manoeuvre planning in Earth orbit.

Model
-----
* Origin and axes: Earth's centre with inertial axes fixed at the screening epoch (the user's
  frame). Positions are km, velocities km/s and time SI seconds after the screening epoch.
* Motion: two-body Kepler flow (universal variables) for both objects and for the state
  transition matrix. Over a 1-3 day screening window J2 and drag move both objects by
  kilometres; operational screening uses a full force model and tracking data, so this
  laboratory studies the geometry and statistics of one encounter, not real objects.
* Encounter: a constructed close approach. Both objects fly circular orbits whose planes
  cross; at the time of closest approach (TCA) both sit at the crossing line and the second
  object is displaced by a chosen miss vector perpendicular to the relative velocity.
* Uncertainty: independent zero-mean Gaussian position errors, given as 1-sigma values in
  each object's radial, along-track and cross-track (RTN) axes at TCA, as in a Conjunction
  Data Message. Velocity uncertainty is neglected in the short-encounter approximation.
* Probability of collision (Pc): the combined position covariance projected into the
  encounter plane (perpendicular to the relative velocity) and integrated over a disc with
  the combined hard-body radius (Foster and Estes 1992). Chan's series (Chan 1997) is
  reported as a check.
* Avoidance: one impulsive burn of the primary, along-track or radial, a chosen time before
  TCA. The linear transition matrix sizes it; the exact Kepler flow checks it.
"""

from copy import deepcopy
from dataclasses import dataclass
from functools import lru_cache
from math import factorial

import numpy as np
from astropy.time import TimeDelta
from scipy.optimize import brentq
from scipy.special import ndtr

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.kepler import propagate_universal, transition_matrices

STRIP_NODES = 32
SCREEN_STEP_S = 10.0
SCREEN_LIMIT_KM = 25.0
LEAD_HOURS = np.linspace(0.25, 36.0, 72)
DELTA_V_GRID_M_S = np.geomspace(1e-4, 2.0, 81)
BISECTIONS = 30
LISTED_APPROACH_KM = 5.0
SCALES = np.geomspace(0.05, 20.0, 121)
AFTER_BURN_WINDOW_S = 600.0  # a burn of up to 2 m/s moves the encounter by minutes at most
APPROACH_WINDOW_S = 600.0
SCENE_MINUTES = 100.0


@dataclass(frozen=True)
class ConjunctionDesign:
    """Screening epoch (UTC), encounter geometry, RTN 1-sigma errors (m) and the manoeuvre."""

    epoch_utc: str = "2027-03-01T00:00:00Z"
    hours_to_tca: float = 30.0
    altitude_km: float = 550.0
    primary_inclination_deg: float = 53.0
    primary_raan_deg: float = 0.0
    secondary_inclination_deg: float = 97.6
    secondary_raan_deg: float = 40.0
    miss_radial_m: float = 60.0
    miss_cross_m: float = 120.0
    primary_sigma_m: tuple[float, float, float] = (10.0, 80.0, 8.0)
    secondary_sigma_m: tuple[float, float, float] = (40.0, 400.0, 30.0)
    hard_body_radius_m: float = 15.0
    pc_threshold: float = 1e-4
    lead_hours: float = 12.0
    burn_direction: str = "along-track"

    def validate(self):
        values = np.r_[
            self.hours_to_tca,
            self.altitude_km,
            self.primary_inclination_deg,
            self.primary_raan_deg,
            self.secondary_inclination_deg,
            self.secondary_raan_deg,
            self.miss_radial_m,
            self.miss_cross_m,
            self.primary_sigma_m,
            self.secondary_sigma_m,
            self.hard_body_radius_m,
            self.pc_threshold,
            self.lead_hours,
        ]
        if len(values) != 17 or not np.all(np.isfinite(values)):
            raise ValidationError("Conjunction inputs must be finite numbers and three-vectors.")
        checks = (
            (2 <= self.hours_to_tca <= 72, "Time to closest approach must be 2 to 72 hours."),
            (200 <= self.altitude_km <= 2000, "Altitude must be 200 to 2000 km."),
            (
                0 <= self.primary_inclination_deg <= 180
                and 0 <= self.secondary_inclination_deg <= 180,
                "Inclinations must be 0 to 180°.",
            ),
            (
                abs(self.miss_radial_m) <= 5000 and abs(self.miss_cross_m) <= 5000,
                "Miss components must be within 5000 m.",
            ),
            (
                min(self.primary_sigma_m) > 0 and min(self.secondary_sigma_m) > 0,
                "Position uncertainties must be positive.",
            ),
            (
                max(*self.primary_sigma_m, *self.secondary_sigma_m) <= 20_000,
                "Position uncertainties must not exceed 20 km.",
            ),
            (0.1 <= self.hard_body_radius_m <= 100, "Hard-body radius must be 0.1 to 100 m."),
            (1e-8 <= self.pc_threshold <= 1e-2, "Pc threshold must be 1e-8 to 1e-2."),
            (
                0.1 <= self.lead_hours < self.hours_to_tca,
                "The burn must be at least 0.1 h before TCA and after the screening epoch.",
            ),
            (
                self.burn_direction in ("along-track", "radial"),
                "Burn direction must be along-track or radial.",
            ),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        h1, h2 = (
            _normal(self.primary_inclination_deg, self.primary_raan_deg),
            _normal(self.secondary_inclination_deg, self.secondary_raan_deg),
        )
        if np.linalg.norm(np.cross(h1, h2)) < np.sin(np.deg2rad(2)):
            raise ValidationError("The orbit planes must differ by at least 2°.")
        return parse_epoch(self.epoch_utc)


def _normal(inclination_deg, raan_deg):
    i, node = np.deg2rad(inclination_deg), np.deg2rad(raan_deg)
    return np.array([np.sin(node) * np.sin(i), -np.cos(node) * np.sin(i), np.cos(i)])


def rtn_basis(state):
    """Rows: radial, along-track (in-plane, toward motion) and orbit-normal unit vectors."""
    r, v = np.asarray(state[:3]), np.asarray(state[3:])
    radial = r / np.linalg.norm(r)
    normal = np.cross(r, v)
    normal /= np.linalg.norm(normal)
    return np.vstack((radial, np.cross(normal, radial), normal))


def encounter_states(design: ConjunctionDesign):
    """Primary and secondary states (km, km/s) at TCA, built from the encounter geometry."""
    radius = EARTH_RADIUS + design.altitude_km
    speed = np.sqrt(EARTH_MU / radius)
    h1 = _normal(design.primary_inclination_deg, design.primary_raan_deg)
    h2 = _normal(design.secondary_inclination_deg, design.secondary_raan_deg)
    line = np.cross(h1, h2)
    line /= np.linalg.norm(line)
    primary = np.r_[radius * line, speed * np.cross(h1, line)]
    secondary = np.r_[radius * line, speed * np.cross(h2, line)]
    relative = secondary[3:] - primary[3:]
    cross = np.cross(relative / np.linalg.norm(relative), line)
    secondary[:3] += (design.miss_radial_m * line + design.miss_cross_m * cross) / 1000
    return primary, secondary


def encounter_frame(relative_position, relative_velocity):
    """Rows: x along the miss vector, y completing the plane, z along the relative velocity."""
    z = relative_velocity / np.linalg.norm(relative_velocity)
    miss = relative_position - np.dot(relative_position, z) * z
    if np.linalg.norm(miss) < 1e-12:
        miss = np.cross(z, [0.0, 0.0, 1.0]) if abs(z[2]) < 0.9 else np.cross(z, [1.0, 0.0, 0.0])
    x = miss / np.linalg.norm(miss)
    return np.vstack((x, np.cross(z, x), z))


def covariance_eci(state, sigma_m):
    """Position covariance (km²) in inertial axes from RTN 1-sigma values in metres."""
    basis = rtn_basis(state)
    return basis.T @ np.diag((np.asarray(sigma_m) / 1000) ** 2) @ basis


def collision_probability(miss, covariance, radius):
    """Foster Pc: a 2-D Gaussian centred on ``miss`` integrated over a disc of ``radius``.

    ``miss`` is (..., 2) and ``covariance`` (2, 2), in one length unit with ``radius``.
    The disc is cut into strips across the long axis of the covariance. The normal
    distribution function gives the share inside each strip exactly, and Gauss-Legendre adds
    the strips up. The sum is split where the integrand changes quickly, so the result stays
    correct when the errors are much smaller than the disc.
    """
    miss = np.asarray(miss, dtype=float)
    values, axes = np.linalg.eigh(covariance)
    short, long = np.sqrt(values)
    local = np.abs(miss.reshape(-1, 2) @ axes)  # the disc is symmetric, so signs do not matter
    y, x = local[:, 0], local[:, 1]
    # Strips lie at radius·sin(angle) and have the half length radius·cos(angle).
    low = np.arcsin(np.clip((np.minimum(x, radius) - 10 * long) / radius, -1, 1))
    high = np.arcsin(np.clip((x + 10 * long) / radius, -1, 1))
    edges = [np.arccos(np.clip((y + k * short) / radius, 0, 1)) for k in (-8, 0, 8)]
    centre = np.arcsin(np.clip(x / radius, -1, 1))
    cuts = np.stack([low, high, centre, *edges, *(-edge for edge in edges)], axis=1)
    cuts = np.sort(np.clip(cuts, low[:, None], high[:, None]), axis=1)
    nodes, weights = np.polynomial.legendre.leggauss(STRIP_NODES)
    half = np.diff(cuts, axis=1)[:, :, None] / 2
    angle = cuts[:, :-1, None] + half * (nodes + 1)
    reach = radius * np.cos(angle)
    offset = (radius * np.sin(angle) - x[:, None, None]) / long
    y = y[:, None, None]
    inside = ndtr((reach - y) / short) - ndtr((-reach - y) / short)
    strips = np.exp(-(offset**2) / 2) / (np.sqrt(2 * np.pi) * long) * inside * reach
    total = np.sum(strips * half * weights, axis=(1, 2))
    return np.minimum(total, 1.0).reshape(miss.shape[:-1])


def dilution_curve(miss, covariance, radius):
    """Pc (and its highest value) when every position error is ``k`` times the stated one.

    The range 0.05 to 20 is widened when the highest value lies outside it.
    """
    low, high = SCALES[0], SCALES[-1]
    distance = float(np.sqrt(miss @ np.linalg.solve(covariance, miss)))  # in sigmas
    worst = np.sqrt(np.linalg.eigvalsh(covariance)[-1])
    if np.linalg.norm(miss) < radius:
        low = min(low, max((radius - np.linalg.norm(miss)) / (8 * worst), 1e-5))
    else:
        low, high = min(low, distance / 5), max(high, 3 * distance)
    ratio = np.log(SCALES[-1] / SCALES[0]) / (len(SCALES) - 1)
    scales = np.geomspace(low, high, round(float(np.log(high / low) / ratio)) + 1)
    # Each k has its own covariance. Scaling the lengths by 1/k instead gives the same value.
    pc = np.array([float(collision_probability(miss / k, covariance, radius / k)) for k in scales])
    return scales, pc


def chan_probability(miss, covariance, radius, terms=40):
    """Chan's series Pc for the same encounter (equal-area isotropic approximation)."""
    values, vectors = np.linalg.eigh(covariance)
    local = vectors.T @ np.asarray(miss, dtype=float)
    sx, sy = np.sqrt(values)
    u = radius**2 / (sx * sy)
    v = (local[0] / sx) ** 2 + (local[1] / sy) ** 2
    total = 0.0
    for m in range(terms):
        inner = sum(u**k / (2**k * factorial(k)) for k in range(m + 1))
        total += v**m / (2**m * factorial(m)) * (1 - np.exp(-u / 2) * inner)
    return float(np.exp(-v / 2) * total)


def required_delta_v(miss, gains, covariance, radius, threshold):
    """Smallest |Δv| (m/s) along each gain line (km per m/s) that brings Pc to ``threshold``.

    Each sign is bracketed on a geometric grid up to 2 m/s, then bisected. NaN if no Δv
    within 2 m/s is enough. Pc falls monotonically once the miss leaves the covariance core.
    """
    n = len(gains)
    if collision_probability(miss, covariance, radius) <= threshold:
        return np.zeros(n)
    best = np.full(n, np.nan)
    grid = DELTA_V_GRID_M_S
    for sign in (1.0, -1.0):
        shifted = miss + sign * grid[None, :, None] * gains[:, None, :]
        pcs = collision_probability(shifted.reshape(-1, 2), covariance, radius).reshape(n, -1)
        ok = pcs <= threshold
        found = ok.any(axis=1)
        k = np.argmax(ok, axis=1)
        low = np.where(k > 0, grid[np.maximum(k - 1, 0)], 0.0)
        high = grid[k]
        for _ in range(BISECTIONS):
            middle = (low + high) / 2
            pc = collision_probability(miss + sign * middle[:, None] * gains, covariance, radius)
            passed = pc <= threshold
            high = np.where(passed, middle, high)
            low = np.where(passed, low, middle)
        best = np.where(found & ~(high >= best), high, best)
    return best


def find_tca(primary0, secondary0, start_s, end_s, limit_km=SCREEN_LIMIT_KM):
    """Closest approaches (s, km) between ``start_s`` and ``end_s`` from the epoch states.

    Approaches farther apart than ``limit_km`` are left out.
    """
    times = np.arange(start_s, end_s + SCREEN_STEP_S, SCREEN_STEP_S)
    a = propagate_universal(np.repeat(primary0[None], len(times), 0), times, EARTH_MU)
    b = propagate_universal(np.repeat(secondary0[None], len(times), 0), times, EARTH_MU)
    rate = np.sum((b[:, :3] - a[:, :3]) * (b[:, 3:] - a[:, 3:]), axis=1)

    def range_rate(t):
        p = propagate_universal(primary0, t, EARTH_MU)[0]
        s = propagate_universal(secondary0, t, EARTH_MU)[0]
        return float(np.dot(s[:3] - p[:3], s[3:] - p[3:]))

    found = []
    for i in np.flatnonzero((rate[:-1] < 0) & (rate[1:] >= 0)):
        t = brentq(range_rate, times[i], times[i + 1], xtol=1e-7)
        p = propagate_universal(primary0, t, EARTH_MU)[0]
        s = propagate_universal(secondary0, t, EARTH_MU)[0]
        distance = float(np.linalg.norm(s[:3] - p[:3]))
        if distance < limit_km:
            found.append((t, distance, p, s))
    return found


def _project(primary, secondary, design):
    """Miss (km, 2-vector), encounter covariance (km²), basis and relative speed at TCA."""
    frame = encounter_frame(secondary[:3] - primary[:3], secondary[3:] - primary[3:])
    covariance = covariance_eci(primary, design.primary_sigma_m) + covariance_eci(
        secondary, design.secondary_sigma_m
    )
    plane = frame[:2]
    return (
        plane @ (secondary[:3] - primary[:3]),
        plane @ covariance @ plane.T,
        frame,
        float(np.linalg.norm(secondary[3:] - primary[3:])),
    )


def _ellipse(covariance, centre, sigmas=(1, 2, 3), samples=73):
    values, vectors = np.linalg.eigh(covariance)
    angle = np.linspace(0, 2 * np.pi, samples)
    circle = np.column_stack((np.cos(angle), np.sin(angle)))
    return [((circle * np.sqrt(values) * k) @ vectors.T + centre).tolist() for k in sigmas]


def _shell(covariance, sigmas=3, samples=49):
    """Rings on the ``sigmas`` ellipsoid of a position covariance (km²), centred on zero.

    A three-dimensional Gaussian has 97 % of its probability inside three sigma.
    """
    values, vectors = np.linalg.eigh(covariance)
    axes = vectors * np.sqrt(np.maximum(values, 0)) * sigmas  # columns: principal half axes
    angle = np.linspace(0, 2 * np.pi, samples)
    rings = []
    long, middle, short = axes[:, 2], axes[:, 1], axes[:, 0]
    for level in (-0.8, -0.5, 0.0, 0.5, 0.8):
        size = np.sqrt(1 - level**2)
        rings.append(
            level * long + size * (np.outer(np.cos(angle), middle) + np.outer(np.sin(angle), short))
        )
    for part in (0.0, np.pi / 2):
        side = np.cos(part) * middle + np.sin(part) * short
        rings.append(np.outer(np.cos(angle), long) + np.outer(np.sin(angle), side))
    return rings


def _close_up(primary, secondary, moved, design):
    """The encounter around the primary in its own axes: along-track, cross-track, radial (km).

    Over a few seconds the relative motion is a straight line to well under a metre.
    ``moved`` is the pair of states at closest approach after the burn, or None.
    """
    basis = rtn_basis(primary)[[1, 2, 0]]  # along-track, left, up: a right-handed set
    own = covariance_eci(primary, design.primary_sigma_m)
    other = covariance_eci(secondary, design.secondary_sigma_m)
    offset, motion = secondary[:3] - primary[:3], secondary[3:] - primary[3:]
    reach = 3.2 * np.sqrt(np.linalg.eigvalsh(own + other)[-1]) + 1.5 * np.linalg.norm(offset)
    half = float(reach / np.linalg.norm(motion))
    seconds = np.linspace(-half, half, 161)

    def line(position, velocity):
        return np.round((position + seconds[:, None] * velocity) @ basis.T, 6).tolist()

    after = None
    if moved is not None:
        p, s = moved
        after = line(s[:3] - p[:3], s[3:] - p[3:])
    return {
        "seconds": np.round(seconds, 6).tolist(),
        "other_km": line(offset, motion),
        "other_after_burn_km": after,
        "own_cloud_km": [np.round(ring @ basis.T, 6).tolist() for ring in _shell(own)],
        "other_cloud_km": [np.round(ring @ basis.T, 6).tolist() for ring in _shell(other)],
    }


def _utc(epoch, seconds):
    return (epoch + TimeDelta(seconds, format="sec")).utc.isot[:23] + "Z"


def _round(values, digits):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _assess(design: ConjunctionDesign):
    epoch = design.validate()
    tca_s = design.hours_to_tca * 3600
    primary_tca, secondary_tca = encounter_states(design)
    primary0 = propagate_universal(primary_tca, -tca_s, EARTH_MU)[0]
    secondary0 = propagate_universal(secondary_tca, -tca_s, EARTH_MU)[0]
    approaches = find_tca(primary0, secondary0, 0.0, tca_s + 12 * 3600)
    t_tca, distance, p, s = min(approaches, key=lambda row: abs(row[0] - tca_s))
    miss, covariance, frame, speed = _project(p, s, design)
    radius = design.hard_body_radius_m / 1000
    pc = float(collision_probability(miss, covariance, radius))
    chan = chan_probability(miss, covariance, radius)
    scales, scaled = dilution_curve(miss, covariance, radius)
    # Manoeuvre sensitivities: relative miss change per m/s at each lead time.
    leads = np.unique(np.r_[LEAD_HOURS, design.lead_hours])
    burn_times = t_tca - leads * 3600
    states = propagate_universal(np.repeat(primary0[None], len(leads), 0), burn_times, EARTH_MU)
    phi = transition_matrices(states, leads * 3600, EARTH_MU)
    plane = frame[:2]
    required = {}
    gains = {}
    for direction, row in (("along-track", 1), ("radial", 0)):
        unit = np.array([rtn_basis(state)[row] for state in states])
        # Primary moves by Φ_rv Δv, so the relative miss changes by -Φ_rv Δv.
        gain = -np.einsum("ij,njk,nk->ni", plane, phi[:, :3, 3:], unit) / 1000  # km per m/s
        gains[direction] = gain
        required[direction] = required_delta_v(miss, gain, covariance, radius, design.pc_threshold)
    chosen_index = int(np.flatnonzero(np.isclose(leads, design.lead_hours))[0])
    need = float(required[design.burn_direction][chosen_index])
    plan, moved_pair = None, None
    if np.isfinite(need):
        gain = gains[design.burn_direction][chosen_index]
        # The bisection found the smallest |Δv|; pick the sign that achieves it.
        sign = min(
            (1.0, -1.0),
            key=lambda k: collision_probability(miss + k * need * gain, covariance, radius),
        )
        # Round up to 0.1 mm/s so that the reported burn still meets the threshold.
        burn = sign * np.ceil(need * 1e4) / 1e4
        state = states[chosen_index]
        row = 1 if design.burn_direction == "along-track" else 0
        moved = state.copy()
        moved[3:] += burn / 1000 * rtn_basis(state)[row]
        lead_s = design.lead_hours * 3600
        after = find_tca(
            propagate_universal(moved, -(t_tca - lead_s), EARTH_MU)[0],
            secondary0,
            t_tca - min(lead_s, AFTER_BURN_WINDOW_S),
            t_tca + AFTER_BURN_WINDOW_S,
            limit_km=np.inf,  # the same encounter, however far the burn has opened it
        )
        new_t, new_distance, new_p, new_s = min(after, key=lambda item: abs(item[0] - t_tca))
        new_miss, new_cov, _, _ = _project(new_p, new_s, design)
        linear_miss = miss + burn * gain
        moved_pair = (new_p, new_s) if need > 0 else None
        exact_pc = float(collision_probability(new_miss, new_cov, radius))
        plan = {
            "delta_v_m_s": round(burn, 4),
            "direction": design.burn_direction,
            "burn_utc": _utc(epoch, t_tca - lead_s),
            "exact_miss_distance_m": round(new_distance * 1000, 1),
            "exact_tca_shift_s": round(new_t - t_tca, 3),
            "pc_after": exact_pc,
            "linear_miss_m": _round(linear_miss * 1000, 1),
            "exact_miss_m": _round(plane @ (new_s[:3] - new_p[:3]) * 1000, 1),
        }
    # Distance history around TCA, before and after the manoeuvre.
    window = np.linspace(t_tca - APPROACH_WINDOW_S, t_tca + APPROACH_WINDOW_S, 241)
    a = propagate_universal(np.repeat(primary0[None], len(window), 0), window, EARTH_MU)
    b = propagate_universal(np.repeat(secondary0[None], len(window), 0), window, EARTH_MU)
    scene_t = np.linspace(t_tca - SCENE_MINUTES * 60, t_tca + 5 * 60, 241)
    sa = propagate_universal(np.repeat(primary0[None], len(scene_t), 0), scene_t, EARTH_MU)
    sb = propagate_universal(np.repeat(secondary0[None], len(scene_t), 0), scene_t, EARTH_MU)
    period = 2 * np.pi * np.sqrt((EARTH_RADIUS + design.altitude_km) ** 3 / EARTH_MU)
    orbit_t = np.linspace(0, period, 181)
    o1 = propagate_universal(np.repeat(p[None], len(orbit_t), 0), orbit_t, EARTH_MU)
    o2 = propagate_universal(np.repeat(s[None], len(orbit_t), 0), orbit_t, EARTH_MU)
    values, _ = np.linalg.eigh(covariance)
    miss_m = miss * 1000
    return {
        "tca_utc": _utc(epoch, t_tca),
        "hours_to_tca": round(t_tca / 3600, 6),
        "miss_distance_m": round(distance * 1000, 2),
        "relative_speed_km_s": round(speed, 4),
        "crossing_angle_deg": round(
            float(
                np.rad2deg(
                    np.arccos(
                        np.clip(
                            np.dot(p[3:], s[3:]) / np.linalg.norm(p[3:]) / np.linalg.norm(s[3:]),
                            -1,
                            1,
                        )
                    )
                )
            ),
            3,
        ),
        "miss_in_frame_m": _round(miss_m, 2),
        "combined_sigma_m": _round(np.sqrt(values) * 1000, 2),
        "covariance_ellipses_m": [
            _round(np.asarray(e) * 1000, 2) for e in _ellipse(covariance, miss)
        ],
        "hard_body_radius_m": design.hard_body_radius_m,
        "pc": pc,
        "pc_chan": chan,
        "pc_threshold": design.pc_threshold,
        "action_needed": pc > design.pc_threshold,
        "dilution": {
            "scale": [float(f"{value:.5g}") for value in scales],
            "pc": [float(value) for value in scaled],
            "max_pc": float(np.max(scaled)),
            "scale_at_max": float(f"{scales[int(np.argmax(scaled))]:.4g}"),
        },
        "maneuver": {
            "lead_hours": _round(leads, 3),
            "along_track_m_s": [
                None if np.isnan(x) else round(float(x), 4) for x in required["along-track"]
            ],
            "radial_m_s": [None if np.isnan(x) else round(float(x), 4) for x in required["radial"]],
            "chosen": plan,
        },
        "approaches": [
            {"hours": round(t / 3600, 4), "distance_km": round(d, 3)}
            for t, d, _, _ in approaches
            if d < LISTED_APPROACH_KM
        ],
        "approach": {
            "seconds": _round(window - t_tca, 2),
            "distance_km": _round(np.linalg.norm(b[:, :3] - a[:, :3], axis=1), 4),
        },
        "close_up": _close_up(p, s, moved_pair, design),
        "scene": {
            "minutes": _round((scene_t - t_tca) / 60, 3),
            "primary_km": _round(sa[:, :3], 1),
            "secondary_km": _round(sb[:, :3], 1),
            "primary_orbit_km": _round(o1[:, :3], 1),
            "secondary_orbit_km": _round(o2[:, :3], 1),
        },
        "states_at_epoch": {
            "primary_km_km_s": _round(primary0, 9),
            "secondary_km_km_s": _round(secondary0, 9),
        },
    }


@lru_cache(maxsize=32)
def _cached(design: ConjunctionDesign):
    return _assess(design)


def assess_conjunction(design: ConjunctionDesign | None = None) -> dict:
    """Find TCA, compute Pc and size an avoidance burn for a constructed encounter."""
    result = deepcopy(_cached(design or ConjunctionDesign()))
    result["frame"] = (
        "Earth-centred inertial axes fixed at the screening epoch (user frame); km, km/s, s. "
        "Encounter plane: x along the miss vector, y completing the plane, z along the "
        "relative velocity. Uncertainties are 1-sigma RTN values at TCA."
    )
    result["notices"] = [
        "Constructed encounter for study: both objects follow two-body circular orbits. Real "
        "screening uses tracking data and a full force model.",
        "Both orbits have the same size and never drift here, so the pair meets again every half "
        "lap. Real orbits drift apart.",
        "Pc uses the short-encounter (linear relative motion) assumption and Gaussian position "
        "errors, combined by addition.",
        "The burn is sized with the linear transition matrix and checked with exact two-body "
        "motion. A real manoeuvre is also screened against every other catalogued object.",
    ]
    return result
