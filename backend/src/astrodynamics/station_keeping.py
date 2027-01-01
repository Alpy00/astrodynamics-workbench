"""Monte Carlo station keeping of a halo orbit or NRHO in the Earth-Moon CR3BP.

Frame and units follow ``cr3bp``: Earth-Moon barycentric rotating axes, non-dimensional
internally; results in km, cm/s and days (one day = 86,400 s).

Control law (Floquet-mode targeting): the periodic orbit's monodromy matrix M has one unstable
multiplier λ with |λ| > 1 (negative for the 9:2 NRHO). With w the left eigenvector of M for λ,
the scalar w·δx measures the unstable part of a deviation δx; it grows by λ every revolution
while the other parts stay bounded. Once per revolution, where the orbit crosses the x-z plane
at apolune, a burn

    Δv = -(w·δx̂) w_v / |w_v|²

removes that part with the smallest possible Δv. δx̂ is the navigation estimate (true
deviation plus Gaussian position and velocity errors); the burn itself has Gaussian magnitude
and pointing errors. Every trial uses the same seed sequence, so results are reproducible.
"""

from copy import deepcopy
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from scipy.integrate import solve_ivp

from astrodynamics import cr3bp
from astrodynamics.exceptions import ValidationError

FAILURE_KM = 5_000.0
SAMPLES_PER_REV = 72
UNCONTROLLED_REVS = 12
_RTOL = 1e-11


@dataclass(frozen=True)
class StationKeepingDesign:
    """Reference orbit, navigation and execution errors, and the Monte Carlo size."""

    point: int = 2
    family: str = "southern-halo"
    period_days: float = cr3bp.NRHO_9_2_PERIOD_DAYS
    revolutions: int = 10
    trials: int = 40
    nav_position_km: float = 1.0
    nav_velocity_cm_s: float = 1.0
    execution_percent: float = 2.0
    pointing_deg: float = 1.0
    seed: int = 7

    def validate(self):
        numbers = [
            self.period_days,
            self.nav_position_km,
            self.nav_velocity_cm_s,
            self.execution_percent,
            self.pointing_deg,
        ]
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Station-keeping inputs must be finite numbers.")
        checks = (
            (self.point in (1, 2), "Choose the L1 or L2 libration point."),
            (self.family in ("northern-halo", "southern-halo"), "Choose a halo family."),
            (1 <= self.period_days <= 20, "Period must be between 1 and 20 days."),
            (2 <= self.revolutions <= 20, "Use 2 to 20 revolutions."),
            (10 <= self.trials <= 100, "Use 10 to 100 Monte Carlo trials."),
            (0 <= self.nav_position_km <= 50, "Position knowledge error must be 0 to 50 km."),
            (0 <= self.nav_velocity_cm_s <= 50, "Velocity knowledge error must be 0 to 50 cm/s."),
            (0 <= self.execution_percent <= 20, "Burn magnitude error must be 0 to 20 %."),
            (0 <= self.pointing_deg <= 10, "Burn pointing error must be 0 to 10°."),
            (0 <= self.seed <= 1_000_000, "Seed must be 0 to 1000000."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)


def unstable_direction(monodromy):
    """Largest multiplier and its left eigenvector (unit norm, real)."""
    values, vectors = np.linalg.eig(np.asarray(monodromy).T)
    k = int(np.argmax(np.abs(values)))
    w = np.real(vectors[:, k])
    return float(np.real(values[k])), w / np.linalg.norm(w)


def control_burn(deviation, w):
    """Minimum-norm Δv that zeroes w·(δx + [0, Δv])."""
    return -(w @ deviation) * w[3:] / (w[3:] @ w[3:])


def _random_unit_perpendicular(vector, rng):
    trial = rng.normal(size=3)
    trial -= (trial @ vector) / (vector @ vector) * vector
    return trial / np.linalg.norm(trial)


def _next_crossing(state, period, direction):
    """Propagate to the next y = 0 crossing in ``direction`` after half a period."""

    def plane(_t, y, _mu):
        return y[1]

    plane.terminal, plane.direction = True, direction
    impact = [cr3bp._impact(cr3bp.MU, "earth"), cr3bp._impact(cr3bp.MU, "moon")]
    first = solve_ivp(
        cr3bp._equations, (0, 0.5 * period), state, method="DOP853", rtol=_RTOL, atol=_RTOL,
        args=(cr3bp.MU,), events=impact, dense_output=True,
    )  # fmt: skip
    if first.status == 1:
        return None, first
    second = solve_ivp(
        cr3bp._equations, (0.5 * period, 1.5 * period), first.y[:, -1], method="DOP853",
        rtol=_RTOL, atol=_RTOL, args=(cr3bp.MU,), events=[plane, *impact], dense_output=True,
    )  # fmt: skip
    if second.status != 1 or not second.t_events[0].size:
        return None, (first, second)
    return (float(second.t_events[0][0]), second.y_events[0][0]), (first, second)


def _path(pieces, end):
    """Sample a revolution from the two dense solutions, in non-dimensional positions."""
    first, second = pieces
    t = np.linspace(0, end, SAMPLES_PER_REV, endpoint=False)
    split = t < first.t[-1]
    return np.hstack([first.sol(t[split])[:3], second.sol(t[~split])[:3]])


def _simulate(design: StationKeepingDesign):
    design.validate()
    orbit = cr3bp.orbit_with_period(design.point, design.family, design.period_days)
    reference = np.array(orbit.state)
    period = orbit.period
    direction = -1.0 if reference[4] < 0 else 1.0
    multiplier, w = unstable_direction(orbit.monodromy)
    length, speed = cr3bp.EARTH_MOON_DISTANCE_KM, cr3bp.to_km_s(1.0)
    nav = np.r_[
        np.full(3, design.nav_position_km / length),
        np.full(3, design.nav_velocity_cm_s * 1e-5 / speed),
    ]
    rng = np.random.default_rng(design.seed)
    burns = np.full((design.trials, design.revolutions), np.nan)  # cm/s
    deviation = np.full((design.trials, design.revolutions + 1), np.nan)  # km
    lost, sample = np.zeros(design.trials, dtype=bool), None
    for trial in range(design.trials):
        state = reference + rng.normal(size=6) * nav  # insertion error of navigation size
        deviation[trial, 0] = np.linalg.norm(state[:3] - reference[:3]) * length
        positions, burn_points = [], []
        for rev in range(design.revolutions):
            estimate = state - reference + rng.normal(size=6) * nav
            command = control_burn(estimate, w)
            size = np.linalg.norm(command)
            executed = command * (1 + rng.normal() * design.execution_percent / 100)
            if size > 0 and design.pointing_deg > 0:
                tilt = np.radians(rng.normal() * design.pointing_deg)
                side = _random_unit_perpendicular(executed, rng)
                executed = np.linalg.norm(executed) * (
                    np.cos(tilt) * executed / np.linalg.norm(executed) + np.sin(tilt) * side
                )
            state = state.copy()
            state[3:] += executed
            burns[trial, rev] = np.linalg.norm(executed) * speed * 1e5
            burn_points.append(state[:3].copy())
            crossing, pieces = _next_crossing(state, period, direction)
            if crossing is None:
                lost[trial] = True
                break
            if trial == 0:
                positions.append(_path(pieces, crossing[0]))
            state = crossing[1]
            off = np.linalg.norm(state[:3] - reference[:3]) * length
            deviation[trial, rev + 1] = off
            if off > FAILURE_KM:
                lost[trial] = True
                break
        if trial == 0:
            sample = (positions, burn_points)
    return orbit, multiplier, w, burns, deviation, lost, sample


def _uncontrolled(orbit, design, nav):
    """Deviation at each apolune crossing with the same insertion error and no burns."""
    reference = np.array(orbit.state)
    rng = np.random.default_rng(design.seed)
    state = reference + rng.normal(size=6) * nav
    direction = -1.0 if reference[4] < 0 else 1.0
    days, off = (
        [0.0],
        [float(np.linalg.norm(state[:3] - reference[:3]) * cr3bp.EARTH_MOON_DISTANCE_KM)],
    )
    elapsed = 0.0
    for _ in range(UNCONTROLLED_REVS):
        crossing, _ = _next_crossing(state, orbit.period, direction)
        if crossing is None:
            break
        elapsed += crossing[0]
        state = crossing[1]
        days.append(float(cr3bp.to_days(elapsed)))
        off.append(float(np.linalg.norm(state[:3] - reference[:3]) * cr3bp.EARTH_MOON_DISTANCE_KM))
        if off[-1] > FAILURE_KM:
            break
    return days, off


def _moon_km(positions):
    shifted = np.array(positions, dtype=float)
    shifted[0] -= 1 - cr3bp.MU
    return np.round(cr3bp.to_km(shifted).T, 1).tolist()


def _percentile(values, q):
    finite = values[np.isfinite(values)]
    return round(float(np.percentile(finite, q)), 4) if finite.size else None


def _mean(values):
    finite = values[np.isfinite(values)]
    return round(float(finite.mean()), 4) if finite.size else None


def _plan(design: StationKeepingDesign):
    orbit, multiplier, w, burns, deviation, lost, sample = _simulate(design)
    length, speed = cr3bp.EARTH_MOON_DISTANCE_KM, cr3bp.to_km_s(1.0)
    nav = np.r_[
        np.full(3, design.nav_position_km / length),
        np.full(3, design.nav_velocity_cm_s * 1e-5 / speed),
    ]
    # A trial lost at its last crossing has all its burns, but it did not hold the orbit.
    totals = np.sum(burns, axis=1)[~lost]
    span_days = design.revolutions * orbit.period_days
    reference = cr3bp.propagate(np.array(orbit.state), orbit.period, samples=181)
    distance = np.linalg.norm(reference.y[:3] - np.array([[1 - cr3bp.MU], [0], [0]]), axis=0)
    finite_burns = burns[np.isfinite(burns)]
    edges = np.histogram_bin_edges(finite_burns, bins=16) if finite_burns.size else np.array([0, 1])
    counts, edges = np.histogram(finite_burns, bins=edges)
    days, off = _uncontrolled(orbit, design, nav)
    positions, burn_points = sample
    return {
        "orbit": {
            "period_days": round(orbit.period_days, 4),
            "perilune_km": round(orbit.perilune_km, 1),
            "apolune_km": round(float(cr3bp.to_km(distance.max())), 1),
            "stability_index": round(orbit.stability, 4),
            "largest_multiplier": round(abs(multiplier), 5),
            "unstable_direction": np.round(w, 6).tolist(),
        },
        "revolutions": design.revolutions,
        "trials": design.trials,
        "failed_trials": int(lost.sum()),
        "per_revolution": {
            "revolution": list(range(1, design.revolutions + 1)),
            "mean_cm_s": [_mean(col) for col in burns.T],
            "p95_cm_s": [_percentile(col, 95) for col in burns.T],
        },
        "deviation": {
            "revolution": list(range(design.revolutions + 1)),
            "mean_km": [_mean(col) for col in deviation.T],
            "p95_km": [_percentile(col, 95) for col in deviation.T],
        },
        "total": {
            "mean_cm_s": round(float(totals.mean()), 3) if totals.size else None,
            "p95_cm_s": round(float(np.percentile(totals, 95)), 3) if totals.size else None,
            "per_year_m_s": round(float(totals.mean()) / 100 * 365.25 / span_days, 4)
            if totals.size
            else None,
            "span_days": round(span_days, 3),
        },
        "histogram": {"counts": counts.tolist(), "edges_cm_s": np.round(edges, 4).tolist()},
        "uncontrolled": {
            "days": np.round(days, 4).tolist(),
            "deviation_km": np.round(off, 3).tolist(),
        },
        "sample": {
            "path_km": _moon_km(np.hstack(positions)) if positions else [],
            "burns_km": _moon_km(np.array(burn_points).T) if burn_points else [],
        },
        "reference_km": _moon_km(reference.y[:3]),
    }


@lru_cache(maxsize=16)
def _cached(design: StationKeepingDesign):
    return _plan(design)


def plan_station_keeping(design: StationKeepingDesign | None = None) -> dict:
    """Monte Carlo of once-per-revolution Floquet-mode station keeping with errors."""
    result = deepcopy(_cached(design or StationKeepingDesign()))
    result["frame"] = (
        "Earth-Moon CR3BP, barycentric rotating axes; positions shown Moon-centred in km. "
        "Δv in cm/s, time in days."
    )
    result["notices"] = [
        "Circular restricted three-body model: no solar gravity, no lunar eccentricity. The "
        "cost of a real spacecraft also depends on both, on gas that leaks from it and on how "
        "well its orbit is known.",
        "Navigation and burn errors are simulated Gaussian draws with a fixed seed.",
        f"A trial fails when the deviation exceeds {FAILURE_KM:,.0f} km at a crossing or the "
        "spacecraft does not return to the plane; the other trials continue.",
    ]
    return result
