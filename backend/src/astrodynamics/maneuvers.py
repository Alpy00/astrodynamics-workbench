"""Impulsive circular-orbit maneuver analysis.

Units are km, km/s, s, rad, and km^3/s^2.  The model assumes an inertial,
central-body-centred frame, point-mass two-body coast arcs, circular initial
and final orbits, and instantaneous burns.  Transfer arcs are coplanar except
for the explicitly modelled inclination change.
"""

from dataclasses import asdict, dataclass
from math import cos, hypot, pi, sin, sqrt

import numpy as np
from scipy.optimize import minimize_scalar

from astrodynamics.exceptions import ValidationError


@dataclass(frozen=True)
class BurnEvent:
    """One instantaneous burn for UI timelines and engineering inspection."""

    label: str
    delta_v_km_s: float
    direction: str
    plane_change_deg: float


@dataclass(frozen=True)
class TransferResult:
    """Velocity increments and coast duration for an impulsive transfer."""

    burns_km_s: tuple[float, ...]
    total_delta_v_km_s: float
    transfer_time_s: float
    burn_events: tuple[BurnEvent, ...]


@dataclass(frozen=True)
class CombinedResult:
    """Optimally split plane change combined with a Hohmann transfer."""

    first_burn_plane_change_deg: float
    second_burn_plane_change_deg: float
    burns_km_s: tuple[float, float]
    total_delta_v_km_s: float
    separate_maneuvers_delta_v_km_s: float
    savings_km_s: float
    burn_events: tuple[BurnEvent, BurnEvent]


def circular_speed(radius_km: float, mu_km3_s2: float) -> float:
    """Return circular speed in km/s at ``radius_km``."""

    _validate_positive("Orbit radius", radius_km)
    _validate_positive("Gravitational parameter", mu_km3_s2)
    return sqrt(mu_km3_s2 / radius_km)


def plane_change_delta_v(speed_km_s: float, inclination_change_rad: float) -> float:
    """Return impulsive pure plane-change cost, ``2 v sin(Δi/2)``, in km/s."""

    _validate_positive("Speed", speed_km_s)
    if not 0 <= inclination_change_rad <= pi:
        raise ValidationError("Inclination change must be between 0 and pi radians.")
    return 2 * speed_km_s * sin(inclination_change_rad / 2)


def hohmann_transfer(radius_1_km: float, radius_2_km: float, mu_km3_s2: float) -> TransferResult:
    """Return the two burns and half-period for a circular-to-circular Hohmann transfer."""

    _validate_radii(radius_1_km, radius_2_km, mu_km3_s2)
    semi_major_axis_km = (radius_1_km + radius_2_km) / 2
    circular_1 = circular_speed(radius_1_km, mu_km3_s2)
    circular_2 = circular_speed(radius_2_km, mu_km3_s2)
    transfer_1 = sqrt(mu_km3_s2 * (2 / radius_1_km - 1 / semi_major_axis_km))
    transfer_2 = sqrt(mu_km3_s2 * (2 / radius_2_km - 1 / semi_major_axis_km))
    burns = (abs(transfer_1 - circular_1), abs(circular_2 - transfer_2))
    direction = "prograde" if radius_2_km > radius_1_km else "retrograde"
    return TransferResult(
        burns_km_s=burns,
        total_delta_v_km_s=sum(burns),
        transfer_time_s=pi * sqrt(semi_major_axis_km**3 / mu_km3_s2),
        burn_events=(
            BurnEvent("Departure burn", burns[0], direction, 0.0),
            BurnEvent("Circularization burn", burns[1], direction, 0.0),
        ),
    )


def bielliptic_transfer(
    radius_1_km: float,
    radius_2_km: float,
    intermediate_apoapsis_km: float,
    mu_km3_s2: float,
) -> TransferResult:
    """Return a three-burn bi-elliptic transfer through the supplied high apsis."""

    _validate_radii(radius_1_km, radius_2_km, mu_km3_s2)
    _validate_positive("Bi-elliptic intermediate radius", intermediate_apoapsis_km)
    if intermediate_apoapsis_km <= max(radius_1_km, radius_2_km):
        raise ValidationError("Bi-elliptic intermediate radius must exceed both orbit radii.")
    first_axis = (radius_1_km + intermediate_apoapsis_km) / 2
    second_axis = (radius_2_km + intermediate_apoapsis_km) / 2
    circular_1 = circular_speed(radius_1_km, mu_km3_s2)
    circular_2 = circular_speed(radius_2_km, mu_km3_s2)
    first_departure = sqrt(mu_km3_s2 * (2 / radius_1_km - 1 / first_axis))
    first_high = sqrt(mu_km3_s2 * (2 / intermediate_apoapsis_km - 1 / first_axis))
    second_high = sqrt(mu_km3_s2 * (2 / intermediate_apoapsis_km - 1 / second_axis))
    second_arrival = sqrt(mu_km3_s2 * (2 / radius_2_km - 1 / second_axis))
    burns = (
        abs(first_departure - circular_1),
        abs(second_high - first_high),
        abs(circular_2 - second_arrival),
    )
    middle_direction = "prograde" if radius_2_km > radius_1_km else "retrograde"
    return TransferResult(
        burns_km_s=burns,
        total_delta_v_km_s=sum(burns),
        transfer_time_s=pi * (sqrt(first_axis**3 / mu_km3_s2) + sqrt(second_axis**3 / mu_km3_s2)),
        burn_events=(
            BurnEvent("Departure burn", burns[0], "prograde", 0.0),
            BurnEvent("Intermediate-apsis burn", burns[1], middle_direction, 0.0),
            BurnEvent("Circularization burn", burns[2], "retrograde", 0.0),
        ),
    )


def combined_hohmann_plane_change(
    radius_1_km: float,
    radius_2_km: float,
    inclination_change_rad: float,
    mu_km3_s2: float,
) -> CombinedResult:
    """Minimize total Δv by splitting a plane change across both Hohmann burns."""

    _validate_radii(radius_1_km, radius_2_km, mu_km3_s2)
    if not 0 <= inclination_change_rad <= pi:
        raise ValidationError("Inclination change must be between 0 and pi radians.")
    axis = (radius_1_km + radius_2_km) / 2
    circular_1 = circular_speed(radius_1_km, mu_km3_s2)
    circular_2 = circular_speed(radius_2_km, mu_km3_s2)
    transfer_1 = sqrt(mu_km3_s2 * (2 / radius_1_km - 1 / axis))
    transfer_2 = sqrt(mu_km3_s2 * (2 / radius_2_km - 1 / axis))

    def combined_cost(first_change: float) -> float:
        second_change = inclination_change_rad - first_change
        first = _vector_difference(circular_1, transfer_1, first_change)
        second = _vector_difference(transfer_2, circular_2, second_change)
        return first + second

    if inclination_change_rad == 0:
        first_change = 0.0
    else:
        optimum = minimize_scalar(
            combined_cost,
            bounds=(0.0, inclination_change_rad),
            method="bounded",
            options={"xatol": 1e-13},
        )
        if not optimum.success:
            raise ValidationError("Combined maneuver optimization did not converge.")
        first_change = min((0.0, inclination_change_rad, float(optimum.x)), key=combined_cost)
    second_change = inclination_change_rad - first_change
    burns = (
        _vector_difference(circular_1, transfer_1, first_change),
        _vector_difference(transfer_2, circular_2, second_change),
    )
    hohmann = hohmann_transfer(radius_1_km, radius_2_km, mu_km3_s2)
    lower_transfer_speed = min(transfer_1, transfer_2)
    separate = hohmann.total_delta_v_km_s + plane_change_delta_v(
        lower_transfer_speed, inclination_change_rad
    )
    total = sum(burns)

    return CombinedResult(
        first_burn_plane_change_deg=np.degrees(first_change),
        second_burn_plane_change_deg=np.degrees(second_change),
        burns_km_s=burns,
        total_delta_v_km_s=total,
        separate_maneuvers_delta_v_km_s=separate,
        savings_km_s=separate - total,
        burn_events=(
            BurnEvent(
                "Combined departure burn",
                burns[0],
                _burn_direction(circular_1, transfer_1, first_change, 1),
                np.degrees(first_change),
            ),
            BurnEvent(
                "Combined circularization burn",
                burns[1],
                _burn_direction(transfer_2, circular_2, second_change, -1),
                np.degrees(second_change),
            ),
        ),
    )


def analyze_maneuvers(
    radius_1_km: float,
    radius_2_km: float,
    intermediate_apoapsis_km: float,
    inclination_change_deg: float,
    mu_km3_s2: float,
    *,
    central_body_radius_km: float | None = None,
    samples: int = 181,
) -> dict[str, object]:
    """Run the complete circular-orbit impulsive maneuver comparison."""

    _validate_radii(radius_1_km, radius_2_km, mu_km3_s2)
    if central_body_radius_km is not None:
        _validate_positive("Central body radius", central_body_radius_km)
        if min(radius_1_km, radius_2_km) <= central_body_radius_km:
            raise ValidationError("Circular orbit radii must exceed the central-body radius.")
    if not 0 <= inclination_change_deg <= 180:
        raise ValidationError("Inclination change must be between 0 and 180 degrees.")
    if not 60 <= samples <= 721:
        raise ValidationError("Plot samples must be between 60 and 721.")

    inclination_change_rad = np.radians(inclination_change_deg)
    hohmann = hohmann_transfer(radius_1_km, radius_2_km, mu_km3_s2)
    bielliptic = bielliptic_transfer(radius_1_km, radius_2_km, intermediate_apoapsis_km, mu_km3_s2)
    combined = combined_hohmann_plane_change(
        radius_1_km, radius_2_km, inclination_change_rad, mu_km3_s2
    )
    axis = (radius_1_km + radius_2_km) / 2
    transfer_speeds = (
        sqrt(mu_km3_s2 * (2 / radius_1_km - 1 / axis)),
        sqrt(mu_km3_s2 * (2 / radius_2_km - 1 / axis)),
    )
    plane_changes = {
        "at_initial_orbit_km_s": plane_change_delta_v(
            circular_speed(radius_1_km, mu_km3_s2), inclination_change_rad
        ),
        "at_final_orbit_km_s": plane_change_delta_v(
            circular_speed(radius_2_km, mu_km3_s2), inclination_change_rad
        ),
        "at_hohmann_slowest_apsis_km_s": plane_change_delta_v(
            min(transfer_speeds), inclination_change_rad
        ),
        "animation_radius_km": max(radius_1_km, radius_2_km),
        "animation_burn_event": asdict(
            BurnEvent(
                "Plane-change burn",
                plane_change_delta_v(
                    circular_speed(max(radius_1_km, radius_2_km), mu_km3_s2),
                    inclination_change_rad,
                ),
                _burn_direction(1.0, 1.0, inclination_change_rad, 1),
                inclination_change_deg,
            )
        ),
    }
    preferred = (
        "hohmann" if hohmann.total_delta_v_km_s <= bielliptic.total_delta_v_km_s else "bielliptic"
    )
    return {
        "hohmann": asdict(hohmann),
        "bielliptic": asdict(bielliptic),
        "plane_change": plane_changes,
        "combined": asdict(combined),
        "comparison": {
            "lower_delta_v_transfer": preferred,
            "delta_v_difference_km_s": abs(
                hohmann.total_delta_v_km_s - bielliptic.total_delta_v_km_s
            ),
            "bielliptic_time_ratio": bielliptic.transfer_time_s / hohmann.transfer_time_s,
        },
        "geometry": _maneuver_geometry(
            radius_1_km,
            radius_2_km,
            intermediate_apoapsis_km,
            inclination_change_rad,
            np.radians(combined.first_burn_plane_change_deg),
            samples,
        ),
        "gravitational_parameter_km3_s2": mu_km3_s2,
        "central_body_radius_km": central_body_radius_km,
        "frame": "User-supplied central-body-centered inertial frame; reference XY plane",
        "assumptions": [
            "Point-mass two-body dynamics during every coast arc.",
            "Initial and final orbits are circular; burns are instantaneous.",
            "Hohmann and bi-elliptic comparisons are coplanar.",
            "Combined study optimally splits the requested inclination change "
            "across Hohmann burns.",
        ],
    }


def _maneuver_geometry(
    r1: float,
    r2: float,
    rb: float,
    inclination_change_rad: float,
    combined_first_change_rad: float,
    samples: int,
) -> dict[str, object]:
    circle_angles = np.linspace(0, 2 * pi, samples)
    plane_change_radius = max(r1, r2)
    return {
        "initial_orbit_positions_km": _circle_positions(r1, circle_angles),
        "final_orbit_positions_km": _circle_positions(r2, circle_angles),
        "hohmann_positions_km": _half_ellipse_positions(r1, r2, samples),
        "bielliptic_first_positions_km": _half_ellipse_positions(r1, rb, samples),
        "bielliptic_second_positions_km": [
            [-point[0], -point[1], point[2]] for point in _half_ellipse_positions(rb, r2, samples)
        ],
        "plane_change_initial_positions_km": _circle_positions(plane_change_radius, circle_angles),
        "plane_change_final_positions_km": [
            [
                plane_change_radius * cos(angle),
                plane_change_radius * sin(angle) * cos(inclination_change_rad),
                plane_change_radius * sin(angle) * sin(inclination_change_rad),
            ]
            for angle in circle_angles
        ],
        "combined_transfer_positions_km": _rotate_about_x(
            _half_ellipse_positions(r1, r2, samples), combined_first_change_rad
        ),
        "combined_final_orbit_positions_km": _rotate_about_x(
            _circle_positions(r2, circle_angles), inclination_change_rad
        ),
    }


def _circle_positions(radius: float, angles: np.ndarray) -> list[list[float]]:
    return [[radius * cos(angle), radius * sin(angle), 0.0] for angle in angles]


def _rotate_about_x(points: list[list[float]], angle_rad: float) -> list[list[float]]:
    return [
        [
            point[0],
            point[1] * cos(angle_rad) - point[2] * sin(angle_rad),
            point[1] * sin(angle_rad) + point[2] * cos(angle_rad),
        ]
        for point in points
    ]


def _half_ellipse_positions(
    start_radius: float, end_radius: float, samples: int
) -> list[list[float]]:
    """Sample a focus-centred half ellipse from +x start to -x end."""

    semi_major_axis = (start_radius + end_radius) / 2
    eccentricity = (end_radius - start_radius) / (end_radius + start_radius)
    parameter = semi_major_axis * (1 - eccentricity**2)
    angles = np.linspace(0, pi, samples)
    return [
        [
            parameter / (1 + eccentricity * cos(angle)) * cos(angle),
            parameter / (1 + eccentricity * cos(angle)) * sin(angle),
            0.0,
        ]
        for angle in angles
    ]


def _vector_difference(speed_1: float, speed_2: float, angle_rad: float) -> float:
    return hypot(speed_1 - speed_2, 2 * sqrt(speed_1 * speed_2) * sin(angle_rad / 2))


def _validate_positive(name: str, value: float) -> None:
    if not np.isfinite(value) or value <= 0:
        raise ValidationError(f"{name} must be finite and positive.")


def _validate_radii(radius_1_km: float, radius_2_km: float, mu_km3_s2: float) -> None:
    _validate_positive("Initial orbit radius", radius_1_km)
    _validate_positive("Final orbit radius", radius_2_km)
    _validate_positive("Gravitational parameter", mu_km3_s2)
    if radius_1_km == radius_2_km:
        raise ValidationError("Initial and final orbit radii must differ.")


def _burn_direction(before: float, after: float, angle: float, normal_sign: int) -> str:
    """Resolve finite burn direction relative to pre-burn velocity and +h.

    The current diagram turns planes about +X: the second apsis uses -h.
    Speeds have common units; this helper only classifies their vector difference.
    """
    tangent = (after - before) - 2 * after * sin(angle / 2) ** 2
    normal = normal_sign * after * sin(angle)
    tolerance = 1e-12 * max(before, after)
    parts = []
    if abs(tangent) > tolerance:
        parts.append("prograde" if tangent > 0 else "retrograde")
    if abs(normal) > tolerance:
        parts.append("normal" if normal > 0 else "anti-normal")
    return " + ".join(parts) or "no burn"
