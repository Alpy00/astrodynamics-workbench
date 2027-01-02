"""Cartesian state and classical orbital-element conversion.

All vectors are expressed in one user-supplied central-body-centered inertial
frame. Internal distances use km, velocities km/s, time seconds, gravitational
parameter km^3/s^2, and angles radians. The osculating conic assumes point-mass
two-body gravity at the supplied instant.
"""

from dataclasses import dataclass
from math import acos, atan2, cos, degrees, pi, sin, sqrt
from typing import Literal

import numpy as np
from numpy.typing import NDArray

from astrodynamics.exceptions import ValidationError

Vector = NDArray[np.float64]
OrbitType = Literal["circular", "elliptic", "parabolic", "hyperbolic"]

ANGLE_TOLERANCE = 1e-10
ECCENTRICITY_TOLERANCE = 1e-8
PARABOLIC_TOLERANCE = 1e-8
FRAME_DESCRIPTION = "User-supplied central-body-centered inertial Cartesian frame"


@dataclass(frozen=True, slots=True)
class CartesianState:
    """Cartesian position in km and velocity in km/s."""

    position_km: list[float]
    velocity_km_s: list[float]


@dataclass(frozen=True, slots=True)
class ClassicalElements:
    """Osculating classical elements and useful two-body invariants.

    Angular fields ending in ``_rad`` are radians; matching ``_deg`` fields are
    included only for the public boundary. Semi-major axis and apoapsis are null
    for a parabolic orbit; apoapsis and period are null for an open conic.
    """

    semi_major_axis_km: float | None
    semi_latus_rectum_km: float
    eccentricity: float
    inclination_rad: float
    raan_rad: float
    argument_of_periapsis_rad: float
    true_anomaly_rad: float
    inclination_deg: float
    raan_deg: float
    argument_of_periapsis_deg: float
    true_anomaly_deg: float
    specific_orbital_energy_km2_s2: float
    specific_angular_momentum_km2_s: list[float]
    specific_angular_momentum_magnitude_km2_s: float
    eccentricity_vector: list[float]
    periapsis_radius_km: float
    apoapsis_radius_km: float | None
    orbital_period_s: float | None
    orbit_type: OrbitType
    singularity_convention: str


@dataclass(frozen=True, slots=True)
class OrbitSample:
    """Plot-ready osculating conic positions in the input inertial frame."""

    true_anomaly_deg: list[float]
    positions_km: list[list[float]]
    closed: bool


@dataclass(frozen=True, slots=True)
class OrbitalElementsAnalysis:
    """Bidirectional conversion result plus representative conic samples."""

    state: CartesianState
    elements: ClassicalElements
    orbit: OrbitSample
    gravitational_parameter_km3_s2: float
    central_body_radius_km: float | None
    surface_intersection: bool | None
    frame: str
    assumptions: list[str]


def _as_vector(values: Vector | list[float], name: str) -> Vector:
    vector = np.asarray(values, dtype=np.float64)
    if vector.shape != (3,):
        raise ValidationError(f"{name} must contain exactly three components.")
    if not np.all(np.isfinite(vector)):
        raise ValidationError(f"{name} components must be finite.")
    return vector


def _normalize_angle(angle_rad: float) -> float:
    return angle_rad % (2 * pi)


def _safe_acos(value: float) -> float:
    return acos(float(np.clip(value, -1.0, 1.0)))


def _oriented_angle(first: Vector, second: Vector, normal: Vector) -> float:
    first_norm = np.linalg.norm(first)
    second_norm = np.linalg.norm(second)
    normal_norm = np.linalg.norm(normal)
    cosine = np.dot(first, second) / (first_norm * second_norm)
    sine = np.dot(np.cross(first, second), normal) / (first_norm * second_norm * normal_norm)
    return _normalize_angle(atan2(float(sine), float(cosine)))


def _orbit_type(eccentricity: float, energy_ratio: float) -> OrbitType:
    """Name the conic. ``energy_ratio`` is specific energy times radius over mu.

    An almost radial state has an eccentricity next to one whatever its energy is, so only the
    energy can tell a parabola from a very thin ellipse or hyperbola.
    """
    if eccentricity < ECCENTRICITY_TOLERANCE:
        return "circular"
    if abs(eccentricity - 1.0) <= PARABOLIC_TOLERANCE and abs(energy_ratio) > PARABOLIC_TOLERANCE:
        return "elliptic" if energy_ratio < 0 else "hyperbolic"
    if eccentricity < 1.0 - PARABOLIC_TOLERANCE:
        return "elliptic"
    if eccentricity > 1.0 + PARABOLIC_TOLERANCE:
        return "hyperbolic"
    return "parabolic"


def _build_elements(
    *,
    semi_major_axis_km: float | None,
    semi_latus_rectum_km: float,
    eccentricity: float,
    inclination_rad: float,
    raan_rad: float,
    argument_of_periapsis_rad: float,
    true_anomaly_rad: float,
    specific_orbital_energy_km2_s2: float,
    angular_momentum: Vector,
    eccentricity_vector: Vector,
    mu_km3_s2: float,
    orbit_type: OrbitType,
    singularity_convention: str,
) -> ClassicalElements:
    periapsis = semi_latus_rectum_km / (1.0 + eccentricity)
    apoapsis = (
        semi_major_axis_km * (1.0 + eccentricity)
        if semi_major_axis_km is not None and orbit_type in {"circular", "elliptic"}
        else None
    )
    period = (
        2 * pi * sqrt(semi_major_axis_km**3 / mu_km3_s2)
        if semi_major_axis_km is not None and semi_major_axis_km > 0
        else None
    )
    return ClassicalElements(
        semi_major_axis_km=semi_major_axis_km,
        semi_latus_rectum_km=semi_latus_rectum_km,
        eccentricity=eccentricity,
        inclination_rad=inclination_rad,
        raan_rad=raan_rad,
        argument_of_periapsis_rad=argument_of_periapsis_rad,
        true_anomaly_rad=true_anomaly_rad,
        inclination_deg=degrees(inclination_rad),
        raan_deg=degrees(raan_rad),
        argument_of_periapsis_deg=degrees(argument_of_periapsis_rad),
        true_anomaly_deg=degrees(true_anomaly_rad),
        specific_orbital_energy_km2_s2=specific_orbital_energy_km2_s2,
        specific_angular_momentum_km2_s=angular_momentum.tolist(),
        specific_angular_momentum_magnitude_km2_s=float(np.linalg.norm(angular_momentum)),
        eccentricity_vector=eccentricity_vector.tolist(),
        periapsis_radius_km=periapsis,
        apoapsis_radius_km=apoapsis,
        orbital_period_s=period,
        orbit_type=orbit_type,
        singularity_convention=singularity_convention,
    )


def cartesian_state_to_elements(
    position_km: Vector | list[float],
    velocity_km_s: Vector | list[float],
    mu_km3_s2: float,
) -> ClassicalElements:
    """Convert one inertial Cartesian state to osculating classical elements.

    For a circular inclined orbit, argument of periapsis is set to zero and the
    returned true-anomaly field contains argument of latitude. For an eccentric
    equatorial orbit, RAAN is zero and argument of periapsis contains longitude
    of periapsis. For a circular equatorial orbit, RAAN and argument of periapsis
    are zero and true anomaly contains true longitude. These substitutions make
    the mapping deterministic at classical-element singularities.
    """

    position = _as_vector(position_km, "Position")
    velocity = _as_vector(velocity_km_s, "Velocity")
    if not np.isfinite(mu_km3_s2) or mu_km3_s2 <= 0:
        raise ValidationError("Gravitational parameter must be finite and positive.")

    radius = float(np.linalg.norm(position))
    if radius <= ANGLE_TOLERANCE:
        raise ValidationError("Position magnitude must be greater than zero.")

    speed_squared = float(np.dot(velocity, velocity))
    angular_momentum = np.cross(position, velocity)
    angular_momentum_norm = float(np.linalg.norm(angular_momentum))
    if angular_momentum_norm <= ANGLE_TOLERANCE:
        raise ValidationError("Radial states do not define a classical orbital plane.")

    node = np.cross(np.array([0.0, 0.0, 1.0]), angular_momentum)
    node_norm = float(np.linalg.norm(node))
    eccentricity_vector = (
        ((speed_squared - mu_km3_s2 / radius) * position) - np.dot(position, velocity) * velocity
    ) / mu_km3_s2
    eccentricity = float(np.linalg.norm(eccentricity_vector))
    energy = speed_squared / 2.0 - mu_km3_s2 / radius
    semi_latus_rectum = angular_momentum_norm**2 / mu_km3_s2
    orbit_type = _orbit_type(eccentricity, energy * radius / mu_km3_s2)
    semi_major_axis = None if orbit_type == "parabolic" else -mu_km3_s2 / (2 * energy)

    inclination = atan2(node_norm, float(angular_momentum[2]))
    is_equatorial = node_norm / angular_momentum_norm < ANGLE_TOLERANCE
    is_circular = eccentricity < ECCENTRICITY_TOLERANCE
    direction = 1.0 if angular_momentum[2] >= 0 else -1.0

    raan = _normalize_angle(atan2(float(node[1]), float(node[0]))) if not is_equatorial else 0.0

    if not is_circular and not is_equatorial:
        argument_of_periapsis = _oriented_angle(node, eccentricity_vector, angular_momentum)
        true_anomaly = _oriented_angle(eccentricity_vector, position, angular_momentum)
        convention = "Classical angles are non-singular for this state."
    elif not is_circular and is_equatorial:
        argument_of_periapsis = _normalize_angle(
            atan2(direction * float(eccentricity_vector[1]), float(eccentricity_vector[0]))
        )
        true_anomaly = _oriented_angle(eccentricity_vector, position, angular_momentum)
        convention = (
            "Equatorial eccentric orbit: RAAN is set to 0; argument of periapsis stores "
            "longitude of periapsis."
        )
    elif is_circular and not is_equatorial:
        argument_of_periapsis = 0.0
        true_anomaly = _oriented_angle(node, position, angular_momentum)
        convention = (
            "Circular inclined orbit: argument of periapsis is set to 0; true anomaly "
            "stores argument of latitude."
        )
    else:
        argument_of_periapsis = 0.0
        true_anomaly = _normalize_angle(atan2(direction * float(position[1]), float(position[0])))
        convention = (
            "Circular equatorial orbit: RAAN and argument of periapsis are set to 0; "
            "true anomaly stores true longitude."
        )

    return _build_elements(
        semi_major_axis_km=semi_major_axis,
        semi_latus_rectum_km=semi_latus_rectum,
        eccentricity=eccentricity,
        inclination_rad=inclination,
        raan_rad=raan,
        argument_of_periapsis_rad=argument_of_periapsis,
        true_anomaly_rad=true_anomaly,
        specific_orbital_energy_km2_s2=energy,
        angular_momentum=angular_momentum,
        eccentricity_vector=eccentricity_vector,
        mu_km3_s2=mu_km3_s2,
        orbit_type=orbit_type,
        singularity_convention=convention,
    )


def _perifocal_to_inertial_matrix(
    inclination_rad: float,
    raan_rad: float,
    argument_of_periapsis_rad: float,
) -> NDArray[np.float64]:
    cos_raan, sin_raan = cos(raan_rad), sin(raan_rad)
    cos_argp, sin_argp = cos(argument_of_periapsis_rad), sin(argument_of_periapsis_rad)
    cos_inc, sin_inc = cos(inclination_rad), sin(inclination_rad)
    return np.array(
        [
            [
                cos_raan * cos_argp - sin_raan * sin_argp * cos_inc,
                -cos_raan * sin_argp - sin_raan * cos_argp * cos_inc,
                sin_raan * sin_inc,
            ],
            [
                sin_raan * cos_argp + cos_raan * sin_argp * cos_inc,
                -sin_raan * sin_argp + cos_raan * cos_argp * cos_inc,
                -cos_raan * sin_inc,
            ],
            [sin_argp * sin_inc, cos_argp * sin_inc, cos_inc],
        ],
        dtype=np.float64,
    )


def classical_elements_to_cartesian_state(
    semi_major_axis_km: float,
    eccentricity: float,
    inclination_rad: float,
    raan_rad: float,
    argument_of_periapsis_rad: float,
    true_anomaly_rad: float,
    mu_km3_s2: float,
) -> CartesianState:
    """Convert finite-a classical elements to one inertial Cartesian state.

    Elliptic inputs require ``a > 0`` and ``0 <= e < 1``; hyperbolic inputs
    require ``a < 0`` and ``e > 1``. A finite semi-major axis cannot represent
    the parabolic case and is rejected. Angles are radians internally.
    """

    scalar_values = np.array(
        [
            semi_major_axis_km,
            eccentricity,
            inclination_rad,
            raan_rad,
            argument_of_periapsis_rad,
            true_anomaly_rad,
            mu_km3_s2,
        ]
    )
    if not np.all(np.isfinite(scalar_values)):
        raise ValidationError("Orbital elements and gravitational parameter must be finite.")
    if mu_km3_s2 <= 0:
        raise ValidationError("Gravitational parameter must be positive.")
    if eccentricity < 0:
        raise ValidationError("Eccentricity must not be negative.")
    if not 0 <= inclination_rad <= pi:
        raise ValidationError("Inclination must be between 0 and pi radians.")
    if abs(eccentricity - 1.0) <= PARABOLIC_TOLERANCE:
        raise ValidationError(
            "Parabolic elements require semi-latus rectum instead of a finite semi-major axis."
        )
    if eccentricity < 1.0 and semi_major_axis_km <= 0:
        raise ValidationError("Elliptic and circular orbits require a positive semi-major axis.")
    if eccentricity > 1.0 and semi_major_axis_km >= 0:
        raise ValidationError("Hyperbolic orbits require a negative semi-major axis.")

    semi_latus_rectum = semi_major_axis_km * (1.0 - eccentricity**2)
    denominator = 1.0 + eccentricity * cos(true_anomaly_rad)
    if semi_latus_rectum <= 0 or denominator <= 0:
        raise ValidationError("Elements place the state outside the physical branch of the conic.")

    radius = semi_latus_rectum / denominator
    position_perifocal = np.array(
        [radius * cos(true_anomaly_rad), radius * sin(true_anomaly_rad), 0.0]
    )
    velocity_scale = sqrt(mu_km3_s2 / semi_latus_rectum)
    velocity_perifocal = velocity_scale * np.array(
        [-sin(true_anomaly_rad), eccentricity + cos(true_anomaly_rad), 0.0]
    )
    rotation = _perifocal_to_inertial_matrix(inclination_rad, raan_rad, argument_of_periapsis_rad)
    return CartesianState(
        position_km=(rotation @ position_perifocal).tolist(),
        velocity_km_s=(rotation @ velocity_perifocal).tolist(),
    )


def classical_elements_degrees_to_analysis(
    semi_major_axis_km: float,
    eccentricity: float,
    inclination_deg: float,
    raan_deg: float,
    argument_of_periapsis_deg: float,
    true_anomaly_deg: float,
    mu_km3_s2: float,
    samples: int = 241,
    central_body_radius_km: float | None = None,
) -> OrbitalElementsAnalysis:
    """Convert degree-valued public input to state, elements, and orbit samples."""

    state = classical_elements_to_cartesian_state(
        semi_major_axis_km,
        eccentricity,
        np.deg2rad(inclination_deg),
        np.deg2rad(raan_deg),
        np.deg2rad(argument_of_periapsis_deg),
        np.deg2rad(true_anomaly_deg),
        mu_km3_s2,
    )
    return analyze_cartesian_state(
        state.position_km,
        state.velocity_km_s,
        mu_km3_s2,
        samples=samples,
        central_body_radius_km=central_body_radius_km,
    )


def _sample_true_anomalies(elements: ClassicalElements, samples: int) -> tuple[Vector, bool]:
    count = max(60, min(samples, 721))
    if elements.orbit_type in {"circular", "elliptic"}:
        return np.linspace(0.0, 2 * pi, count), True
    # The drawn arc always reaches the state itself, however far out it is.
    state = abs(_normalize_angle(elements.true_anomaly_rad + pi) - pi)
    if elements.orbit_type == "hyperbolic":
        asymptote = _safe_acos(-1.0 / elements.eccentricity)
        limit = max(0.2, asymptote - 0.04, state)
    else:
        limit = max(2.6, state)
    return np.linspace(-limit, limit, count), False


def sample_osculating_orbit(
    elements: ClassicalElements,
    mu_km3_s2: float,
    samples: int = 241,
) -> OrbitSample:
    """Sample the osculating conic in its inertial frame for plotting.

    Closed conics cover 0..2pi. Open conics stop inside their asymptotes and always reach the
    true anomaly of the state.

    The radius is p / (1 + e cos(nu)). For an almost radial orbit the sum loses every digit next to
    nu = pi, so it is written as (1 - e) + 2 e cos(nu/2)^2, with 1 - e from the energy instead of
    from the rounded eccentricity: 1 - e^2 = -2 E p / mu. The apoapsis then comes out as a (1 + e).
    """

    anomalies, closed = _sample_true_anomalies(elements, samples)
    rotation = _perifocal_to_inertial_matrix(
        elements.inclination_rad,
        elements.raan_rad,
        elements.argument_of_periapsis_rad,
    )
    eccentricity, parameter = elements.eccentricity, elements.semi_latus_rectum_km
    below_one = (
        -2.0
        * elements.specific_orbital_energy_km2_s2
        * parameter
        / (mu_km3_s2 * (1.0 + eccentricity))
    )
    positions: list[list[float]] = []
    for anomaly in anomalies:
        denominator = below_one + 2.0 * eccentricity * cos(float(anomaly) / 2) ** 2
        radius = parameter / denominator
        perifocal = np.array([radius * cos(anomaly), radius * sin(anomaly), 0.0])
        positions.append((rotation @ perifocal).tolist())
    return OrbitSample(np.rad2deg(anomalies).tolist(), positions, closed)


def analyze_cartesian_state(
    position_km: Vector | list[float],
    velocity_km_s: Vector | list[float],
    mu_km3_s2: float,
    samples: int = 241,
    central_body_radius_km: float | None = None,
) -> OrbitalElementsAnalysis:
    """Return elements and representative orbit samples for one Cartesian state."""

    position = _as_vector(position_km, "Position")
    velocity = _as_vector(velocity_km_s, "Velocity")
    if central_body_radius_km is not None and (
        not np.isfinite(central_body_radius_km) or central_body_radius_km <= 0
    ):
        raise ValidationError("Central-body radius must be finite and positive when supplied.")
    elements = cartesian_state_to_elements(position, velocity, mu_km3_s2)
    surface_intersection = (
        elements.periapsis_radius_km < central_body_radius_km
        if central_body_radius_km is not None
        else None
    )
    assumptions = [
        "Osculating two-body conic at the supplied instant.",
        f"Parabolic classification uses |e - 1| <= {PARABOLIC_TOLERANCE:.0e} together with an "
        f"energy next to zero; circular uses e < {ECCENTRICITY_TOLERANCE:.0e}.",
        "Position and velocity share one central-body-centered inertial Cartesian frame.",
        "No perturbations, body shape, atmosphere, or finite-duration forces are included.",
    ]
    if central_body_radius_km is not None:
        assumptions.append(
            "The central body is rendered as a sphere at the supplied mean radius; oblateness "
            "and topography are not represented."
        )
    return OrbitalElementsAnalysis(
        state=CartesianState(position.tolist(), velocity.tolist()),
        elements=elements,
        orbit=sample_osculating_orbit(elements, mu_km3_s2, samples),
        gravitational_parameter_km3_s2=mu_km3_s2,
        central_body_radius_km=central_body_radius_km,
        surface_intersection=surface_intersection,
        frame=FRAME_DESCRIPTION,
        assumptions=assumptions,
    )
