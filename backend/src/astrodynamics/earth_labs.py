"""Earth-orbit teaching laboratories: Kepler comparison and selectable perturbations.

Units: km, km/s, s and radians internally; UI angles use degrees. Altitude inputs
are radial distances above the WGS84 equatorial radius, not geodetic heights.
The inertial axes are the mean equator/equinox of the initial epoch, held fixed.
"""

from dataclasses import dataclass
from datetime import UTC, datetime

import astropy.units as u
import erfa
import numpy as np
from astropy.coordinates import get_body_barycentric_posvel
from astropy.time import Time, TimeDelta
from scipy.integrate import solve_ivp
from scipy.interpolate import CubicSpline

from astrodynamics.constants import SUN_MU_KM3_S2
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.kepler import propagate_elliptic_elements

EARTH_MU = 398600.4418
EARTH_RADIUS = 6378.137  # WGS84 equatorial, km
EARTH_J2 = 1.082629821313e-3  # WGS84 dynamical form factor
EARTH_OMEGA = 7.292115e-5  # rad/s, rigid atmosphere approximation
MOON_MU = 4902.800066
STOP_ALTITUDE = 120.0
FRAME = "Earth-centered inertial; mean equator/equinox of initial epoch, held fixed"


@dataclass(frozen=True)
class EarthOrbit:
    """Bounded educational Earth orbit; UTC epoch and SI elapsed duration."""

    perigee_altitude_km: float = 400
    apogee_altitude_km: float = 600
    inclination_deg: float = 51.6
    raan_deg: float = 40
    argument_of_periapsis_deg: float = 20
    true_anomaly_deg: float = 0
    duration_hours: float = 24
    samples: int = 721
    epoch_utc: str = "2026-09-05T00:00:00Z"

    def validate(self):
        values = [
            self.perigee_altitude_km,
            self.apogee_altitude_km,
            self.inclination_deg,
            self.raan_deg,
            self.argument_of_periapsis_deg,
            self.true_anomaly_deg,
            self.duration_hours,
        ]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Orbit inputs must be finite.")
        if not 150 <= self.perigee_altitude_km <= self.apogee_altitude_km <= 100000:
            raise ValidationError("Require 150 km <= perigee <= apogee <= 100000 km.")
        if not 0 <= self.inclination_deg <= 180:
            raise ValidationError("Inclination must be between 0 and 180 degrees.")
        if (
            not 0.1 <= self.duration_hours <= 168
            or not isinstance(self.samples, (int, np.integer))
            or not 121 <= self.samples <= 1441
        ):
            raise ValidationError("Duration: 0.1-168 hours; plot samples: 121-1441.")
        epoch = parse_epoch(self.epoch_utc)
        # ymdhms accepts an end instant inside a UTC leap second; datetime does not.
        if (epoch + TimeDelta(self.duration_hours * 3600, format="sec")).ymdhms.year > 2099:
            raise ValidationError("End epoch must remain within 1972-2099.")
        return self

    @property
    def a(self):
        return EARTH_RADIUS + (self.perigee_altitude_km + self.apogee_altitude_km) / 2

    @property
    def e(self):
        return (self.apogee_altitude_km - self.perigee_altitude_km) / (2 * self.a)

    @property
    def period_s(self):
        return 2 * np.pi * np.sqrt(self.a**3 / EARTH_MU)

    def kepler(self, times):
        return propagate_elliptic_elements(
            self.a,
            self.e,
            *np.radians(
                [
                    self.inclination_deg,
                    self.raan_deg,
                    self.argument_of_periapsis_deg,
                    self.true_anomaly_deg,
                ]
            ),
            times,
            EARTH_MU,
        )


def parse_epoch(value: str) -> Time:
    """Parse a timezone-aware UTC boundary without downloading Earth orientation data."""
    try:
        epoch = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if epoch.tzinfo is None:
            raise ValueError("timezone required")
        epoch = epoch.astimezone(UTC)
        if not 1972 <= epoch.year <= 2099:
            raise ValueError("timezone and supported year required")
        return Time(epoch.astimezone(UTC), scale="utc")
    except (TypeError, ValueError) as exc:
        raise ValidationError("Epoch must include a timezone and be within 1972-2099.") from exc


def epoch_rotation(orbit: EarthOrbit):
    """IAU 2006 frame bias/precession: GCRS axes to fixed mean axes of epoch."""
    tt = parse_epoch(orbit.epoch_utc).tt
    return erfa.pmat06(tt.jd1, tt.jd2)


def j2_acceleration(position):
    """Unnormalized zonal J2 acceleration in km/s², pole along fixed inertial +Z."""
    r = np.asarray(position, dtype=float)
    radius = np.linalg.norm(r)
    z2 = (r[2] / radius) ** 2
    return (
        1.5
        * EARTH_J2
        * EARTH_MU
        * EARTH_RADIUS**2
        / radius**5
        * r
        * np.array([5 * z2 - 1, 5 * z2 - 1, 5 * z2 - 3])
    )


def third_body_acceleration(position, body_position, body_mu):
    """Direct minus indirect third-body acceleration in common geocentric axes, km/s²."""
    offset = body_position - position
    return body_mu * (
        offset / np.linalg.norm(offset) ** 3 - body_position / np.linalg.norm(body_position) ** 3
    )


def drag_acceleration(position, velocity, cd_area_mass, density_400, scale_height):
    """Co-rotating illustrative exponential atmosphere; Cd*A/m m²/kg, density kg/m³.

    rho(h)=rho400 exp(-(h-400)/H); h and H are km. Convert velocity to m/s,
    calculate acceleration in m/s², then divide by 1000. Not a space-weather model.
    """
    altitude = np.linalg.norm(position) - EARTH_RADIUS
    density = density_400 * np.exp(np.clip(-(altitude - 400) / scale_height, -700, 30))
    relative_m_s = (velocity - np.cross([0, 0, EARTH_OMEGA], position)) * 1000
    return -0.5 * density * cd_area_mass * np.linalg.norm(relative_m_s) * relative_m_s / 1000


def _body_interpolator(orbit, body):
    times = np.linspace(
        0, orbit.duration_hours * 3600, max(4, int(np.ceil(orbit.duration_hours * 2)) + 1)
    )
    epochs = parse_epoch(orbit.epoch_utc).tt + TimeDelta(times, format="sec", scale="tt")
    earth, _ = get_body_barycentric_posvel("earth", epochs, ephemeris="builtin")
    other, _ = get_body_barycentric_posvel(body, epochs, ephemeris="builtin")
    # Newtonian geocentric ICRS-parallel vectors; relativity is not modelled.
    vectors = (other.xyz - earth.xyz).to_value(u.km).T @ epoch_rotation(orbit).T
    return CubicSpline(times, vectors, axis=0)


def integrate_earth(
    orbit,
    *,
    j2=False,
    drag=False,
    moon=False,
    sun=False,
    cd_area_mass=0.022,
    density_400=4e-12,
    scale_height=60.0,
    rtol=1e-10,
):
    """DOP853 integration with an exact terminal event at 120 km radial altitude."""
    orbit.validate()
    if not 1e-12 <= rtol <= 1e-6:
        raise ValidationError("Relative tolerance must be in [1e-12, 1e-6].")
    if not np.all(np.isfinite([cd_area_mass, density_400, scale_height])):
        raise ValidationError("Atmospheric parameters must be finite.")
    if not (0 < cd_area_mass <= 10 and 0 < density_400 <= 1e-9 and 10 <= scale_height <= 200):
        raise ValidationError("Atmospheric parameters are outside the educational model range.")
    bodies = []
    if moon:
        bodies.append((MOON_MU, _body_interpolator(orbit, "moon")))
    if sun:
        bodies.append((SUN_MU_KM3_S2, _body_interpolator(orbit, "sun")))
    state = orbit.kepler(np.array([0.0]))
    initial = np.r_[state.positions_km[0], state.velocities_km_s[0]]

    def derivative(t, y):
        r, v = y[:3], y[3:]
        acceleration = -EARTH_MU * r / np.linalg.norm(r) ** 3
        if j2:
            acceleration += j2_acceleration(r)
        if drag:
            acceleration += drag_acceleration(r, v, cd_area_mass, density_400, scale_height)
        for mu, interpolate in bodies:
            acceleration += third_body_acceleration(r, interpolate(t), mu)
        return np.r_[v, acceleration]

    def altitude_floor(_t, y):
        return np.linalg.norm(y[:3]) - EARTH_RADIUS - STOP_ALTITUDE

    altitude_floor.terminal = True
    altitude_floor.direction = -1
    solution = solve_ivp(
        derivative,
        (0, orbit.duration_hours * 3600),
        initial,
        method="DOP853",
        rtol=rtol,
        atol=rtol * 1e-2,
        max_step=min(120.0, orbit.period_s / 40),
        dense_output=True,
        events=altitude_floor,
    )
    if not solution.success:
        raise PropagationError(f"Earth-orbit integration failed: {solution.message}")
    end = float(solution.t[-1])
    times = np.linspace(0, end, orbit.samples)
    states = solution.sol(times).T
    if not np.all(np.isfinite(states)):
        raise PropagationError("Integration returned nonfinite states.")
    return times, states, bool(len(solution.t_events[0]))


def state_history(positions, velocities):
    """Physical diagnostics; Kepler energy is not conserved with general perturbations."""
    radii = np.linalg.norm(positions, axis=1)
    speeds = np.linalg.norm(velocities, axis=1)
    h = np.cross(positions, velocities)
    hn = np.linalg.norm(h, axis=1)
    energy = speeds**2 / 2 - EARTH_MU / radii
    eccentricity = np.linalg.norm(
        np.cross(velocities, h) / EARTH_MU - positions / radii[:, None], axis=1
    )
    node = np.column_stack((-h[:, 1], h[:, 0]))
    equatorial = np.linalg.norm(node, axis=1) / hn < 1e-8
    raan = np.degrees(np.unwrap(np.arctan2(node[:, 1], node[:, 0])))
    return {
        "radius_km": radii.tolist(),
        "altitude_km": (radii - EARTH_RADIUS).tolist(),
        "speed_km_s": speeds.tolist(),
        "energy_km2_s2": energy.tolist(),
        "angular_momentum_km2_s": hn.tolist(),
        "semi_major_axis_km": (-EARTH_MU / (2 * energy)).tolist(),
        "eccentricity": eccentricity.tolist(),
        "inclination_deg": np.degrees(
            np.arctan2(np.linalg.norm(h[:, :2], axis=1), h[:, 2])
        ).tolist(),
        "raan_deg": [
            None if singular else float(angle)
            for singular, angle in zip(equatorial, raan, strict=True)
        ],
    }


def analyze_earth_orbit(orbit: EarthOrbit, *, perturbations=False, **options):
    """Compare numerical states with the independent, unperturbed Kepler reference."""
    times, states, stopped = integrate_earth(orbit, **options)
    reference = orbit.kepler(times)
    history = state_history(states[:, :3], states[:, 3:])
    position_difference = np.linalg.norm(states[:, :3] - reference.positions_km, axis=1)
    energy = np.array(history["energy_km2_s2"])
    momentum = np.array(history["angular_momentum_km2_s"])
    energy_change = (energy - energy[0]) / abs(energy[0])
    momentum_change = (momentum - momentum[0]) / momentum[0]
    node = history["raan_deg"]
    measured_node_rate = None
    if all(value is not None for value in node) and times[-1] >= 2 * orbit.period_s:
        measured_node_rate = float(np.polyfit(times / 86400, node, 1)[0])
    predicted_node_rate = None
    if options.get("j2") and abs(np.sin(np.radians(orbit.inclination_deg))) > 1e-8:
        p = orbit.a * (1 - orbit.e**2)
        rate = -1.5 * EARTH_J2 * np.sqrt(EARTH_MU / orbit.a**3) * (EARTH_RADIUS / p) ** 2
        predicted_node_rate = float(
            np.degrees(rate * np.cos(np.radians(orbit.inclination_deg))) * 86400
        )
    notices = [
        "Radial altitude inputs use the WGS84 equatorial radius (6378.137 km).",
        "All times on plots are elapsed SI seconds; epoch inputs are UTC.",
        "Future UTC conversions assume the installed leap-second table.",
    ]
    if stopped:
        notices.append(
            "Integration stopped at 120 km radial altitude; no reentry model is applied."
        )
    if options.get("drag"):
        notices.append(
            "Drag uses an illustrative co-rotating exponential atmosphere, not a density forecast."
        )
    if options.get("moon") or options.get("sun"):
        notices.append(
            "Third bodies use approximate Astropy ephemerides with 30-minute cubic interpolation; "
            "relativity is omitted."
        )
    if perturbations:
        notices.append(
            "Deviation from Kepler includes real model effects; it is not numerical error. "
            "J2/atmosphere pole is fixed at the epoch mean pole."
        )
    return {
        "elapsed_s": times.tolist(),
        "positions_km": states[:, :3].tolist(),
        "velocities_km_s": states[:, 3:].tolist(),
        "reference_positions_km": reference.positions_km.tolist(),
        "position_difference_km": position_difference.tolist(),
        "history": history,
        "relative_energy_change": energy_change.tolist(),
        "relative_angular_momentum_change": momentum_change.tolist(),
        "period_s": float(orbit.period_s),
        "stopped_at_altitude_floor": stopped,
        "max_position_difference_km": float(np.max(position_difference)),
        "max_relative_energy_change": float(np.max(np.abs(energy_change))),
        "max_relative_angular_momentum_change": float(np.max(np.abs(momentum_change))),
        "predicted_j2_node_rate_deg_day": predicted_node_rate,
        "measured_node_rate_deg_day": measured_node_rate,
        "frame": FRAME,
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "notices": notices,
    }
