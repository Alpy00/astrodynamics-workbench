"""Mars B-plane targeting, hyperbolic approach and an illustrative aerobraking campaign.

Planet-centred inertial vectors in km and km/s. The incoming asymptote comes from
an Earth-Mars Lambert arc in ICRS-parallel axes. Displayed positions use Mars
mean-equator axes of J2000 (IAU 2009 pole, +Z north), held fixed.
"""

from dataclasses import dataclass
from datetime import date

import numpy as np

from astrodynamics.bodies import MARS
from astrodynamics.constants import DAY_S, MARS_MU_KM3_S2, SUN_MU_KM3_S2
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state, tdb_elapsed_seconds
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.lambert import solve_zero_revolution_lambert
from astrodynamics.validation import validate_mission_epochs

_POLE_RA, _POLE_DEC = np.radians([317.68143, 52.88650])  # IAU WGCCRE 2009, J2000 values
MARS_POLE = np.array(
    [np.cos(_POLE_DEC) * np.cos(_POLE_RA), np.cos(_POLE_DEC) * np.sin(_POLE_RA), np.sin(_POLE_DEC)]
)
REFERENCE_DENSITY_ALTITUDE_KM = 110.0
MAXIMUM_PASSES = 4000
FRAME = "Mars-centred inertial axes of the J2000 mean equator (IAU 2009 pole), held fixed"


def mars_equatorial_axes() -> np.ndarray:
    """Rows are Mars-equatorial X (equator node on the ICRS equator), Y and Z in ICRS."""
    x = np.cross([0.0, 0.0, 1.0], MARS_POLE)
    x /= np.linalg.norm(x)
    return np.vstack((x, np.cross(MARS_POLE, x), MARS_POLE))


def b_plane_axes(v_infinity) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Unit S (incoming asymptote), T (parallel to Mars's equator) and R = S x T."""
    s = np.asarray(v_infinity, dtype=float)
    s = s / np.linalg.norm(s)
    t = np.cross(s, MARS_POLE)
    size = np.linalg.norm(t)
    if size < 1e-8:
        raise ValidationError("The approach is along Mars's pole; the B-plane T axis is undefined.")
    t = t / size
    return s, t, np.cross(s, t)


def impact_parameter(periapsis_radius_km, v_infinity_km_s: float, mu: float = MARS_MU_KM3_S2):
    """Asymptote miss distance |B| in km that produces a given hyperbolic periapsis radius."""
    rp = np.asarray(periapsis_radius_km, dtype=float)
    return rp * np.sqrt(1 + 2 * mu / (rp * v_infinity_km_s**2))


def periapsis_from_b(b_km, v_infinity_km_s: float, mu: float = MARS_MU_KM3_S2):
    """Inverse of :func:`impact_parameter`; km."""
    a = mu / v_infinity_km_s**2
    b = np.asarray(b_km, dtype=float)
    # Rationalized form of sqrt(a^2 + b^2) - a keeps close approaches accurate.
    return b**2 / (np.sqrt(a**2 + b**2) + a)


def aim_point(v_infinity, periapsis_radius_km: float, inclination_deg: float, southern=False):
    """Return (B vector, B.T, B.R, theta in degrees) for a periapsis and inclination.

    cos(i) = cos(asymptote declination) cos(theta). Two aim points share each
    inclination; ``southern`` selects the +R branch, which passes Mars's south side.
    """
    s, t, r = b_plane_axes(v_infinity)
    cosine = np.cos(np.radians(inclination_deg)) / np.linalg.norm(np.cross(s, MARS_POLE))
    if abs(cosine) > 1 + 1e-12:
        lowest = np.degrees(np.arcsin(abs(s @ MARS_POLE)))
        raise ValidationError(
            f"This approach can reach inclinations from {lowest:.2f} to {180 - lowest:.2f} degrees "
            "without a plane change."
        )
    theta = np.arccos(np.clip(cosine, -1, 1)) * (1 if southern else -1)
    b = float(impact_parameter(periapsis_radius_km, float(np.linalg.norm(v_infinity))))
    components = b * np.cos(theta), b * np.sin(theta)
    return (
        components[0] * t + components[1] * r,
        float(components[0]),
        float(components[1]),
        float(np.degrees(theta)),
    )


def approach_basis(v_infinity, b_vector, periapsis_radius_km, mu=MARS_MU_KM3_S2):
    """Eccentricity and perifocal P, Q, W unit vectors of the approach hyperbola."""
    speed = np.linalg.norm(v_infinity)
    s = np.asarray(v_infinity) / speed
    e = 1 + periapsis_radius_km * speed**2 / mu
    w = np.cross(b_vector, s)
    w = w / np.linalg.norm(w)
    limit = np.arccos(-1 / e)
    # The spacecraft arrives from -S at true anomaly -limit; rotate that ray to periapsis.
    p = -s * np.cos(limit) + np.cross(w, -s) * np.sin(limit)
    return float(e), p, np.cross(w, p), w


@dataclass(frozen=True)
class MarsArrivalDesign:
    """UTC midnight departure, civil days, km altitudes, degrees; densities in kg/m^3."""

    departure_date: date
    tof_days: int
    target_altitude_km: float = 400.0
    inclination_deg: float = 93.0
    southern_aim: bool = False
    capture_apoapsis_altitude_km: float = 45_000.0
    drag_altitude_km: float = 110.0
    drag_area_mass_m2_kg: float = 0.065
    density_at_110_kg_m3: float = 3e-8
    scale_height_km: float = 8.0

    def validate(self) -> date:
        for label, value, low, high in (
            ("Target altitude (km)", self.target_altitude_km, 200, 10_000),
            ("Inclination (deg)", self.inclination_deg, 0, 180),
            ("Capture apoapsis (km)", self.capture_apoapsis_altitude_km, 1000, 200_000),
            ("Drag periapsis (km)", self.drag_altitude_km, 90, 150),
            ("Cd A/m (m2/kg)", self.drag_area_mass_m2_kg, 1e-4, 1),
            ("Density (kg/m3)", self.density_at_110_kg_m3, 1e-11, 1e-5),
            ("Scale height (km)", self.scale_height_km, 4, 20),
        ):
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")
        if self.capture_apoapsis_altitude_km <= self.target_altitude_km:
            raise ValidationError("Capture apoapsis must be above the target orbit.")
        if self.tof_days < 30:
            raise ValidationError("Use at least 30 flight days.")
        return validate_mission_epochs(self.departure_date, self.tof_days)


def drag_energy_loss(
    periapsis_km, apoapsis_km, area_mass, density_110, scale_height, mu=MARS_MU_KM3_S2
):
    """Energy lost in one orbit (km^2/s^2), drag speed loss (km/s) and peak heat flux (W/m^2).

    Integrates drag along the unperturbed ellipse. The exponential atmosphere
    does not rotate. Heat flux is the free-molecular bound rho v^3 / 2.
    """
    a = (periapsis_km + apoapsis_km) / 2
    e = (apoapsis_km - periapsis_km) / (apoapsis_km + periapsis_km)
    nu = np.linspace(-np.pi, np.pi, 1441)
    p = a * (1 - e**2)
    r = p / (1 + e * np.cos(nu))
    speed = np.sqrt(mu * (2 / r - 1 / a))
    altitude = r - MARS.mean_radius_km
    density = density_110 * np.exp(-(altitude - REFERENCE_DENSITY_ALTITUDE_KM) / scale_height)
    arc = r * np.sqrt(1 + (e * np.sin(nu) / (1 + e * np.cos(nu))) ** 2)  # ds/dnu, km
    per_km = 0.5 * density * area_mass * 1000  # 1/km
    return (
        float(np.trapezoid(per_km * speed**2 * arc, nu)),
        float(np.trapezoid(per_km * speed * arc, nu)),
        float(0.5 * density.max() * (speed.max() * 1000) ** 3),
    )


def _speed(radius, a, mu=MARS_MU_KM3_S2):
    return float(np.sqrt(mu * (2 / radius - 1 / a)))


def simulate_aerobraking(design: MarsArrivalDesign) -> dict:
    """Shrink apoapsis by orbit-by-orbit drag while trims hold periapsis altitude."""
    rp = MARS.mean_radius_km + design.drag_altitude_km
    target = MARS.mean_radius_km + design.target_altitude_km
    ra = MARS.mean_radius_km + design.capture_apoapsis_altitude_km
    elapsed = 0.0
    rows = []
    while ra > target:
        if len(rows) >= MAXIMUM_PASSES:
            raise PropagationError(
                f"Aerobraking needs more than {MAXIMUM_PASSES} passes. Lower the drag altitude "
                "or use a larger area-to-mass ratio."
            )
        a = (rp + ra) / 2
        loss, drag_dv, heat = drag_energy_loss(
            rp,
            ra,
            design.drag_area_mass_m2_kg,
            design.density_at_110_kg_m3,
            design.scale_height_km,
        )
        energy = -MARS_MU_KM3_S2 / (2 * a) - loss
        next_ra = -MARS_MU_KM3_S2 / energy - rp
        if next_ra < rp:
            raise PropagationError(
                "One pass would deorbit the spacecraft. Raise the drag altitude."
            )
        period = 2 * np.pi * np.sqrt(a**3 / MARS_MU_KM3_S2)
        elapsed += period
        ra = next_ra
        rows.append((elapsed / DAY_S, ra - MARS.mean_radius_km, period / 3600, drag_dv, heat))
    values = np.array(rows)
    return {
        "pass_count": len(rows),
        "duration_days": float(values[-1, 0]),
        "day": values[:, 0].tolist(),
        "apoapsis_altitude_km": values[:, 1].tolist(),
        "period_h": values[:, 2].tolist(),
        "drag_delta_v_m_s": (values[:, 3] * 1000).tolist(),
        "heat_flux_w_m2": values[:, 4].tolist(),
        "total_drag_delta_v_km_s": float(values[:, 3].sum()),
        "final_apoapsis_radius_km": ra,
    }


def plan_mars_arrival(design: MarsArrivalDesign, samples: int = 241) -> dict:
    """Target the B-plane, sample the approach, and compare propulsive and drag-assisted capture."""
    arrival = design.validate()
    earth = get_heliocentric_state("earth", date_to_utc_iso(design.departure_date))
    mars = get_heliocentric_state("mars", date_to_utc_iso(arrival))
    transfer = solve_zero_revolution_lambert(
        SUN_MU_KM3_S2,
        earth.position_km,
        mars.position_km,
        tdb_elapsed_seconds(design.departure_date, arrival),
    )
    v_inf = transfer.arrival_velocity_km_s - mars.velocity_km_s
    speed = float(np.linalg.norm(v_inf))
    mu, radius = MARS_MU_KM3_S2, MARS.mean_radius_km
    rp = radius + design.target_altitude_km
    b_vector, bt, br, theta = aim_point(v_inf, rp, design.inclination_deg, design.southern_aim)
    e, p_axis, q_axis, _ = approach_basis(v_inf, b_vector, rp)
    axes = mars_equatorial_axes()
    plane = np.vstack((p_axis, q_axis)) @ axes.T

    # Approach sampled uniformly in hyperbolic anomaly: dense near periapsis, real time attached.
    a_h = mu / speed**2
    far = 22 * radius
    h_far = np.arccosh((far / a_h + 1) / e)
    anomaly = np.linspace(-h_far, 0, samples)
    in_plane = np.column_stack(
        (a_h * (e - np.cosh(anomaly)), a_h * np.sqrt(e**2 - 1) * np.sinh(anomaly))
    )
    r = np.linalg.norm(in_plane, axis=1)
    seconds = np.sqrt(a_h**3 / mu) * (e * np.sinh(anomaly) - anomaly)

    aero = simulate_aerobraking(design)
    drag_radius = radius + design.drag_altitude_km
    capture_apoapsis = radius + design.capture_apoapsis_altitude_km
    periapsis_speed = float(np.sqrt(speed**2 + 2 * mu / rp))
    circular = float(np.sqrt(mu / rp))
    capture = periapsis_speed - _speed(rp, (rp + capture_apoapsis) / 2)
    walk_in = _speed(capture_apoapsis, (rp + capture_apoapsis) / 2) - _speed(
        capture_apoapsis, (drag_radius + capture_apoapsis) / 2
    )
    final_ra = aero.pop("final_apoapsis_radius_km")
    raise_a = (final_ra + rp) / 2
    walk_out = abs(_speed(final_ra, raise_a) - _speed(final_ra, (drag_radius + final_ra) / 2))
    trim = abs(circular - _speed(rp, raise_a))

    def ellipse(inner, outer, count=121):
        ecc = (outer - inner) / (outer + inner)
        nu = np.linspace(-np.pi, np.pi, count)
        distance = inner * (1 + ecc) / (1 + ecc * np.cos(nu))
        return (np.column_stack((distance * np.cos(nu), distance * np.sin(nu))) @ plane).tolist()

    shown = np.unique(np.linspace(0, aero["pass_count"] - 1, 48).round().astype(int))
    angles = np.linspace(0, 2 * np.pi, 121)

    def ring(size):
        return np.column_stack((size * np.cos(angles), size * np.sin(angles))).tolist()

    impact_b = float(impact_parameter(radius, speed))
    target_b = float(np.hypot(bt, br))
    return {
        "departure_date": design.departure_date.isoformat(),
        "arrival_date": arrival.isoformat(),
        "v_infinity_km_s": speed,
        "asymptote_declination_deg": float(np.degrees(np.arcsin(v_inf @ MARS_POLE / speed))),
        "eccentricity": e,
        "b_magnitude_km": target_b,
        "b_dot_t_km": bt,
        "b_dot_r_km": br,
        "theta_deg": theta,
        "impact_b_km": impact_b,
        "altitude_change_per_b_km": target_b / float(rp + a_h),
        "target_circle_km": ring(target_b),
        "impact_circle_km": ring(impact_b),
        "mars_radius_km": radius,
        "approach_km": (in_plane @ plane).tolist(),
        "approach_hours": (seconds / 3600).tolist(),
        "approach_altitude_km": (r - radius).tolist(),
        "approach_speed_km_s": np.sqrt(speed**2 + 2 * mu / r).tolist(),
        "capture_orbit_km": ellipse(rp, capture_apoapsis),
        "final_orbit_km": ellipse(rp, rp),
        "aerobraking_orbits_km": [
            ellipse(drag_radius, radius + aero["apoapsis_altitude_km"][i]) for i in shown
        ],
        "aerobraking_orbit_pass": (shown + 1).tolist(),
        "periapsis_speed_km_s": periapsis_speed,
        "propulsive_delta_v_km_s": periapsis_speed - circular,
        "aerobraking_delta_v_km_s": capture + walk_in + walk_out + trim,
        "budget_km_s": {
            "capture": capture,
            "walk_in": walk_in,
            "walk_out": walk_out,
            "circularize": trim,
        },
        "aerobraking": aero,
        "frame": FRAME,
        "notices": [
            "Patched two-body approach; Mars's oblateness and the Sun are omitted near Mars.",
            "The exponential atmosphere is illustrative and does not rotate. Real density at these "
            "altitudes can change by tens of percent between passes.",
            "Periapsis is held at the drag altitude. Trim, navigation and contingency Δv are "
            "not included.",
            "Heat flux is the free-molecular bound (half density times speed cubed), before any "
            "accommodation coefficient.",
            "The Mars pole uses fixed IAU 2009 values at J2000.",
        ],
    }
