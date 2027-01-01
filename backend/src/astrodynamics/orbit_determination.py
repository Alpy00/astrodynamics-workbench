"""Batch least-squares orbit determination from simulated ground-station tracking.

Model
-----
* Axes: Earth-centred, mean equator and equinox of the epoch, held fixed (as in the other
  Earth-orbit laboratories). Positions are km, velocities km/s, time SI seconds after epoch.
* Truth: two-body motion, optionally with J2, from the user's orbit. The estimator always
  uses two-body motion, so the J2 option shows what an unmodelled force does to a fit.
* Stations: WGS84 sites rotated with IAU 2006/2000A (ERFA c2t06a), UT1 approximated by UTC,
  no polar motion. A station tracks while the satellite is above its elevation mask.
* Measurements: two-way range and range rate, simulated from the truth with independent
  Gaussian noise from a fixed seed. Light time, troposphere, ionosphere and station biases
  are left out.
* Estimator: weighted Gauss-Newton (batch least squares) for the epoch state. The
  measurement partials are chained with the Kepler state transition matrix. The covariance
  (HᵀWH)⁻¹ is mapped forward with the same matrix.
"""

from copy import deepcopy
from dataclasses import dataclass, fields
from functools import lru_cache

import erfa
import numpy as np
from astropy.time import TimeDelta
from scipy.integrate import solve_ivp

from astrodynamics.earth_labs import (
    EARTH_MU,
    FRAME,
    EarthOrbit,
    epoch_rotation,
    j2_acceleration,
    parse_epoch,
)
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation, station_observables
from astrodynamics.kepler import propagate_universal, transition_matrices

# Approximate public coordinates of real tracking sites (±0.1°); heights in km.
STATIONS = {
    "kiruna": ("Kiruna, Sweden", 67.857, 20.964, 0.40),
    "svalbard": ("Svalbard, Norway", 78.230, 15.400, 0.50),
    "usuda": ("Usuda, Japan", 36.133, 138.362, 1.46),
    "canberra": ("Canberra, Australia", -35.401, 148.982, 0.69),
    "madrid": ("Madrid, Spain", 40.431, -4.248, 0.83),
    "goldstone": ("Goldstone, USA", 35.426, -116.890, 1.00),
    "hartebeesthoek": ("Hartebeesthoek, South Africa", -25.887, 27.707, 1.42),
    "santiago": ("Santiago, Chile", -33.151, -70.667, 0.72),
}
UNKNOWN_KM = 1000.0  # a 1-sigma error beyond this is no longer a linear error
MAX_ITERATIONS = 20
CONVERGED_KM = 1e-7
PREDICTION_SAMPLES = 961
MAX_MEASUREMENTS = 4000


@dataclass(frozen=True)
class TrackingDesign:
    """Orbit, tracking span, stations, noise, a-priori error and the truth model."""

    perigee_altitude_km: float = 500.0
    apogee_altitude_km: float = 520.0
    inclination_deg: float = 97.4
    raan_deg: float = 30.0
    argument_of_periapsis_deg: float = 0.0
    true_anomaly_deg: float = 0.0
    epoch_utc: str = "2027-03-01T00:00:00Z"
    tracking_hours: float = 24.0
    prediction_hours: float = 24.0
    stations: tuple[str, ...] = ("kiruna", "svalbard")
    measurements: str = "range-and-rate"
    range_sigma_m: float = 5.0
    range_rate_sigma_mm_s: float = 1.0
    interval_s: float = 30.0
    min_elevation_deg: float = 10.0
    initial_error_km: float = 5.0
    initial_error_m_s: float = 5.0
    truth_j2: bool = False
    seed: int = 1

    def orbit(self):
        names = {f.name for f in fields(EarthOrbit)}
        values = {k: getattr(self, k) for k in names if hasattr(self, k)}
        return EarthOrbit(**values, duration_hours=self.tracking_hours + self.prediction_hours)

    def validate(self):
        orbit = self.orbit().validate()
        numbers = np.array(
            [
                self.tracking_hours,
                self.prediction_hours,
                self.range_sigma_m,
                self.range_rate_sigma_mm_s,
                self.interval_s,
                self.min_elevation_deg,
                self.initial_error_km,
                self.initial_error_m_s,
            ]
        )
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Tracking inputs must be finite numbers.")
        checks = (
            (1 <= self.tracking_hours <= 72, "Tracking span must be 1 to 72 hours."),
            (0 <= self.prediction_hours <= 96, "Prediction span must be 0 to 96 hours."),
            (self.apogee_altitude_km <= 40_000, "Apogee must be at most 40000 km."),
            (
                len(self.stations) >= 1 and set(self.stations) <= set(STATIONS),
                "Choose at least one known station.",
            ),
            (
                self.measurements in ("range-and-rate", "range", "range-rate"),
                "Measurements must be range-and-rate, range or range-rate.",
            ),
            (0.01 <= self.range_sigma_m <= 1000, "Range noise must be 0.01 to 1000 m."),
            (
                0.001 <= self.range_rate_sigma_mm_s <= 1000,
                "Range-rate noise must be 0.001 to 1000 mm/s.",
            ),
            (5 <= self.interval_s <= 600, "Measurement interval must be 5 to 600 s."),
            (0 <= self.min_elevation_deg <= 45, "Elevation mask must be 0 to 45°."),
            (0 <= self.initial_error_km <= 100, "Initial position error must be 0 to 100 km."),
            (0 <= self.initial_error_m_s <= 100, "Initial velocity error must be 0 to 100 m/s."),
            (0 <= self.seed <= 1_000_000, "Seed must be 0 to 1000000."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        return orbit


def _initial_state(orbit: EarthOrbit):
    return np.hstack(orbit.kepler(np.array([0.0])).positions_km), np.hstack(
        orbit.kepler(np.array([0.0])).velocities_km_s
    )


def truth_states(design: TrackingDesign, times):
    """True (n, 6) states at ``times`` (s), two-body or two-body + J2 (DOP853, rtol 1e-12)."""
    orbit = design.orbit()
    r0, v0 = _initial_state(orbit)
    state = np.r_[r0, v0]
    if not design.truth_j2:
        return propagate_universal(np.repeat(state[None], len(times), 0), times, EARTH_MU)

    def rhs(_t, y):
        r = y[:3]
        return np.r_[y[3:], -EARTH_MU * r / np.linalg.norm(r) ** 3 + j2_acceleration(r)]

    solution = solve_ivp(
        rhs, (0, times[-1]), state, method="DOP853", rtol=1e-12, atol=1e-12, t_eval=times
    )
    return solution.y.T


def station_states(design: TrackingDesign, station: GroundStation, times):
    """Station position (km) and velocity (km/s) in mean-of-epoch axes, and ITRS rotations."""
    epoch = _epoch(design)
    ecef = station.ecef()

    def rotations(seconds):
        moments = epoch.tt + TimeDelta(seconds, format="sec", scale="tt")
        tt, utc = moments.tt, moments.utc
        return erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)

    precession = epoch_rotation(design.orbit())
    c2t = rotations(times)
    position = np.einsum("ij,njk,k->ni", precession, np.transpose(c2t, (0, 2, 1)), ecef)
    ahead = np.einsum(
        "ij,njk,k->ni", precession, np.transpose(rotations(times + 1.0), (0, 2, 1)), ecef
    )
    behind = np.einsum(
        "ij,njk,k->ni", precession, np.transpose(rotations(times - 1.0), (0, 2, 1)), ecef
    )
    return position, (ahead - behind) / 2.0, c2t, precession


def _epoch(design):
    return parse_epoch(design.epoch_utc)


def observe(states, station_position, station_velocity):
    """Range (km), range rate (km/s) and the line-of-sight unit vectors."""
    offset = states[:, :3] - station_position
    motion = states[:, 3:] - station_velocity
    distance = np.linalg.norm(offset, axis=1)
    unit = offset / distance[:, None]
    return distance, np.sum(unit * motion, axis=1), unit, motion


def partials(states, station_position, station_velocity):
    """d(range)/d(state) and d(range rate)/d(state), each (n, 6)."""
    distance, rate, unit, motion = observe(states, station_position, station_velocity)
    zeros = np.zeros_like(unit)
    d_range = np.hstack((unit, zeros))
    d_rate = np.hstack(((motion - rate[:, None] * unit) / distance[:, None], unit))
    return d_range, d_rate


def _tracking(design: TrackingDesign):
    """Simulated measurements: rows of (time, station index, kind, value, sigma)."""
    span = design.tracking_hours * 3600
    times = np.arange(0.0, span + 1e-9, design.interval_s)
    truth = truth_states(design, times)
    rng = np.random.default_rng(design.seed)
    rows, passes, geometry = [], [], {}
    for index, key in enumerate(design.stations):
        name, lat, lon, height = STATIONS[key]
        station = GroundStation(lat, lon, height, design.min_elevation_deg).validate()
        position, velocity, c2t, precession = station_states(design, station, times)
        ecef = np.einsum("nij,nj->ni", c2t, truth[:, :3] @ precession)
        elevation, _, _ = station_observables(ecef, station)
        visible = elevation >= design.min_elevation_deg
        geometry[key] = (position, velocity)
        if not visible.any():
            continue
        edges = np.flatnonzero(np.diff(np.r_[0, visible.astype(int), 0]))
        for start, end in zip(edges[::2], edges[1::2], strict=True):
            passes.append(
                {
                    "station": name,
                    "start_h": round(float(times[start]) / 3600, 4),
                    "end_h": round(float(times[end - 1]) / 3600, 4),
                    "max_elevation_deg": round(float(elevation[start:end].max()), 2),
                    "count": int(end - start),
                }
            )
        sel = np.flatnonzero(visible)
        distance, rate, _, _ = observe(truth[sel], position[sel], velocity[sel])
        if design.measurements in ("range-and-rate", "range"):
            sigma = design.range_sigma_m / 1000
            noise = rng.normal(0, sigma, len(sel))
            rows += [
                (times[i], index, 0, d + n, sigma)
                for i, d, n in zip(sel, distance, noise, strict=True)
            ]
        if design.measurements in ("range-and-rate", "range-rate"):
            sigma = design.range_rate_sigma_mm_s / 1e6
            noise = rng.normal(0, sigma, len(sel))
            rows += [
                (times[i], index, 1, r + n, sigma) for i, r, n in zip(sel, rate, noise, strict=True)
            ]
    if len(rows) > MAX_MEASUREMENTS:
        raise ValidationError(
            f"{len(rows)} measurements exceed the limit of {MAX_MEASUREMENTS}; use a longer "
            "interval or a shorter tracking span."
        )
    data = np.array(rows, dtype=float).reshape(-1, 5)
    return data[np.argsort(data[:, 0], kind="stable")], passes, geometry, times, truth


def _station_at(geometry, design, time, index):
    """Station state at a measurement time on the regular tracking grid."""
    position, velocity = geometry[design.stations[index]]
    step = round(time / design.interval_s)
    return position[step], velocity[step]


def rtn(state):
    r, v = state[:3], state[3:]
    radial = r / np.linalg.norm(r)
    normal = np.cross(r, v)
    normal /= np.linalg.norm(normal)
    return np.vstack((radial, np.cross(normal, radial), normal))


def knowledge(design, rows, times, moments, transitions, states):
    """1-sigma position uncertainty (m, RTN) at ``moments`` from the tracking done until then.

    ``rows`` are the weighted measurement partials at epoch, in time order. The first guess
    enters as a Gaussian prior, so the answer exists before the first pass.
    """
    units = np.array([1.0, 1.0, 1.0, 1e-3, 1e-3, 1e-3])  # km and m/s keep the matrix balanced
    scaled = rows * units
    collected = np.cumsum(np.einsum("ni,nj->nij", scaled, scaled), axis=0)
    collected = np.concatenate((np.zeros((1, 6, 6)), collected))
    guess = np.repeat([max(design.initial_error_km, 1e-3), max(design.initial_error_m_s, 1e-3)], 3)
    prior = np.diag(3 / guess**2)  # the stated error is the length of a 3-vector
    information = prior + collected[np.searchsorted(times, moments, side="right")]
    covariance = np.linalg.inv(information) * np.outer(units, units)
    result = []
    for phi, p, state in zip(transitions, covariance, states, strict=True):
        basis = rtn(state) @ phi[:3]
        result.append(np.sqrt(np.diag(basis @ p @ basis.T)) * 1000)
    return np.array(result)


def _scene(design: TrackingDesign, states, moments, known):
    """Earth-fixed satellite path (km), stations, and which of them track at each moment.

    ``known`` is the 1-sigma position uncertainty (m, RTN) from the tracking done until then.
    """
    result = {
        "hours": np.round(moments / 3600, 4).tolist(),
        "known_to_m": np.round(np.linalg.norm(known, axis=1), 3).tolist(),
        "stations": [],
        "position_km": None,
    }
    for key in design.stations:
        name, lat, lon, height = STATIONS[key]
        station = GroundStation(lat, lon, height, design.min_elevation_deg)
        _, _, c2t, precession = station_states(design, station, moments)
        fixed = np.einsum("nij,nj->ni", c2t, states[:, :3] @ precession)
        elevation, _, _ = station_observables(fixed, station)
        seen = (elevation >= design.min_elevation_deg) & (moments <= design.tracking_hours * 3600)
        result["position_km"] = np.round(fixed, 1).tolist()
        result["stations"].append(
            {
                "name": name.split(",")[0],
                "position_km": np.round(station.ecef(), 1).tolist(),
                "tracking": seen.tolist(),
            }
        )
    return result


def _estimate(design: TrackingDesign):
    orbit = design.validate()
    data, passes, geometry, _, truth = _tracking(design)
    if len(data) < 6:
        raise ValidationError(
            f"Only {len(data)} measurements: the stations see too little of this orbit. Add "
            "stations, lower the elevation mask or track longer."
        )
    times = data[:, 0]
    stations = data[:, 1].astype(int)
    kinds = data[:, 2].astype(int)
    position = np.array(
        [_station_at(geometry, design, t, i)[0] for t, i in zip(times, stations, strict=True)]
    )
    velocity = np.array(
        [_station_at(geometry, design, t, i)[1] for t, i in zip(times, stations, strict=True)]
    )
    weights = 1 / data[:, 4]
    true0 = truth[0]
    rng = np.random.default_rng(design.seed + 7919)
    direction_r, direction_v = rng.normal(size=3), rng.normal(size=3)
    guess = (
        true0
        + np.r_[
            design.initial_error_km * direction_r / np.linalg.norm(direction_r),
            design.initial_error_m_s / 1000 * direction_v / np.linalg.norm(direction_v),
        ]
    )

    def linearize(x, subset):
        states = propagate_universal(np.repeat(x[None], subset.sum(), 0), times[subset], EARTH_MU)
        distance, rate, _, _ = observe(states, position[subset], velocity[subset])
        residual = data[subset, 3] - np.where(kinds[subset] == 0, distance, rate)
        return states, residual * weights[subset]

    def fit(x, subset, history):
        """Levenberg-Marquardt (damped Gauss-Newton) on the measurements in ``subset``."""
        root = None
        damping = 1e-6
        for _ in range(MAX_ITERATIONS):
            states, b = linearize(x, subset)
            rms = float(np.sqrt(np.mean(b**2)))
            history.append(rms)
            phi = transition_matrices(np.repeat(x[None], subset.sum(), 0), times[subset], EARTH_MU)
            d_range, d_rate = partials(states, position[subset], velocity[subset])
            local = np.where(kinds[subset][:, None] == 0, d_range, d_rate)
            a = np.einsum("ni,nij->nj", local, phi) * weights[subset][:, None]
            # Scale columns so position and velocity partials are comparable before solving.
            scale = np.linalg.norm(a, axis=0)
            scaled = a / scale
            _, singular, rows = np.linalg.svd(scaled, full_matrices=False)
            if singular[-1] < 1e-12 * singular[0]:
                raise ValidationError(
                    "The tracking cannot determine all six orbit elements. Add another "
                    "station, add range rate or track longer."
                )
            normal = scaled.T @ scaled
            # A square root of the covariance: root @ root.T. It keeps every variance positive,
            # also when a short arc leaves the normal matrix too ill-conditioned to invert.
            root = rows.T / singular / scale[:, None]
            gradient = scaled.T @ b
            # Levenberg-Marquardt: raise the damping until a step lowers the residual.
            accepted = False
            for _ in range(14):
                damped = normal + damping * np.diag(np.diag(normal))
                step = np.linalg.solve(damped, gradient) / scale
                _, trial = linearize(x + step, subset)
                if np.all(np.isfinite(trial)) and np.sqrt(np.mean(trial**2)) <= rms * (1 + 1e-9):
                    accepted = True
                    damping = max(damping / 10, 1e-9)
                    break
                damping *= 10
            if not accepted:
                break
            x = x + step
            if max(np.linalg.norm(step[:3]), np.linalg.norm(step[3:]) * 1e3) < CONVERGED_KM:
                break
        return x, root

    # Grow the arc pass by pass: a short arc keeps the first fit nearly linear.
    ends = sorted({row["end_h"] * 3600 for row in passes})
    arcs = [ends[k] for k in range(1, len(ends), max(1, len(ends) // 6))] + [times[-1]]
    x = guess.copy()
    history = []
    arcs = sorted(set(arcs))
    for end in arcs:
        subset = times <= end + 1e-6
        if subset.sum() < 6:
            continue
        try:
            x, root = fit(x, subset, history)
        except ValidationError:
            # An early arc can be too short to fix all six elements; only the full arc must.
            if end == arcs[-1]:
                raise
    _, final_b = linearize(x, np.ones(len(times), dtype=bool))
    history.append(float(np.sqrt(np.mean(final_b**2))))
    states = propagate_universal(np.repeat(x[None], len(times), 0), times, EARTH_MU)
    distance, rate, _, _ = observe(states, position, velocity)
    final = data[:, 3] - np.where(kinds == 0, distance, rate)
    if history[-1] > 1e4 or not np.all(np.isfinite(root)):
        raise ValidationError(
            "The fit did not converge from this first guess with this tracking. Reduce the "
            "first-guess error, add a station or track longer."
        )
    if np.linalg.norm(root[:3]) > UNKNOWN_KM:
        raise ValidationError(
            f"{len(data)} measurements in {len(passes)} "
            f"{'pass' if len(passes) == 1 else 'passes'} do not fix the orbit: many different "
            "orbits fit them equally well. Track longer or add a station."
        )
    basis = rtn(true0)
    error = x - true0
    span = design.tracking_hours * 3600
    end = span + design.prediction_hours * 3600
    future = np.linspace(0, end, PREDICTION_SAMPLES)
    predicted_states = propagate_universal(np.repeat(x[None], len(future), 0), future, EARTH_MU)
    true_future = truth_states(design, future)
    phi = transition_matrices(np.repeat(x[None], len(future), 0), future, EARTH_MU)
    sigma = []
    actual = []
    for k in range(len(future)):
        b = rtn(predicted_states[k])
        sigma.append(np.linalg.norm(b @ phi[k][:3] @ root, axis=1) * 1000)
        actual.append(b @ (predicted_states[k, :3] - true_future[k, :3]) * 1000)
    sigma, actual = np.array(sigma), np.array(actual)
    fitted = propagate_universal(np.repeat(x[None], len(times), 0), times, EARTH_MU)
    d_range, d_rate = partials(fitted, position, velocity)
    local = np.where(kinds[:, None] == 0, d_range, d_rate)
    to_epoch = transition_matrices(np.repeat(x[None], len(times), 0), times, EARTH_MU)
    rows = np.einsum("ni,nij->nj", local, to_epoch) * weights[:, None]
    # Fine enough to draw round laps: 48 samples each, within a limit for long studies.
    count = int(np.clip(np.ceil(end / orbit.period_s * 48), 240, 1800)) + 1
    moments = np.linspace(0, end, count)
    start = np.repeat(x[None], count, 0)
    known = knowledge(
        design,
        rows,
        times,
        moments,
        transition_matrices(start, moments, EARTH_MU),
        propagate_universal(start, moments, EARTH_MU),
    )
    epoch_sigma = np.linalg.norm(basis @ root[:3], axis=1) * 1000
    epoch_sigma_v = np.linalg.norm(basis @ root[3:], axis=1) * 1e6
    names = [STATIONS[key][0] for key in design.stations]
    scale = np.where(kinds == 0, 1000.0, 1e6)
    normalized = final * weights
    return {
        "measurements": len(data),
        "passes": passes,
        "iterations": len(history) - 1,
        "rms_history": [round(v, 4) for v in history],
        "final_rms": round(history[-1], 4),
        "estimate_error": {
            "position_rtn_m": np.round(basis @ error[:3] * 1000, 3).tolist(),
            "velocity_rtn_mm_s": np.round(basis @ error[3:] * 1e6, 3).tolist(),
            "position_m": round(float(np.linalg.norm(error[:3]) * 1000), 3),
            "velocity_mm_s": round(float(np.linalg.norm(error[3:]) * 1e6), 3),
            "initial_position_m": round(float(np.linalg.norm(guess[:3] - true0[:3]) * 1000), 1),
            "initial_velocity_mm_s": round(float(np.linalg.norm(guess[3:] - true0[3:]) * 1e6), 1),
        },
        "sigma_epoch": {
            "position_rtn_m": np.round(epoch_sigma, 3).tolist(),
            "velocity_rtn_mm_s": np.round(epoch_sigma_v, 3).tolist(),
        },
        "residuals": {
            "hours": np.round(times / 3600, 5).tolist(),
            "station": [names[i] for i in stations],
            "kind": ["range" if k == 0 else "range-rate" for k in kinds],
            "value": np.round(final * scale, 4).tolist(),
            "normalized": np.round(normalized, 4).tolist(),
        },
        "prediction": {
            "hours": np.round(future / 3600, 4).tolist(),
            "sigma_rtn_m": np.round(sigma, 3).tolist(),
            "error_rtn_m": np.round(actual, 3).tolist(),
            "tracking_end_h": design.tracking_hours,
        },
        "scene": _scene(design, truth_states(design, moments), moments, known),
        "estimated_state_km_km_s": np.round(x, 9).tolist(),
        "true_state_km_km_s": np.round(true0, 9).tolist(),
        "orbit_period_min": round(orbit.period_s / 60, 3),
        "stations": names,
    }


@lru_cache(maxsize=16)
def _cached(design: TrackingDesign):
    return _estimate(design)


def determine_orbit(design: TrackingDesign | None = None) -> dict:
    """Simulate tracking, fit the epoch state by batch least squares and predict its error."""
    result = deepcopy(_cached(design or TrackingDesign()))
    result["frame"] = (
        f"{FRAME}. Positions km, velocities km/s; RTN = radial, along-track, cross-track."
    )
    result["notices"] = [
        "Measurements are simulated from the truth with Gaussian noise and a fixed seed; they "
        "are not real tracking data.",
        "No light time, atmospheric delay, station bias or clock error is modelled.",
        "The estimator uses two-body motion. With J2 in the truth the fit absorbs the "
        "unmodelled force and its prediction error grows quickly.",
        "Station sites are approximate public coordinates of real tracking stations.",
    ]
    return result
