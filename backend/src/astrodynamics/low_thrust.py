"""Sims-Flanagan preliminary design of an Earth-Mars electric-propulsion rendezvous.

The flight is split into equal TDB segments. Thrust in each segment becomes one
impulse at its midpoint, bounded by thrust x duration / mass; between impulses
the spacecraft coasts on a Kepler arc. Forward and backward halves must meet.
Sun-centred ICRS-parallel axes, km, km/s, kg. Thrust in N and specific impulse in s.
"""

from dataclasses import dataclass
from datetime import date

import numpy as np
from scipy.optimize import minimize

from astrodynamics.constants import AU_KM, DAY_S, STANDARD_GRAVITY_KM_S2, SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import AstrodynamicsError, PropagationError, ValidationError
from astrodynamics.frames import HELIOCENTRIC_ICRS
from astrodynamics.kepler import propagate_universal, transition_matrices
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.trajectory import sample_planets
from astrodynamics.validation import validate_mission_epochs

_SPEED = float(np.sqrt(SUN_MU_KM3_S2 / AU_KM))  # km/s, canonical optimizer unit
# Canonical speeds that round the |dv| kink at zero. Tighten it in stages (30 m/s to 3 cm/s).
_SMOOTHING = (1e-3, 3e-5, 1e-6)


@dataclass(frozen=True)
class LowThrustDesign:
    """UTC departure midnight, whole civil days, wet mass in kg, thrust in N, Isp in s."""

    departure_date: date
    tof_days: int = 500
    initial_mass_kg: float = 1200.0
    maximum_thrust_n: float = 0.3
    specific_impulse_s: float = 3000.0
    departure_v_inf_limit_km_s: float = 2.0
    segments: int = 24

    def validate(self) -> date:
        for label, value, low, high in (
            ("Initial mass (kg)", self.initial_mass_kg, 10, 100_000),
            ("Thrust (N)", self.maximum_thrust_n, 0.001, 100),
            ("Specific impulse (s)", self.specific_impulse_s, 500, 10_000),
            ("Departure v-infinity limit (km/s)", self.departure_v_inf_limit_km_s, 0, 8),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")
        if not 100 <= self.tof_days <= 1200:
            raise ValidationError("Flight time must be between 100 and 1200 days.")
        if self.segments % 2 or not 10 <= self.segments <= 40:
            raise ValidationError("Use an even number of segments from 10 to 40.")
        return validate_mission_epochs(self.departure_date, self.tof_days)


class _Transcription:
    """Match-point defects and their derivatives in canonical units (au, mu = 1)."""

    def __init__(self, design, earth, mars, duration):
        self.n = design.segments
        self.half = design.segments // 2
        time_unit = AU_KM / _SPEED
        self.h = duration / self.n / time_unit
        self.start = np.r_[earth.position_km / AU_KM, earth.velocity_km_s / _SPEED]
        self.end = np.r_[mars.position_km / AU_KM, mars.velocity_km_s / _SPEED]
        self.exhaust = STANDARD_GRAVITY_KM_S2 * design.specific_impulse_s / _SPEED
        # N/kg = m/s^2 -> km/s over one segment.
        self.impulse = (
            design.maximum_thrust_n / design.initial_mass_kg / 1000 * duration / self.n / _SPEED
        )
        self.v_inf = design.departure_v_inf_limit_km_s / _SPEED
        self.smooth = _SMOOTHING[0]

    def flow(self, first, kicks):
        """Coast-kick-coast through both halves at once; row 0 forward, row 1 backward."""
        state = np.vstack((first, self.end))
        step = np.array([1.0, -1.0]) * self.h / 2
        before, after = [], []
        for k in range(self.half):
            before.append(state)
            middle = propagate_universal(state, step, 1.0)
            middle[0, 3:] += kicks[k]
            middle[1, 3:] -= kicks[self.n - 1 - k]
            after.append(middle)
            state = propagate_universal(middle, step, 1.0)
        return state, np.array(before), np.array(after)

    def defects(self, x, derivative=False):
        v_inf, kicks = x[:3], x[3:].reshape(self.n, 3)
        first = self.start.copy()
        first[3:] += v_inf
        final, before, after = self.flow(first, kicks)
        residual = final[0] - final[1]
        if not derivative:
            return residual
        signs = np.r_[np.ones(self.half), -np.ones(self.half)] * self.h / 2
        to_middle = transition_matrices(np.vstack((before[:, 0], before[:, 1])), signs, 1.0)
        to_node = transition_matrices(np.vstack((after[:, 0], after[:, 1])), signs, 1.0)
        jacobian = np.zeros((6, len(x)))
        chain = np.eye(6)
        for k in reversed(range(self.half)):
            chain = chain @ to_node[k]
            jacobian[:, 3 + 3 * k : 6 + 3 * k] = chain[:, 3:]
            chain = chain @ to_middle[k]
        jacobian[:, :3] = chain[:, 3:]
        chain = np.eye(6)
        for k in reversed(range(self.half)):
            chain = chain @ to_node[self.half + k]
            segment = self.n - 1 - k
            # Backward propagation subtracts the kick; the defect subtracts the backward state.
            jacobian[:, 3 + 3 * segment : 6 + 3 * segment] = chain[:, 3:]
            chain = chain @ to_middle[self.half + k]
        return residual, jacobian

    def sizes(self, x):
        kicks = x[3:].reshape(self.n, 3)
        size = np.sqrt(np.sum(kicks**2, axis=1) + self.smooth**2)
        return size, kicks / size[:, None]

    def limits(self, x):
        """Segment capability minus demand, then the squared launch v-infinity margin."""
        size, _ = self.sizes(x)
        used = np.r_[0, np.cumsum(size)[:-1]]
        capability = self.impulse * np.exp(used / self.exhaust)
        return np.r_[(capability - size) / self.impulse, self.v_inf**2 - x[:3] @ x[:3]]

    def limits_jacobian(self, x):
        size, unit = self.sizes(x)
        used = np.r_[0, np.cumsum(size)[:-1]]
        capability = self.impulse * np.exp(used / self.exhaust)
        rows = np.tril(np.ones((self.n, self.n)), -1) * (capability / self.exhaust)[:, None]
        rows = (rows - np.eye(self.n)) / self.impulse
        out = np.zeros((self.n + 1, len(x)))
        out[:-1, 3:] = (rows[:, :, None] * unit[None]).reshape(self.n, -1)
        out[-1, :3] = -2 * x[:3]
        return out


def _optimize(problem: _Transcription, guess):
    def cost(x):
        size, unit = problem.sizes(x)
        return float(size.sum()), np.r_[np.zeros(3), unit.ravel()]

    x = guess
    for smooth in _SMOOTHING:
        problem.smooth = smooth
        fit = minimize(
            cost,
            x,
            jac=True,
            method="SLSQP",
            constraints=[
                {
                    "type": "eq",
                    "fun": problem.defects,
                    "jac": lambda x: problem.defects(x, derivative=True)[1],
                },
                {"type": "ineq", "fun": problem.limits, "jac": problem.limits_jacobian},
            ],
            options={"maxiter": 120, "ftol": 1e-7},
        )
        if np.linalg.norm(problem.defects(fit.x)) > 0.05:
            break  # The thrust limit keeps the two halves apart; finer smoothing cannot help.
        x = fit.x
    return fit


def _guesses(problem: _Transcription, lambert_out, lambert_in):
    """Spread the two Lambert endpoint velocity changes over the first and last segments."""
    speed = float(np.linalg.norm(lambert_out))
    launch = lambert_out * min(1.0, 0.95 * problem.v_inf / speed) if speed else lambert_out
    for spread in (problem.half, max(2, problem.half // 2), 1):
        kicks = np.zeros((problem.n, 3))
        kicks[:spread] = (lambert_out - launch) / spread
        kicks[-spread:] = lambert_in / spread
        yield np.r_[launch, kicks.ravel()]


def design_low_thrust(design: LowThrustDesign, samples_per_segment: int = 10) -> dict:
    """Minimize propellant for a zero-relative-velocity Mars rendezvous.

    Raises ``PropagationError`` when no thrust-limited solution closes. The
    result is a local optimum. Endpoint defects are reported in km and m/s.
    """
    arrival = design.validate()
    duration = tdb_elapsed_seconds(design.departure_date, arrival)
    earth = get_heliocentric_state("earth", date_to_utc_iso(design.departure_date))
    mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))
    problem = _Transcription(design, earth, mars, duration)
    try:
        lambert = solve_zero_revolution_lambert(
            SUN_MU_KM3_S2, earth.position_km, mars.position_km, duration
        )
        out = (lambert.departure_velocity_km_s - earth.velocity_km_s) / _SPEED
        into = (mars.velocity_km_s - lambert.arrival_velocity_km_s) / _SPEED
        ballistic = float(np.linalg.norm(out) + np.linalg.norm(into)) * _SPEED
    except AstrodynamicsError:
        out = into = np.zeros(3)
        ballistic = None
    best = None
    for guess in _guesses(problem, out, into):
        try:
            fit = _optimize(problem, guess)
            defect = problem.defects(fit.x)
        except (AstrodynamicsError, ValueError, FloatingPointError, np.linalg.LinAlgError):
            continue
        closed = np.linalg.norm(defect) < 1e-6 and problem.limits(fit.x).min() > -1e-5
        if closed and (best is None or fit.fun < best[0].fun):
            best = (fit, defect)
        if closed and fit.success:
            break
    if best is None:
        raise PropagationError(
            "No thrust-limited rendezvous was found. Try more thrust, less mass, a longer "
            "flight, or a higher departure speed."
        )
    fit, defect = best
    return _assemble(
        design, arrival, duration, problem, fit, defect, ballistic, samples_per_segment
    )


def _assemble(design, arrival, duration, problem, fit, defect, ballistic, per_segment):
    kicks = fit.x[3:].reshape(problem.n, 3)
    size = np.linalg.norm(kicks, axis=1)
    exhaust_km_s = STANDARD_GRAVITY_KM_S2 * design.specific_impulse_s
    mass = design.initial_mass_kg * np.exp(-np.r_[0, np.cumsum(size)] * _SPEED / exhaust_km_s)
    throttle = np.clip(size * mass[:-1] / (problem.impulse * design.initial_mass_kg), 0, 1)
    h = duration / problem.n
    times, states = [], []

    def segment(state, k, direction):
        # `state` is a segment boundary; the midpoint kick is applied in flight order.
        base = np.linspace(0, 0.5, per_segment // 2 + 1) * h
        first = propagate_universal(np.tile(state, (len(base), 1)), direction * base, SUN_MU_KM3_S2)
        middle = first[-1].copy()
        middle[3:] += direction * kicks[k] * _SPEED
        second = propagate_universal(
            np.tile(middle, (len(base), 1)), direction * base, SUN_MU_KM3_S2
        )
        return base, first, second

    state = np.r_[problem.start[:3] * AU_KM, (problem.start[3:] + fit.x[:3]) * _SPEED]
    for k in range(problem.half):
        base, first, second = segment(state, k, 1)
        times += [k * h + base[:-1], (k + 0.5) * h + base[:-1]]
        states += [first[:-1], second[:-1]]
        state = second[-1]
    late_t, late = [], []
    state = np.r_[problem.end[:3] * AU_KM, problem.end[3:] * _SPEED]
    for k in reversed(range(problem.half, problem.n)):
        base, first, second = segment(state, k, -1)
        late_t = [(k + 0.5) * h - base[::-1], (k + 1) * h - base[::-1], *late_t]
        late = [second[::-1], first[::-1], *late]
        state = second[-1]
    # Shared segment boundaries and midpoints would repeat; drop each later duplicate.
    t = np.concatenate(times + [late_t[0]] + [a[1:] for a in late_t[1:]])
    y = np.vstack(states + [late[0]] + [a[1:] for a in late[1:]])
    stamps, planets = sample_planets(design.departure_date, t, ("earth", "mars"))
    index = np.minimum((t / h + 1e-9).astype(int), problem.n - 1)
    inside = np.clip(t / h - index, 0, 1)
    return {
        "departure_date": design.departure_date.isoformat(),
        "arrival_date": arrival.isoformat(),
        "elapsed_days": (t / DAY_S).tolist(),
        "epochs_utc": stamps,
        "spacecraft_km": y[:, :3].tolist(),
        "speed_km_s": np.linalg.norm(y[:, 3:], axis=1).tolist(),
        "planets_km": planets,
        "throttle": throttle[index].tolist(),
        "mass_kg": (mass[index] + (mass[index + 1] - mass[index]) * inside).tolist(),
        "thrust_direction": [
            (kick / np.linalg.norm(kick)).tolist() if level > 1e-9 else None
            for kick, level in zip(kicks, throttle, strict=True)
        ],
        "segment_index": index.tolist(),
        "segments": [
            {
                "start_day": k * h / DAY_S,
                "end_day": (k + 1) * h / DAY_S,
                "throttle": float(throttle[k]),
                "delta_v_km_s": float(size[k] * _SPEED),
            }
            for k in range(problem.n)
        ],
        "final_mass_kg": float(mass[-1]),
        "propellant_kg": float(design.initial_mass_kg - mass[-1]),
        "thrust_delta_v_km_s": float(size.sum() * _SPEED),
        "departure_v_inf_km_s": float(np.linalg.norm(fit.x[:3]) * _SPEED),
        "departure_v_inf_vector_km_s": (fit.x[:3] * _SPEED).tolist(),
        "thrusting_days": float(throttle.sum() * h / DAY_S),
        "ballistic_endpoint_delta_v_km_s": ballistic,
        "position_defect_km": float(np.linalg.norm(defect[:3]) * AU_KM),
        "velocity_defect_m_s": float(np.linalg.norm(defect[3:]) * _SPEED * 1000),
        "optimizer_converged": bool(fit.success),
        "frame": HELIOCENTRIC_ICRS,
        "notices": [
            "Locally optimal Sims-Flanagan solution. Another optimum may use less propellant.",
            "Each segment's thrust is one midpoint impulse, so the drawn path has small kinks.",
            "Constant thrust and specific impulse at every solar distance; no outages.",
            "Arrival matches Mars's position and velocity. Mars capture spirals are not included.",
            "Solar gravity only, with approximate built-in planetary ephemerides.",
        ],
    }
