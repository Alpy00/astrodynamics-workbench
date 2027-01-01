import numpy as np
import pytest

from astrodynamics.exceptions import ValidationError
from astrodynamics.maneuvers import (
    analyze_maneuvers,
    bielliptic_transfer,
    combined_hohmann_plane_change,
    hohmann_transfer,
    plane_change_delta_v,
)

EARTH_MU = 398600.436


def test_earth_leo_to_geo_hohmann_reference() -> None:
    transfer = hohmann_transfer(7000.0, 42164.0, EARTH_MU)

    assert transfer.burns_km_s[0] == pytest.approx(2.3368, abs=1e-4)
    assert transfer.burns_km_s[1] == pytest.approx(1.4339, abs=1e-4)
    assert transfer.total_delta_v_km_s == pytest.approx(3.7707, abs=1e-4)
    assert transfer.transfer_time_s / 3600 == pytest.approx(5.3273, abs=1e-3)
    assert [event.direction for event in transfer.burn_events] == ["prograde", "prograde"]


def test_bielliptic_has_three_burns_and_longer_coast() -> None:
    hohmann = hohmann_transfer(7000.0, 105000.0, EARTH_MU)
    bielliptic = bielliptic_transfer(7000.0, 105000.0, 420000.0, EARTH_MU)

    assert len(bielliptic.burns_km_s) == 3
    assert bielliptic.transfer_time_s > hohmann.transfer_time_s
    assert bielliptic.total_delta_v_km_s < hohmann.total_delta_v_km_s
    assert [event.direction for event in bielliptic.burn_events] == [
        "prograde",
        "prograde",
        "retrograde",
    ]


def test_plane_change_matches_vector_geometry() -> None:
    assert plane_change_delta_v(7.5, 0.0) == 0.0
    assert plane_change_delta_v(7.5, 3.141592653589793) == pytest.approx(15.0)


def test_zero_angle_combined_maneuver_reduces_to_hohmann() -> None:
    hohmann = hohmann_transfer(7000.0, 42164.0, EARTH_MU)
    combined = combined_hohmann_plane_change(7000.0, 42164.0, 0.0, EARTH_MU)

    assert combined.total_delta_v_km_s == pytest.approx(hohmann.total_delta_v_km_s)
    assert combined.first_burn_plane_change_deg == 0.0
    assert combined.second_burn_plane_change_deg == 0.0


def test_combining_plane_change_saves_delta_v() -> None:
    combined = combined_hohmann_plane_change(7000.0, 42164.0, 0.4974188368, EARTH_MU)

    assert combined.savings_km_s > 0
    assert combined.total_delta_v_km_s < combined.separate_maneuvers_delta_v_km_s
    assert combined.second_burn_plane_change_deg > combined.first_burn_plane_change_deg
    assert all("normal" in event.direction for event in combined.burn_events)


def test_analysis_returns_sampled_geometry_and_rejects_subsurface_orbit() -> None:
    result = analyze_maneuvers(
        7000, 42164, 100000, 28.5, EARTH_MU, central_body_radius_km=6371, samples=91
    )

    assert len(result["geometry"]["hohmann_positions_km"]) == 91
    # A radius ratio of 6 is below 11.94, where the three-burn detour can never win.
    assert result["comparison"]["lower_delta_v_transfer"] == "hohmann"
    far = analyze_maneuvers(7000, 7000 * 20, 7000 * 60, 0, EARTH_MU, central_body_radius_km=6371)
    assert far["comparison"]["lower_delta_v_transfer"] == "bielliptic"  # above 15.58 it always wins
    radii = np.linalg.norm(result["geometry"]["hohmann_positions_km"], axis=1)
    assert radii[[0, -1]] == pytest.approx([7000, 42164], rel=1e-9)
    assert len(result["geometry"]["combined_transfer_positions_km"]) == 91
    with pytest.raises(ValidationError, match="exceed"):
        analyze_maneuvers(6000, 42164, 100000, 28.5, EARTH_MU, central_body_radius_km=6371)
