"""Rain loss: the validation examples that ITU publishes for P.838 and P.618."""

import numpy as np
import pytest

from astrodynamics.exceptions import ValidationError
from astrodynamics.rain import (
    rain_height_km,
    rain_loss_db,
    rain_noise_k,
    specific_attenuation,
)


@pytest.mark.parametrize(
    ("frequency", "elevation", "rate", "tilt", "expected"),
    [
        (14.25, 31.07699124, 26.48052, 0, 1.58130839),
        (29.0, 31.07699124, 26.48052, 0, 5.02180189),
        (14.25, 48.24117054, 63.62668149, 90, 3.72901264),
        (29.0, 48.24117054, 63.62668149, 90, 10.28699163),
    ],
)
def test_loss_per_kilometre_matches_the_itu_examples(frequency, elevation, rate, tilt, expected):
    assert specific_attenuation(rate, frequency, elevation, tilt) == pytest.approx(
        expected, rel=1e-4
    )


# Latitude, station height, frequency, elevation, tilt, rain rate, length up to the rain height,
# loss. ITU-R study group 3 validation examples for P.618-13, exceeded in 0.01% of the year.
EXAMPLES = [
    (51.5, 0.031382984, 14.25, 31.07699124, 0, 26.48052, 4.690817392, 6.798072267),
    (41.9, 0.046122988, 14.25, 40.232036, 0, 33.936232, 4.646913874, 8.223265009),
    (33.94, 0, 14.25, 46.35969261, 0, 27.13586832, 3.542006965, 5.941806096),
    (51.5, 0.031382984, 29, 31.07699124, 0, 26.48052, 4.690817392, 23.44444523),
    (41.9, 0.046122988, 29, 40.232036, 0, 33.936232, 4.646913874, 28.74272193),
    (33.94, 0, 29, 46.35969261, 0, 27.13586832, 3.542006965, 21.24861968),
    (22.9, 0, 14.25, 22.27833468, 0, 50.639304, 10.96995451, 18.94410356),
    (25.78, 0.00861728, 14.25, 52.67898486, 0, 78.2994993, 5.735098894, 16.42980703),
    (28.717, 0.209383699, 14.25, 48.24117054, 90, 63.61888808, 6.768266217, 14.87213733),
    (3.133, 0.051251456, 14.25, 85.80459566, 90, 99.15117186, 4.91990658, 21.61057916),
    (28.717, 0.209383699, 29, 48.24117054, 90, 63.61888808, 6.768266217, 52.83372062),
    (9.05, 2.539861878, 29, 20.14335809, 90, 42.91007183, 6.516372436, 35.97037673),
]


@pytest.mark.parametrize("example", EXAMPLES)
def test_whole_path_matches_the_itu_examples(example):
    latitude, height, frequency, elevation, tilt, rate, length, expected = example
    top = height + length * np.sin(np.radians(elevation))
    loss = rain_loss_db(rate, frequency, elevation, latitude, height, top, tilt)
    assert loss == pytest.approx(expected, rel=2e-3)


def test_rain_hurts_high_frequencies_and_low_passes():
    def loss(rate, frequency, elevation):
        return float(rain_loss_db(rate, frequency, elevation, 41))

    assert loss(0, 26, 10) == 0
    assert loss(50, 2.25, 10) < 0.5
    assert loss(50, 8.2, 10) < loss(50, 26, 10) / 4
    assert loss(10, 26, 30) < loss(50, 26, 30)
    # Higher in the sky the empirical method is almost flat and can even rise a little.
    assert np.all(np.diff(rain_loss_db(25, 26, np.linspace(5, 55, 60), 41)) < 0)
    # Above the rain there is nothing to cross.
    assert float(rain_loss_db(50, 26, 30, 41, station_height_km=4)) == 0


def test_height_of_the_rain_and_its_noise():
    assert rain_height_km(0) == 5
    assert rain_height_km(41) == pytest.approx(3.65)
    assert rain_height_km(-41) == pytest.approx(3.0)
    assert rain_height_km(-90) == 0
    assert rain_noise_k(0) == 0
    # Half of the signal lost: half of the glow of the rain reaches the dish.
    assert rain_noise_k(3.0103) == pytest.approx(137.5, abs=0.01)


def test_values_outside_the_method_are_rejected():
    for rate, frequency in ((-1, 10), (500, 10), (float("nan"), 10), (10, 80)):
        with pytest.raises(ValidationError):
            rain_loss_db(rate, frequency, 30, 41)
    assert float(rain_loss_db(0, 80, 30, 41)) == 0
