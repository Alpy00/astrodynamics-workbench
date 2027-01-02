import numpy as np
import pytest

from astrodynamics.exceptions import ValidationError
from astrodynamics.orbital_elements import (
    analyze_cartesian_state,
    cartesian_state_to_elements,
    classical_elements_degrees_to_analysis,
    classical_elements_to_cartesian_state,
)

EARTH_MU_KM3_S2 = 398_600.4418


def test_reference_state_matches_known_classical_elements() -> None:
    elements = cartesian_state_to_elements(
        [6524.834, 6862.875, 6448.296],
        [4.901327, 5.533756, -1.976341],
        EARTH_MU_KM3_S2,
    )

    assert elements.semi_major_axis_km == pytest.approx(36_127.34, rel=2e-5)
    assert elements.eccentricity == pytest.approx(0.832853, abs=1e-6)
    assert elements.inclination_deg == pytest.approx(87.8691, abs=1e-3)
    assert elements.raan_deg == pytest.approx(227.8983, abs=1e-3)
    assert elements.argument_of_periapsis_deg == pytest.approx(53.3849, abs=1e-3)
    assert elements.true_anomaly_deg == pytest.approx(92.3352, abs=1e-3)
    assert elements.orbit_type == "elliptic"


def test_general_elements_state_round_trip() -> None:
    analysis = classical_elements_degrees_to_analysis(
        semi_major_axis_km=12_000.0,
        eccentricity=0.31,
        inclination_deg=63.4,
        raan_deg=142.0,
        argument_of_periapsis_deg=38.0,
        true_anomaly_deg=127.0,
        mu_km3_s2=EARTH_MU_KM3_S2,
        samples=181,
    )
    reconstructed = classical_elements_to_cartesian_state(
        analysis.elements.semi_major_axis_km,
        analysis.elements.eccentricity,
        analysis.elements.inclination_rad,
        analysis.elements.raan_rad,
        analysis.elements.argument_of_periapsis_rad,
        analysis.elements.true_anomaly_rad,
        EARTH_MU_KM3_S2,
    )

    np.testing.assert_allclose(reconstructed.position_km, analysis.state.position_km, atol=1e-9)
    np.testing.assert_allclose(
        reconstructed.velocity_km_s, analysis.state.velocity_km_s, atol=1e-12
    )
    assert len(analysis.orbit.positions_km) == 181
    assert analysis.orbit.closed is True


def test_circular_equatorial_singularity_uses_true_longitude() -> None:
    circular_speed = np.sqrt(EARTH_MU_KM3_S2 / 7_000.0)
    elements = cartesian_state_to_elements(
        [7_000.0, 0.0, 0.0], [0.0, circular_speed, 0.0], EARTH_MU_KM3_S2
    )

    assert elements.eccentricity < 1e-12
    assert elements.inclination_deg == pytest.approx(0.0)
    assert elements.raan_deg == 0.0
    assert elements.argument_of_periapsis_deg == 0.0
    assert elements.true_anomaly_deg == pytest.approx(0.0)
    assert "true longitude" in elements.singularity_convention


def test_hyperbolic_elements_round_trip_and_open_sample() -> None:
    analysis = classical_elements_degrees_to_analysis(
        semi_major_axis_km=-14_000.0,
        eccentricity=1.6,
        inclination_deg=28.0,
        raan_deg=45.0,
        argument_of_periapsis_deg=70.0,
        true_anomaly_deg=30.0,
        mu_km3_s2=EARTH_MU_KM3_S2,
        samples=160,
    )

    assert analysis.elements.orbit_type == "hyperbolic"
    assert analysis.elements.apoapsis_radius_km is None
    assert analysis.elements.orbital_period_s is None
    assert analysis.orbit.closed is False
    assert len(analysis.orbit.positions_km) == 160

    state = analysis.state
    back = cartesian_state_to_elements(state.position_km, state.velocity_km_s, EARTH_MU_KM3_S2)
    assert back.semi_major_axis_km == pytest.approx(-14_000.0, rel=1e-10)
    assert back.eccentricity == pytest.approx(1.6, rel=1e-10)
    assert back.inclination_deg == pytest.approx(28.0, abs=1e-9)
    assert back.raan_deg == pytest.approx(45.0, abs=1e-9)
    assert back.argument_of_periapsis_deg == pytest.approx(70.0, abs=1e-9)
    assert back.true_anomaly_deg == pytest.approx(30.0, abs=1e-9)
    # By hand: r = a (1 - e^2) / (1 + e cos(nu)) and v^2 = mu (2 / r - 1 / a).
    radius = 14_000 * (1.6**2 - 1) / (1 + 1.6 * np.cos(np.pi / 6))
    speed = np.sqrt(EARTH_MU_KM3_S2 * (2 / radius + 1 / 14_000))
    assert np.linalg.norm(state.position_km) == pytest.approx(radius, rel=1e-12)
    assert np.linalg.norm(state.velocity_km_s) == pytest.approx(speed, rel=1e-12)


@pytest.mark.parametrize(
    ("eccentricity", "inclination", "raan", "periapsis", "anomaly", "expected"),
    [
        (0.0, 40.0, 70.0, 0.0, 30.0, (70.0, 0.0, 30.0)),  # circular: argument of latitude
        (0.2, 0.0, 0.0, 50.0, 30.0, (0.0, 50.0, 30.0)),  # equatorial: longitude of periapsis
        (0.2, 180.0, 0.0, 50.0, 30.0, (0.0, 50.0, 30.0)),  # the same, flown backward
    ],
)
def test_singular_orbits_keep_the_documented_angles(
    eccentricity, inclination, raan, periapsis, anomaly, expected
):
    state = classical_elements_to_cartesian_state(
        9_000.0, eccentricity, *np.radians([inclination, raan, periapsis, anomaly]), EARTH_MU_KM3_S2
    )
    found = cartesian_state_to_elements(state.position_km, state.velocity_km_s, EARTH_MU_KM3_S2)
    assert (
        found.raan_deg, found.argument_of_periapsis_deg, found.true_anomaly_deg
    ) == pytest.approx(expected, abs=1e-6)  # fmt: skip
    assert found.inclination_deg == pytest.approx(inclination, abs=1e-6)


def test_parabolic_state_has_no_finite_semi_major_axis() -> None:
    radius = 7_000.0
    escape_speed = np.sqrt(2 * EARTH_MU_KM3_S2 / radius)
    analysis = analyze_cartesian_state(
        [radius, 0.0, 0.0], [0.0, escape_speed, 0.0], EARTH_MU_KM3_S2, samples=100
    )

    assert analysis.elements.orbit_type == "parabolic"
    assert analysis.elements.semi_major_axis_km is None
    assert analysis.elements.apoapsis_radius_km is None
    assert analysis.orbit.closed is False


@pytest.mark.parametrize("speed", [1e-10, 1e-8, 1e-7, 1e-6, 1e-4, 0.01, 1.0, 7.5])
@pytest.mark.parametrize("samples", [241, 240])
def test_a_drawn_ellipse_never_leaves_its_apsides(speed: float, samples: int) -> None:
    """Thrown sideways almost without speed, the state is the apoapsis of a needle."""
    analysis = analyze_cartesian_state([7000, 0, 0], [0, speed, 0], 398600.436, samples=samples)
    elements = analysis.elements
    radius = np.linalg.norm(analysis.orbit.positions_km, axis=1)
    assert elements.orbit_type == "elliptic"
    assert radius.max() <= elements.apoapsis_radius_km * (1 + 1e-12)
    assert radius.min() >= elements.periapsis_radius_km * (1 - 1e-9)
    if samples == 241:
        # Rounding pi moves the last point of the thinnest needle by a fraction of a micrometre.
        assert radius.max() == pytest.approx(7000, rel=1e-9)


def test_the_drawn_radius_is_the_textbook_one_for_an_ordinary_orbit() -> None:
    analysis = analyze_cartesian_state([7000, -1210, 1300], [1.1, 7.2, 1.0], 398600.4418)
    elements, anomalies = analysis.elements, np.deg2rad(analysis.orbit.true_anomaly_deg)
    expected = elements.semi_latus_rectum_km / (1 + elements.eccentricity * np.cos(anomalies))
    radius = np.linalg.norm(analysis.orbit.positions_km, axis=1)
    assert np.allclose(radius, expected, rtol=1e-12)


def test_an_almost_radial_escape_is_drawn_through_its_state() -> None:
    """The same loss of digits threatened open orbits, next to their asymptote."""
    analysis = analyze_cartesian_state([7000, 0, 0], [20, 1e-7, 0], 398600.436)
    points = np.array(analysis.orbit.positions_km)
    assert analysis.elements.orbit_type == "hyperbolic" and np.all(np.isfinite(points))
    assert np.allclose(points[-1], [7000, 0, 0], rtol=0, atol=1)


def test_radial_state_is_rejected() -> None:
    with pytest.raises(ValidationError, match="Radial states"):
        cartesian_state_to_elements([7_000.0, 0.0, 0.0], [1.0, 0.0, 0.0], EARTH_MU_KM3_S2)


def test_mean_radius_flags_a_surface_intersection() -> None:
    circular_speed = np.sqrt(EARTH_MU_KM3_S2 / 6_200.0)
    analysis = analyze_cartesian_state(
        [6_200.0, 0.0, 0.0],
        [0.0, circular_speed, 0.0],
        EARTH_MU_KM3_S2,
        central_body_radius_km=6_371.0,
    )

    assert analysis.central_body_radius_km == 6_371.0
    assert analysis.surface_intersection is True
    assert any("mean radius" in assumption for assumption in analysis.assumptions)
