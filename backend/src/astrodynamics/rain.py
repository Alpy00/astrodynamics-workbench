"""How much of a radio signal rain takes away on its slanted way to the ground.

Specific attenuation follows ITU-R P.838-3 and the path through the rain ITU-R P.618-13, section
2.2.1.1. That method answers which loss is exceeded in 0.01% of a year at a place where this rain
rate is exceeded in 0.01% of a year. It knows that heavy rain falls in small cells, so the rain
is not equally strong along the whole path. Here the same path stands for one moment of rain.

Frequency is GHz, rain rate mm/h, heights and lengths km, angles deg and losses positive dB.
The wave is circularly polarized.
"""

import numpy as np

from astrodynamics.exceptions import ValidationError

# P.838-3, tables 1 to 4: a, b, c of each bell curve, then the slope and the constant.
_K_H = (
    (
        (-5.33980, -0.10008, 1.13098),
        (-0.35351, 1.26970, 0.45400),
        (-0.23789, 0.86036, 0.15354),
        (-0.94158, 0.64552, 0.16817),
    ),
    -0.18961,
    0.71147,
)
_K_V = (
    (
        (-3.80595, 0.56934, 0.81061),
        (-3.44965, -0.22911, 0.51059),
        (-0.39902, 0.73042, 0.11899),
        (0.50167, 1.07319, 0.27195),
    ),
    -0.16398,
    0.63297,
)
_A_H = (
    (
        (-0.14318, 1.82442, -0.55187),
        (0.29591, 0.77564, 0.19822),
        (0.32177, 0.63773, 0.13164),
        (-5.37610, -0.96230, 1.47828),
        (16.1721, -3.29980, 3.43990),
    ),
    0.67849,
    -1.95537,
)
_A_V = (
    (
        (-0.07771, 2.33840, -0.76284),
        (0.56727, 0.95545, 0.54039),
        (-0.20238, 1.14520, 0.26809),
        (-48.2991, 0.791669, 0.116226),
        (48.5833, 0.791459, 0.116479),
    ),
    -0.053739,
    0.83433,
)

CIRCULAR_DEG = 45.0
# Below 1 GHz the curves end, and rain takes next to nothing. P.618 ends at 55 GHz.
LOWEST_GHZ, HIGHEST_GHZ = 1.0, 55.0
HIGHEST_RATE_MM_H = 200.0
# Rain is warm and glows in radio waves. P.618 uses this temperature for the added noise.
RAIN_TEMPERATURE_K = 275.0


def _curve(frequency_ghz: float, table) -> float:
    bells, slope, constant = table
    x = np.log10(frequency_ghz)
    return sum(a * np.exp(-(((x - b) / c) ** 2)) for a, b, c in bells) + slope * x + constant


def specific_attenuation(
    rate_mm_h: float, frequency_ghz: float, elevation_deg=0.0, tilt_deg: float = CIRCULAR_DEG
):
    """Loss per kilometre of rain (dB/km), k R^alpha with the coefficients of P.838-3."""
    k_h, k_v = 10 ** _curve(frequency_ghz, _K_H), 10 ** _curve(frequency_ghz, _K_V)
    a_h, a_v = _curve(frequency_ghz, _A_H), _curve(frequency_ghz, _A_V)
    turn = np.cos(np.radians(elevation_deg)) ** 2 * np.cos(np.radians(2 * tilt_deg))
    k = (k_h + k_v + (k_h - k_v) * turn) / 2
    alpha = (k_h * a_h + k_v * a_v + (k_h * a_h - k_v * a_v) * turn) / (2 * k)
    return k * rate_mm_h**alpha


def rain_height_km(latitude_deg: float) -> float:
    """Height above sea level up to which water falls as rain, from the latitude alone.

    This is the mean height of 0 deg C in ITU-R P.839-2. Newer editions use a map instead, and
    differ by some hundred metres.
    """
    if latitude_deg > 23:
        height = 5 - 0.075 * (latitude_deg - 23)
    elif latitude_deg >= -21:
        height = 5.0
    else:
        height = 5 + 0.1 * (latitude_deg + 21)
    return max(0.0, height)


def rain_loss_db(
    rate_mm_h: float,
    frequency_ghz: float,
    elevation_deg,
    latitude_deg: float,
    station_height_km: float = 0.0,
    top_km: float | None = None,
    tilt_deg: float = CIRCULAR_DEG,
):
    """Loss on the way through the rain (dB) for elevations of at least 5 deg."""
    elevation = np.asarray(elevation_deg, dtype=float)
    if not np.isfinite(rate_mm_h) or not 0 <= rate_mm_h <= HIGHEST_RATE_MM_H:
        raise ValidationError(f"Rain must lie between 0 and {HIGHEST_RATE_MM_H:.0f} mm/h.")
    top = rain_height_km(latitude_deg) if top_km is None else top_km
    depth = top - station_height_km
    if rate_mm_h == 0 or depth <= 0:
        return np.zeros_like(elevation)
    if frequency_ghz > HIGHEST_GHZ:
        raise ValidationError(f"The rain method ends at {HIGHEST_GHZ:.0f} GHz.")
    frequency = max(frequency_ghz, LOWEST_GHZ)
    # At exactly 90 deg the ground track has no length. A hair less gives the same loss.
    angle = np.radians(np.minimum(elevation, 89.99))
    each_km = specific_attenuation(rate_mm_h, frequency, elevation, tilt_deg)
    ground = depth / np.tan(angle)
    narrow = 1 / (
        1 + 0.78 * np.sqrt(ground * each_km / frequency) - 0.38 * (1 - np.exp(-2 * ground))
    )
    # The path leaves the rain through its side or through its top.
    side = np.arctan2(depth, ground * narrow) > angle
    length = np.where(side, ground * narrow / np.cos(angle), depth / np.sin(angle))
    climate = max(0.0, 36 - abs(latitude_deg))
    upward = 1 / (
        1
        + np.sqrt(np.sin(angle))
        * (
            31 * (1 - np.exp(-elevation / (1 + climate))) * np.sqrt(length * each_km) / frequency**2
            - 0.45
        )
    )
    return each_km * length * upward


def rain_noise_k(loss_db):
    """Noise temperature that the rain adds at the antenna (K)."""
    return RAIN_TEMPERATURE_K * (1 - 10 ** (-np.asarray(loss_db) / 10))
