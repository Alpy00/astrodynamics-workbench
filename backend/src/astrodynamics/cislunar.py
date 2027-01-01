"""Cislunar periodic-orbit laboratory built on the Earth-Moon CR3BP.

Output frame: Moon-centred Earth-Moon rotating axes. The origin is shifted from the barycentre
to the Moon; x points from Earth to Moon, z along the Moon's orbital angular momentum. Positions
are km, speeds km/s in the rotating frame, times days. See `cr3bp` for the model assumptions.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics import cr3bp
from astrodynamics.earth_labs import EARTH_RADIUS
from astrodynamics.exceptions import ValidationError

FAMILY_NAMES = {
    "lyapunov": "planar Lyapunov",
    "northern-halo": "northern halo",
    "southern-halo": "southern halo",
}
_ORBIT_SAMPLES = 361
_DRIFT_SAMPLES_PER_PERIOD = 90
_DRIFT_LIMIT_KM = 100_000.0
_MANIFOLD_SAMPLES = 110
_WIDE = ((-1.35, 1.35), (-1.2, 1.2), 162, 144)
_NEAR_HALF_WIDTH = 0.28


@dataclass(frozen=True)
class CislunarDesign:
    """Orbit selection and the two sensitivity studies.

    position_percent selects a computed family member, 0 at the libration-point end and 100 at
    the Moon end; period_days, when given, overrides it with an exactly corrected period.
    velocity_error_cm_s is an along-track velocity error at t = 0; manifold_offset_km is the
    displacement along the stable or unstable eigenvector used to start each manifold path.
    """

    point: int = 2
    family: str = "southern-halo"
    position_percent: float = 50.0
    period_days: float | None = cr3bp.NRHO_9_2_PERIOD_DAYS
    velocity_error_cm_s: float = 1.0
    drift_periods: float = 6.0
    manifold_days: float = 20.0
    manifold_count: int = 12
    manifold_offset_km: float = 50.0

    def validate(self):
        numbers = [
            self.position_percent,
            self.velocity_error_cm_s,
            self.drift_periods,
            self.manifold_days,
            self.manifold_offset_km,
        ]
        if self.period_days is not None:
            numbers.append(self.period_days)
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Cislunar inputs must be finite numbers.")
        if self.point not in (1, 2):
            raise ValidationError("Choose the L1 or L2 libration point.")
        if self.family not in cr3bp.FAMILIES:
            raise ValidationError(f"Family must be one of: {', '.join(cr3bp.FAMILIES)}.")
        if not 0 <= self.position_percent <= 100:
            raise ValidationError("Position along the family must be between 0 and 100 %.")
        if self.period_days is not None and not 1 <= self.period_days <= 40:
            raise ValidationError("Period must be between 1 and 40 days.")
        if not 0.01 <= self.velocity_error_cm_s <= 100:
            raise ValidationError("Velocity error must be between 0.01 and 100 cm/s.")
        if not 1 <= self.drift_periods <= 12:
            raise ValidationError("Drift study must cover 1 to 12 orbital periods.")
        if not 1 <= self.manifold_days <= 60:
            raise ValidationError("Manifold paths must run for 1 to 60 days.")
        if not 4 <= self.manifold_count <= 40:
            raise ValidationError("Use 4 to 40 manifold paths per direction.")
        if not 1 <= self.manifold_offset_km <= 500:
            raise ValidationError("Manifold offset must be between 1 and 500 km.")


def _moon_centred(positions):
    """Barycentric non-dimensional positions (3, n) to Moon-centred km (n, 3), to 0.1 km."""
    shifted = np.array(positions, dtype=float)
    shifted[0] -= 1 - cr3bp.MU
    return np.round(cr3bp.to_km(shifted).T, 1)


def _select(design):
    members = cr3bp.family(design.point, design.family)
    if design.period_days is not None:
        orbit = cr3bp.orbit_with_period(design.point, design.family, design.period_days)
        periods = np.array([member.period_days for member in members])
        index = int(np.argmin(np.abs(periods - orbit.period_days)))
        return members, orbit, index
    index = round(design.position_percent / 100 * (len(members) - 1))
    return members, members[index], index


def _drift(orbit, design):
    """Grow an along-track velocity error and compare with the periodic path."""
    state = np.array(orbit.state)
    nominal = cr3bp.propagate(state, orbit.period, samples=_DRIFT_SAMPLES_PER_PERIOD + 1)
    error = design.velocity_error_cm_s * 1e-5 / cr3bp.to_km_s(1.0)
    perturbed_state = state.copy()
    perturbed_state[3:] += error * state[3:] / np.linalg.norm(state[3:])
    # Whole steps only: every sample then has a partner at the same phase of the periodic path.
    count = int(design.drift_periods * _DRIFT_SAMPLES_PER_PERIOD + 1e-9) + 1
    duration = (count - 1) / _DRIFT_SAMPLES_PER_PERIOD * orbit.period
    perturbed = cr3bp.propagate(perturbed_state, duration, samples=count, stop_at_impact=True)
    steps = np.arange(perturbed.t.size) % _DRIFT_SAMPLES_PER_PERIOD
    deviation = cr3bp.to_km(np.linalg.norm(perturbed.y[:3] - nominal.y[:3, steps], axis=0))
    beyond = np.flatnonzero(deviation > _DRIFT_LIMIT_KM)
    keep = int(beyond[0]) + 1 if beyond.size else deviation.size
    days = cr3bp.to_days(perturbed.t[:keep])
    deviation = deviation[:keep]

    def first(limit):
        crossed = np.flatnonzero(deviation >= limit)
        return float(days[crossed[0]]) if crossed.size else None

    growth = orbit.largest_multiplier
    ten_fold = orbit.period_days * np.log(10) / np.log(growth) if growth > 1.001 else None
    return {
        "elapsed_days": days.tolist(),
        "deviation_km": deviation.tolist(),
        "path_km": _moon_centred(perturbed.y[:3, :keep]).tolist(),
        "velocity_error_cm_s": design.velocity_error_cm_s,
        "days_to_100_km": first(100.0),
        "days_to_1000_km": first(1000.0),
        "ten_fold_days": None if ten_fold is None else float(ten_fold),
        "impact": bool(perturbed.status == 1 and not beyond.size),
        "stopped_at_km": _DRIFT_LIMIT_KM,
    }


def _manifolds(orbit, design):
    """Stable and unstable manifold paths seeded along the orbit with the monodromy eigenvectors."""
    monodromy = np.array(orbit.monodromy)
    values, vectors = np.linalg.eig(monodromy)
    largest = int(np.argmax(np.abs(values)))
    if np.abs(values[largest]) < 1.05 or abs(values[largest].imag) > 1e-8:
        return {"available": False, "unstable": [], "stable": []}
    smallest = int(np.argmin(np.abs(values)))
    directions = {"unstable": np.real(vectors[:, largest]), "stable": np.real(vectors[:, smallest])}
    times = np.linspace(0, orbit.period, design.manifold_count, endpoint=False)
    along = _states_with_stm(np.array(orbit.state), orbit.period, times)
    offset = design.manifold_offset_km / cr3bp.EARTH_MOON_DISTANCE_KM
    duration = float(cr3bp.from_days(design.manifold_days))
    result = {"available": True, "unstable": [], "stable": []}
    for kind, vector in directions.items():
        # Unstable paths leave the orbit forward in time; stable paths arrive, so run backward.
        sign_of_time = 1 if kind == "unstable" else -1
        for state, stm in along:
            # The STM carries the eigenvector from t = 0 to this point of the orbit.
            direction = stm @ vector
            direction = direction / np.linalg.norm(direction[:3])
            for side in (1, -1):
                path = cr3bp.propagate(
                    state + side * offset * direction,
                    sign_of_time * duration,
                    samples=_MANIFOLD_SAMPLES,
                    stop_at_impact=True,
                )
                result[kind].append(_moon_centred(path.y[:3]).tolist())
    return result


def _states_with_stm(state, period, times):
    """State and state-transition matrix at each requested time along one period."""
    solution = cr3bp.propagate(state, period, stm=True, times=times)
    return [(column[:6], column[6:].reshape(6, 6)) for column in solution.y.T]


def _zero_velocity_grid(jacobi, x_range, y_range, columns, rows):
    """Rows of '1' where 2Ω(x, y, 0) < C, which the spacecraft cannot reach at this energy."""
    x = np.linspace(*x_range, columns)
    y = np.linspace(*y_range, rows)
    grid_x, grid_y = np.meshgrid(x, y)
    potential = cr3bp.pseudo_potential((grid_x, grid_y, np.zeros_like(grid_x)))
    forbidden = 2 * potential < jacobi
    moon_x = 1 - cr3bp.MU
    return {
        "x_km": [float(cr3bp.to_km(x_range[0] - moon_x)), float(cr3bp.to_km(x_range[1] - moon_x))],
        "y_km": [float(cr3bp.to_km(y_range[0])), float(cr3bp.to_km(y_range[1]))],
        "rows": ["".join("1" if cell else "0" for cell in row) for row in forbidden[::-1]],
    }


def analyze_cislunar_orbit(design: CislunarDesign | None = None):
    """Periodic orbit, family context, error growth, manifolds and zero-velocity regions."""
    design = design or CislunarDesign()
    design.validate()
    members, orbit, index = _select(design)
    state = np.array(orbit.state)
    sampled = cr3bp.propagate(state, orbit.period, samples=_ORBIT_SAMPLES)
    path = _moon_centred(sampled.y[:3])
    distance = np.linalg.norm(path, axis=1)
    speed = cr3bp.to_km_s(np.linalg.norm(sampled.y[3:], axis=0))
    points = cr3bp.libration_points()
    gates = [
        {
            "name": f"L{number}",
            "jacobi": float(cr3bp.jacobi_constant(np.r_[point, 0, 0, 0])),
        }
        for number, point in enumerate(points[:3], start=1)
    ]
    for gate in gates:
        gate["open"] = bool(orbit.jacobi < gate["jacobi"])
    moon_x = 1 - cr3bp.MU
    near = (
        (moon_x - _NEAR_HALF_WIDTH, moon_x + _NEAR_HALF_WIDTH),
        (-_NEAR_HALF_WIDTH, _NEAR_HALF_WIDTH),
        132,
        132,
    )
    return {
        "point": design.point,
        "family": design.family,
        "family_name": FAMILY_NAMES[design.family],
        "orbit": {
            "elapsed_days": cr3bp.to_days(sampled.t).tolist(),
            "path_km": path.tolist(),
            "distance_to_moon_km": distance.tolist(),
            "speed_km_s": speed.tolist(),
            "period_days": orbit.period_days,
            "jacobi": orbit.jacobi,
            "stability": orbit.stability,
            "largest_multiplier": orbit.largest_multiplier,
            "perilune_altitude_km": orbit.perilune_km - cr3bp.MOON_RADIUS_KM,
            "apolune_radius_km": float(distance.max()),
            "max_out_of_plane_km": float(np.abs(path[:, 2]).max()),
            "revolutions_per_synodic_month": cr3bp.SYNODIC_MONTH_DAYS / orbit.period_days,
            "initial_state": {
                "position_km": _moon_centred(state[:3, None])[0].tolist(),
                "velocity_km_s": cr3bp.to_km_s(state[3:]).tolist(),
            },
        },
        "family_members": {
            "period_days": [member.period_days for member in members],
            "stability": [member.stability for member in members],
            "perilune_altitude_km": [
                member.perilune_km - cr3bp.MOON_RADIUS_KM for member in members
            ],
            "jacobi": [member.jacobi for member in members],
            "selected": index,
        },
        "drift": _drift(orbit, design),
        "manifolds": _manifolds(orbit, design),
        "gates": gates,
        "zero_velocity": {
            "wide": _zero_velocity_grid(orbit.jacobi, *_WIDE),
            "near": _zero_velocity_grid(orbit.jacobi, *near),
        },
        "libration_points_km": [
            {"name": f"L{number}", "position_km": _moon_centred(point[:, None])[0].tolist()}
            for number, point in enumerate(points, start=1)
        ],
        "earth_km": _moon_centred(np.array([[-cr3bp.MU], [0.0], [0.0]]))[0].tolist(),
        "earth_radius_km": EARTH_RADIUS,
        "moon_radius_km": cr3bp.MOON_RADIUS_KM,
        "units": {
            "length_km": cr3bp.EARTH_MOON_DISTANCE_KM,
            "time_days": float(cr3bp.to_days(1.0)),
            "mass_ratio": cr3bp.MU,
        },
        "frame": (
            "Moon-centred Earth-Moon rotating axes: x from Earth towards the Moon, z along the "
            "Moon's orbital angular momentum. Positions in km, rotating-frame speeds in km/s."
        ),
        "notices": [
            "Circular restricted three-body model: the Moon moves on a circle of 384,400 km, "
            "Earth and Moon are point masses and the Sun is ignored. In the real ephemeris "
            "these orbits are only nearly periodic and need small correction burns.",
            "Families are computed by differential correction and pseudo-arclength "
            "continuation. They stop 250 km above the Moon or where the closest approach "
            "starts to grow again.",
            "The stability index is (|lambda|max + 1/|lambda|max)/2 of the monodromy matrix. "
            "A value of 1 means linearly stable.",
            "The velocity error is applied once along the direction of motion. Deviation is "
            "measured from the periodic orbit at the same time and stops at 100,000 km.",
            "Manifold paths start a fixed distance from the orbit along the linear "
            "eigenvector and stop at an Earth or Moon impact.",
            "The zero-velocity map is a slice in the Moon's orbital plane (z = 0).",
        ],
    }
