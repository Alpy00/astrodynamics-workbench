"""Standard air from the ground to 150 km, for flights that start or end on the Earth.

Up to 86 km the U.S. Standard Atmosphere 1976 is computed from its definition: seven layers in
which the temperature changes linearly with geopotential height, in hydrostatic balance. From 86
to 150 km the logarithm of the published density is interpolated between the table heights below.
That table, by Public Domain Aeronautical Software, is itself interpolated between a few heights
of the standard. Its own pressure, temperature and molar mass give densities up to 1% away.
Above 150 km there is no air here. Satellites that stay up for years use the table of
``orbit_lifetime`` instead, which starts where this one stops to matter.

Units: heights km (geometric, above a sphere), density kg/m³, pressure Pa, temperature K, speed
m/s. The air is dry, still and the same everywhere. Weather changes the real density at one height
by tens of percent.
"""

import numpy as np

EARTH_RADIUS_US76_KM = 6356.766  # defines the geopotential height
SEA_LEVEL_GRAVITY = 9.80665  # m/s²
GAS_CONSTANT = 287.05287  # J/(kg K), dry air
HEAT_RATIO = 1.4
LAYER_BASE_KM = np.array([0.0, 11, 20, 32, 47, 51, 71])  # geopotential
LAYER_SLOPE_K_KM = np.array([-6.5, 0, 1.0, 2.8, 0, -2.8, -2.0])
TOP_OF_LAYERS_KM = 86.0  # geometric
TOP_OF_AIR_KM = 150.0
# U.S. Standard Atmosphere 1976 above the layers, from pdas.com/bigtables.html:
# geometric height km, density kg/m³.
HIGH_KM = np.array([86.0, 90, 95, 100, 105, 110, 115, 120, 130, 140, 150])
HIGH_DENSITY = np.array(
    [6.955e-6, 3.4400e-6, 1.3873e-6, 5.6044e-7, 2.3325e-7, 9.6734e-8, 4.2794e-8, 2.2199e-8,
     8.1494e-9, 3.8313e-9, 2.0752e-9],
)  # fmt: skip


def _bases():
    temperature, pressure = [288.15], [101325.0]
    for index in range(len(LAYER_BASE_KM) - 1):
        step = LAYER_BASE_KM[index + 1] - LAYER_BASE_KM[index]
        now, slope = temperature[-1], LAYER_SLOPE_K_KM[index]
        after = now + slope * step
        lapse = SEA_LEVEL_GRAVITY / GAS_CONSTANT * 1000
        factor = (now / after) ** (lapse / slope) if slope else np.exp(-lapse * step / now)
        temperature.append(after)
        pressure.append(pressure[-1] * factor)
    return np.array(temperature), np.array(pressure)


BASE_TEMPERATURE, BASE_PRESSURE = _bases()


def _layers(height_km):
    """Temperature K and pressure Pa inside the seven layers."""
    geopotential = EARTH_RADIUS_US76_KM * height_km / (EARTH_RADIUS_US76_KM + height_km)
    band = np.searchsorted(LAYER_BASE_KM, geopotential, side="right") - 1
    base, slope = BASE_TEMPERATURE[band], LAYER_SLOPE_K_KM[band]
    above = geopotential - LAYER_BASE_KM[band]
    temperature = base + slope * above
    lapse = SEA_LEVEL_GRAVITY / GAS_CONSTANT * 1000
    with np.errstate(divide="ignore", invalid="ignore"):
        factor = np.where(
            slope == 0,
            np.exp(-lapse * above / base),
            (base / temperature) ** (lapse / np.where(slope == 0, 1, slope)),
        )
    return temperature, BASE_PRESSURE[band] * factor


def air_density(height_km):
    """Density kg/m³. Below the ground it stays at the sea-level value; above 150 km it is zero."""
    height = np.maximum(np.asarray(height_km, dtype=float), 0)
    temperature, pressure = _layers(np.minimum(height, TOP_OF_LAYERS_KM))
    low = pressure / (GAS_CONSTANT * temperature)
    high = np.exp(np.interp(height, HIGH_KM, np.log(HIGH_DENSITY)))
    result = np.where(height < TOP_OF_LAYERS_KM, low, np.where(height <= TOP_OF_AIR_KM, high, 0.0))
    return result if np.ndim(height_km) else float(result)


def air_pressure(height_km):
    """Pressure Pa in the seven layers, zero above 86 km, where it no longer changes a thrust."""
    height = np.maximum(np.asarray(height_km, dtype=float), 0)
    _, pressure = _layers(np.minimum(height, TOP_OF_LAYERS_KM))
    result = np.where(height < TOP_OF_LAYERS_KM, pressure, 0.0)
    return result if np.ndim(height_km) else float(result)


def sound_speed(height_km):
    """Speed of sound m/s. Above 86 km the value at 86 km is kept."""
    height = np.clip(np.asarray(height_km, dtype=float), 0, TOP_OF_LAYERS_KM)
    temperature, _ = _layers(height)
    result = np.sqrt(HEAT_RATIO * GAS_CONSTANT * temperature)
    return result if np.ndim(height_km) else float(result)
