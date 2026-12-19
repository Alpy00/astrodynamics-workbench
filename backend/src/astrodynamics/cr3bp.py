"""Circular restricted three-body problem (CR3BP) for the Earth-Moon system.

Frame: Earth-Moon barycentric rotating axes. x points from Earth to Moon, z along the Moon's
orbital angular momentum and y completes the right-handed set. Earth sits at x = -μ and the
Moon at x = 1 - μ. The frame rotates with the Moon, so velocities are rotating-frame velocities.

Internal units are non-dimensional: length L = 384,400 km (conventional mean Earth-Moon
distance), time T* = sqrt(L³ / (GM_Earth + GM_Moon)) and μ = GM_Moon / (GM_Earth + GM_Moon).
Named helpers convert to km, km/s and days at the boundary.

Assumptions: the Moon moves on a circle about the barycentre, both primaries are point masses
and solar gravity is ignored. Real lunar eccentricity (about 0.055) and the Sun make these
orbits quasi-periodic in a full ephemeris model; the CR3BP solution is the usual starting
guess for that refinement.
"""

from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq, minimize_scalar

from astrodynamics.constants import DAY_S
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, MOON_MU
from astrodynamics.exceptions import PropagationError, ValidationError

EARTH_MOON_DISTANCE_KM = 384_400.0
MOON_RADIUS_KM = 1_737.4
MU = MOON_MU / (EARTH_MU + MOON_MU)
TIME_UNIT_S = float(np.sqrt(EARTH_MOON_DISTANCE_KM**3 / (EARTH_MU + MOON_MU)))
SYNODIC_MONTH_DAYS = 29.530589
NRHO_9_2_PERIOD_DAYS = 2 * SYNODIC_MONTH_DAYS / 9
FAMILIES = ("lyapunov", "northern-halo", "southern-halo")
MOON_CLEARANCE_KM = 250.0
_TOLERANCE = 1e-12
_CORRECTION_TOLERANCE = 1e-10
_MAX_MEMBERS = 70
# Time-reversal symmetry of the CR3BP: (x, y, z, vx, vy, vz, t) → (x, -y, z, -vx, vy, -vz, -t).
_REFLECT = np.diag([1.0, -1.0, 1.0, -1.0, 1.0, -1.0])
_CORIOLIS = np.array([[0.0, 2.0, 0.0], [-2.0, 0.0, 0.0], [0.0, 0.0, 0.0]])


def to_km(length):
    """Non-dimensional length to km."""
    return np.asarray(length) * EARTH_MOON_DISTANCE_KM


def to_km_s(speed):
    """Non-dimensional speed to km/s."""
    return np.asarray(speed) * EARTH_MOON_DISTANCE_KM / TIME_UNIT_S


def to_days(time):
    """Non-dimensional time to days."""
    return np.asarray(time) * TIME_UNIT_S / DAY_S


def from_days(days):
    """Days to non-dimensional time."""
    return np.asarray(days) * DAY_S / TIME_UNIT_S


def _distances(position, mu=MU):
    x, y, z = position[0], position[1], position[2]
    return (
        np.sqrt((x + mu) ** 2 + y**2 + z**2),
        np.sqrt((x - 1 + mu) ** 2 + y**2 + z**2),
    )


def pseudo_potential(position, mu=MU):
    """Ω = (x² + y²)/2 + (1 - μ)/r₁ + μ/r₂, non-dimensional. Accepts broadcast arrays."""
    r1, r2 = _distances(position, mu)
    return 0.5 * (position[0] ** 2 + position[1] ** 2) + (1 - mu) / r1 + mu / r2


def jacobi_constant(state, mu=MU):
    """C = 2Ω - v². Conserved along every CR3BP trajectory."""
    state = np.asarray(state, dtype=float)
    return 2 * pseudo_potential(state[:3], mu) - np.sum(state[3:6] ** 2, axis=0)


def acceleration(state, mu=MU):
    """Rotating-frame acceleration with Coriolis and centrifugal terms."""
    x, y, z, vx, vy, _ = state[:6]
    r1, r2 = _distances((x, y, z), mu)
    a1, a2 = (1 - mu) / r1**3, mu / r2**3
    return np.array(
        [
            2 * vy + x - a1 * (x + mu) - a2 * (x - 1 + mu),
            -2 * vx + y - (a1 + a2) * y,
            -(a1 + a2) * z,
        ]
    )


def potential_hessian(position, mu=MU):
    """Second derivatives of Ω, the position block of the variational equations."""
    x, y, z = position
    r1, r2 = _distances(position, mu)
    d1 = np.array([x + mu, y, z])
    d2 = np.array([x - 1 + mu, y, z])
    hessian = (
        3 * (1 - mu) * np.outer(d1, d1) / r1**5
        + 3 * mu * np.outer(d2, d2) / r2**5
        - ((1 - mu) / r1**3 + mu / r2**3) * np.eye(3)
    )
    hessian[0, 0] += 1
    hessian[1, 1] += 1
    return hessian


def _equations(_t, y, mu):
    derivative = np.empty_like(y)
    derivative[:3] = y[3:6]
    derivative[3:6] = acceleration(y, mu)
    if y.size > 6:
        a = np.zeros((6, 6))
        a[:3, 3:] = np.eye(3)
        a[3:, :3] = potential_hessian(y[:3], mu)
        a[3:, 3:] = _CORIOLIS
        derivative[6:] = (a @ y[6:].reshape(6, 6)).ravel()
    return derivative


def _impact(mu, body):
    centre, radius = (-mu, EARTH_RADIUS) if body == "earth" else (1 - mu, MOON_RADIUS_KM)
    limit = radius / EARTH_MOON_DISTANCE_KM

    def event(_t, y, _mu):
        return np.sqrt((y[0] - centre) ** 2 + y[1] ** 2 + y[2] ** 2) - limit

    event.terminal = True
    return event


def propagate(
    state,
    duration,
    *,
    mu=MU,
    stm=False,
    samples=None,
    times=None,
    events=None,
    stop_at_impact=False,
):
    """Integrate the CR3BP with DOP853 (rtol = atol = 1e-12). Negative duration runs backward.

    Output is at `samples` evenly spaced times, at the given `times`, or at the solver steps.
    """
    y0 = np.r_[state, np.eye(6).ravel()] if stm else np.asarray(state, dtype=float)
    t_eval = times if samples is None else np.linspace(0, duration, samples)
    events = list(events or [])
    if stop_at_impact:
        events += [_impact(mu, "earth"), _impact(mu, "moon")]
    solution = solve_ivp(
        _equations,
        (0, duration),
        y0,
        method="DOP853",
        rtol=_TOLERANCE,
        atol=_TOLERANCE,
        args=(mu,),
        t_eval=t_eval,
        events=events or None,
    )
    if solution.status < 0:
        raise PropagationError(f"CR3BP propagation failed: {solution.message}")
    return solution


def libration_points(mu=MU):
    """L1-L5 positions (non-dimensional). Collinear points are roots of ∂Ω/∂x on the x-axis."""

    def slope(x):
        return x - (1 - mu) * (x + mu) / abs(x + mu) ** 3 - mu * (x - 1 + mu) / abs(x - 1 + mu) ** 3

    moon, earth = 1 - mu, -mu
    collinear = [
        brentq(slope, earth + 1e-6, moon - 1e-6, xtol=1e-15),
        brentq(slope, moon + 1e-6, 2.0, xtol=1e-15),
        brentq(slope, -2.0, earth - 1e-6, xtol=1e-15),
    ]
    points = [np.array([x, 0.0, 0.0]) for x in collinear]
    points += [np.array([0.5 - mu, sign * np.sqrt(3) / 2, 0.0]) for sign in (1, -1)]
    return points


def linear_frequencies(point, mu=MU):
    """In-plane and vertical linear frequencies (rad per time unit) and c₂ at L1, L2 or L3."""
    x = libration_points(mu)[point - 1][0]
    c2 = (1 - mu) / abs(x + mu) ** 3 + mu / abs(x - 1 + mu) ** 3
    in_plane = np.sqrt((2 - c2 + np.sqrt(9 * c2**2 - 8 * c2)) / 2)
    return float(in_plane), float(np.sqrt(c2)), float(c2)


def symmetric_monodromy(half_stm):
    """Full-period monodromy of an x-z-symmetric periodic orbit from its half-period STM.

    Time-reversal symmetry gives Φ(T, T/2) = R Φ(T/2, 0)⁻¹ R, so M = R Φ_h⁻¹ R Φ_h.
    """
    return _REFLECT @ np.linalg.solve(half_stm, _REFLECT @ half_stm)


@dataclass(frozen=True)
class PeriodicOrbit:
    """Symmetric periodic orbit that leaves the x-z plane perpendicularly at t = 0.

    `state` and `period` are non-dimensional. `stability` is (|lambda|max + 1/|lambda|max)/2 of the
    monodromy matrix: 1 means linearly stable, larger means faster departure.
    """

    state: tuple[float, ...]
    period: float
    jacobi: float
    stability: float
    largest_multiplier: float
    perilune_km: float
    vertical_trace: float
    monodromy: tuple[tuple[float, ...], ...]

    @property
    def period_days(self):
        return float(to_days(self.period))


def _half_period(state, mu, dense=False):
    """Propagate to the next crossing of y = 0 and return time, state, STM and the solution."""
    direction = -np.sign(state[4]) or -1.0

    def crossing(t, y, _mu):
        return y[1] if t > 1e-6 else direction

    crossing.terminal = True
    crossing.direction = direction
    y0 = np.r_[state, np.eye(6).ravel()]
    solution = solve_ivp(
        _equations,
        (0, 12.0),
        y0,
        method="DOP853",
        rtol=_TOLERANCE,
        atol=_TOLERANCE,
        args=(mu,),
        events=crossing,
        dense_output=dense,
    )
    if solution.status < 0 or not solution.t_events[0].size:
        raise PropagationError("The trajectory did not return to the x-z plane.")
    final = solution.y_events[0][0]
    return solution.t_events[0][0], final[:6], final[6:].reshape(6, 6), solution


def _state(p, free, fixed):
    state = np.array(fixed, dtype=float)
    state[list(free)] = p
    return state


def _residual(p, free, fixed, mu, period=None):
    """Perpendicular-crossing constraints (vx = 0, and vz = 0 in 3D) and their Jacobian."""
    state = _state(p, free, fixed)
    half, final, phi, _ = _half_period(state, mu)
    derivative = np.r_[final[3:], acceleration(final, mu)]
    rows = [3] if 2 not in free and state[2] == 0 else [3, 5]
    columns = list(free)
    # Variation of the crossing time removes the y-component change: dt = -Φ_y δp / ẏ.
    crossing_time = -phi[1, columns] / derivative[1]
    jacobian = phi[np.ix_(rows, columns)] + np.outer(derivative[rows], crossing_time)
    values = final[rows]
    if period is not None:
        values = np.r_[values, 2 * half - period]
        jacobian = np.vstack([jacobian, 2 * crossing_time])
    return values, jacobian


def periodic_orbit(state, mu=MU) -> PeriodicOrbit:
    """Monodromy, stability, perilune and Jacobi constant of a corrected symmetric orbit."""
    state = np.asarray(state, dtype=float)
    half, _, phi, solution = _half_period(state, mu, dense=True)
    monodromy = symmetric_monodromy(phi)
    multipliers = np.abs(np.linalg.eigvals(monodromy))
    largest = float(multipliers.max())
    times = np.linspace(0, half, 240)
    distance = _distances(solution.sol(times)[:3], mu)[1]
    closest = int(np.argmin(distance))
    window = (times[max(closest - 1, 0)], times[min(closest + 1, times.size - 1)])
    refined = minimize_scalar(
        lambda t: _distances(solution.sol(t)[:3], mu)[1],
        bounds=window,
        method="bounded",
        options={"xatol": 1e-10},
    )
    perilune = float(min(refined.fun, distance[closest]) * EARTH_MOON_DISTANCE_KM)
    return PeriodicOrbit(
        tuple(float(v) for v in state),
        float(2 * half),
        float(jacobi_constant(state, mu)),
        float(0.5 * (largest + 1 / largest)),
        largest,
        perilune,
        float(monodromy[2, 2] + monodromy[5, 5]),
        tuple(tuple(float(v) for v in row) for row in monodromy),
    )


def _correct(p, free, fixed, mu, period=None):
    """Newton (least-squares when under-determined) differential correction."""
    for _ in range(25):
        values, jacobian = _residual(p, free, fixed, mu, period)
        change = np.linalg.lstsq(jacobian, -values, rcond=None)[0]
        p = p + change
        if np.linalg.norm(change) < _CORRECTION_TOLERANCE:
            return p
    raise PropagationError("Differential correction did not converge to a periodic orbit.")


def _continue(p, tangent, free, fixed, mu, step=4e-3, max_step=1.2e-2):
    """Pseudo-arclength continuation towards the Moon.

    Stops when an orbit passes within MOON_CLEARANCE_KM of the surface, when the perilune
    starts to grow again (the family has turned away), after _MAX_MEMBERS orbits, or when a
    step cannot be corrected even after halving. Earlier members are kept in every case.
    """
    orbits = [periodic_orbit(_state(p, free, fixed), mu)]
    while len(orbits) < _MAX_MEMBERS:
        while step > 1e-6:
            q = p + step * tangent
            for iteration in range(10):  # noqa: B007 - read after the loop
                values, jacobian = _residual(q, free, fixed, mu)
                full = np.r_[values, tangent @ (q - p) - step]
                change = np.linalg.solve(np.vstack([jacobian, tangent]), -full)
                q = q + change
                if np.linalg.norm(change) < _CORRECTION_TOLERANCE:
                    break
            else:
                step /= 2
                continue
            if iteration <= 3:
                step = min(step * 1.5, max_step)
            break
        else:
            return tuple(orbits)
        orbit = periodic_orbit(_state(q, free, fixed), mu)
        if orbit.perilune_km < MOON_RADIUS_KM + MOON_CLEARANCE_KM:
            break
        if len(orbits) > 3 and orbit.perilune_km > orbits[-1].perilune_km:
            break
        new_tangent = np.linalg.svd(jacobian)[2][-1]
        tangent = new_tangent if new_tangent @ tangent > 0 else -new_tangent
        orbits.append(orbit)
        p = q
    return tuple(orbits)


def _check_point(point):
    if point not in (1, 2):
        raise ValidationError("Choose the L1 or L2 libration point.")


@lru_cache(maxsize=4)
def lyapunov_family(point: int, mu: float = MU) -> tuple[PeriodicOrbit, ...]:
    """Planar Lyapunov orbits about L1 or L2, from about 400 km amplitude to near the Moon."""
    _check_point(point)
    x_l = libration_points(mu)[point - 1][0]
    in_plane, _, c2 = linear_frequencies(point, mu)
    amplitude = 1e-3
    # Linear solution: y = -k Ax sin(λt), so vy at the x-axis crossing is -k λ Ax.
    k = (in_plane**2 + 1 + 2 * c2) / (2 * in_plane)
    # Start on the side away from the Moon so the first crossing is the far turning point.
    side = 1 if point == 1 else -1
    fixed = np.zeros(6)
    guess = np.array([x_l - side * amplitude, side * k * amplitude * in_plane])
    p = _correct(guess, (0, 4), fixed, mu)
    _, jacobian = _residual(p, (0, 4), fixed, mu)
    tangent = np.linalg.svd(jacobian)[2][-1]
    # Grow the amplitude: move the far crossing further from L1/L2.
    tangent = tangent if tangent[0] * side < 0 else -tangent
    return _continue(p, tangent, (0, 4), fixed, mu)


def _planar_member(state_a, state_b, fraction, mu):
    p = (1 - fraction) * state_a[[0, 4]] + fraction * state_b[[0, 4]]
    fixed = np.zeros(6)
    fixed[0] = p[0]
    return _state(_correct(p[1:], (4,), fixed, mu), (4,), fixed)


def halo_bifurcation(point: int, mu: float = MU) -> np.ndarray:
    """Planar Lyapunov orbit where a vertical multiplier pair reaches +1 (halo branch point)."""
    members = lyapunov_family(point, mu)
    trace = [orbit.vertical_trace - 2 for orbit in members]
    for index in range(1, len(trace)):
        if trace[index - 1] * trace[index] < 0:
            a, b = np.array(members[index - 1].state), np.array(members[index].state)

            def vertical(fraction, a=a, b=b):
                state = _planar_member(a, b, fraction, mu)
                return periodic_orbit(state, mu).vertical_trace - 2

            fraction = brentq(vertical, 0.0, 1.0, xtol=1e-6)
            return _planar_member(a, b, fraction, mu)
    raise PropagationError("The Lyapunov family has no halo bifurcation in the computed range.")


@lru_cache(maxsize=4)
def halo_family(point: int, northern: bool, mu: float = MU) -> tuple[PeriodicOrbit, ...]:
    """Halo orbits from the Lyapunov bifurcation towards the Moon (NRHOs at the end).

    Northern halos reach their largest z above the Moon's orbital plane (+z), southern halos
    below it. The initial state is the far turning point, which is where |z| is largest.
    """
    _check_point(point)
    start = halo_bifurcation(point, mu)
    free, fixed = (0, 2, 4), np.zeros(6)
    p = start[[0, 2, 4]]
    _, jacobian = _residual(p, free, fixed, mu)
    null = np.linalg.svd(np.vstack([jacobian, np.zeros(3)]))[2][-2:]
    # Of the two null directions at the branch point, the halo branch moves out of plane.
    tangent = null[np.argmax(np.abs(null[:, 1]))]
    tangent = tangent / np.linalg.norm(tangent)
    tangent = tangent if (tangent[1] > 0) == northern else -tangent
    # The first member is the planar branch point itself; drop it.
    return _continue(p, tangent, free, fixed, mu)[1:]


def family(point: int, kind: str, mu: float = MU) -> tuple[PeriodicOrbit, ...]:
    """One of the computed families: lyapunov, northern-halo or southern-halo."""
    if kind not in FAMILIES:
        raise ValidationError(f"Family must be one of: {', '.join(FAMILIES)}.")
    if kind == "lyapunov":
        return lyapunov_family(point, mu)
    return halo_family(point, kind == "northern-halo", mu)


def orbit_with_period(point: int, kind: str, period_days: float, mu: float = MU) -> PeriodicOrbit:
    """Family member with the requested period, corrected with a period constraint."""
    members = family(point, kind, mu)
    periods = np.array([orbit.period_days for orbit in members])
    if not periods.min() <= period_days <= periods.max():
        raise ValidationError(
            f"This family spans periods from {periods.min():.2f} to {periods.max():.2f} days."
        )
    nearest = members[int(np.argmin(np.abs(periods - period_days)))]
    free = (0, 4) if kind == "lyapunov" else (0, 2, 4)
    fixed = np.zeros(6)
    p = np.array(nearest.state)[list(free)]
    p = _correct(p, free, fixed, mu, period=float(from_days(period_days)))
    return periodic_orbit(_state(p, free, fixed), mu)
