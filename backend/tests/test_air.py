import numpy as np
import pytest

from astrodynamics.air import air_density, air_pressure, sound_speed

# U.S. Standard Atmosphere 1976, as printed by Public Domain Aeronautical Software.
PUBLISHED = {
    0: 1.225, 5: 7.3643e-1, 10: 4.135e-1, 20: 8.891e-2, 30: 1.841e-2, 40: 3.995e-3, 50: 1.027e-3,
    60: 3.096e-4, 70: 8.281e-5, 80: 1.845e-5, 90: 3.44e-6, 100: 5.6044e-7, 110: 9.6734e-8,
    120: 2.2199e-8, 150: 2.0752e-9,
}  # fmt: skip


# Pressure (Pa), temperature (K) and molar mass (kg/kmol) from other columns of the same source.
ABOVE_THE_LAYERS = {
    90: (1.8435e-1, 186.867, 28.906), 95: (7.5775e-2, 188.418, 28.734),
    100: (3.2012e-2, 195.081, 28.400), 105: (1.4423e-2, 208.835, 27.881),
    110: (7.1493e-3, 240.000, 27.267), 115: (4.0037e-3, 300.000, 26.681),
    120: (2.5366e-3, 360.000, 26.205), 130: (1.2503e-3, 469.268, 25.437),
    140: (7.2029e-4, 559.627, 24.753), 150: (4.5422e-4, 634.392, 24.100),
}  # fmt: skip


@pytest.mark.parametrize("height", ABOVE_THE_LAYERS)
def test_density_above_the_layers_follows_the_gas_law(height):
    """Above 86 km the code holds the table itself, so the gas law is the independent check."""
    pressure, temperature, molar_mass = ABOVE_THE_LAYERS[height]
    density = pressure * molar_mass / (8314.32 * temperature)
    assert air_density(height) == pytest.approx(density, rel=1.1e-2)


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
