import numpy as np
import pytest

from astrodynamics.air import air_density, air_pressure, sound_speed

# U.S. Standard Atmosphere 1976, as printed by Public Domain Aeronautical Software.
PUBLISHED = {
    0: 1.225, 5: 7.3643e-1, 10: 4.135e-1, 20: 8.891e-2, 30: 1.841e-2, 40: 3.995e-3, 50: 1.027e-3,
    60: 3.096e-4, 70: 8.281e-5, 80: 1.845e-5, 90: 3.44e-6, 100: 5.6044e-7, 110: 9.6734e-8,
    120: 2.2199e-8, 150: 2.0752e-9,
}  # fmt: skip


@pytest.mark.parametrize("height", PUBLISHED)
def test_density_matches_the_published_table(height):
    assert air_density(height) == pytest.approx(PUBLISHED[height], rel=6e-4)


def test_pressure_and_sound_at_the_ground():
    assert air_pressure(0) == pytest.approx(101325)
    assert air_pressure(11.019) == pytest.approx(22632, rel=1e-3)
    assert sound_speed(0) == pytest.approx(340.29, abs=0.01)


def test_density_falls_all_the_way_up_without_a_jump_and_then_ends():
    height = np.linspace(0, 150, 6001)
    density = air_density(height)
    assert np.all(np.diff(density) < 0)
    assert np.max(-np.diff(np.log(density))) < 0.006
    assert air_density(150.1) == 0


def test_hydrostatic_balance():
    """The pressure lost over one metre is the weight of that metre of air."""
    for height in (1.0, 15.0, 25.0, 40.0, 49.0, 60.0, 80.0):
        gravity = 9.80665 * (6356.766 / (6356.766 + height)) ** 2
        slope = (air_pressure(height + 5e-4) - air_pressure(height - 5e-4)) / 1.0
        assert slope == pytest.approx(-air_density(height) * gravity, rel=1e-5)
