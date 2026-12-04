from datetime import date

import astropy.units as u
import numpy as np
from astropy.coordinates import get_body_barycentric_posvel
from astropy.time import Time

from astrodynamics.bodies import SUPPORTED_BODIES
from astrodynamics.constants import DAY_S
from astrodynamics.ephemeris import date_to_utc_iso, get_heliocentric_state
from astrodynamics.frames import HELIOCENTRIC_ICRS
from astrodynamics.units import days_to_seconds, seconds_to_days


def test_day_second_conversions_are_exact_in_internal_convention() -> None:
    assert days_to_seconds(1.0) == DAY_S
    assert seconds_to_days(DAY_S * 2.5) == 2.5


def test_solar_system_body_catalog_includes_planets_and_moon() -> None:
    assert set(SUPPORTED_BODIES) == {
        "sun",
        "mercury",
        "venus",
        "earth",
        "moon",
        "mars",
        "jupiter",
        "saturn",
        "uranus",
        "neptune",
    }
    assert SUPPORTED_BODIES["earth"].mean_radius_km == 6_371.0084
    assert SUPPORTED_BODIES["moon"].mean_radius_km == 1_737.4


def test_ephemeris_conversion_is_body_minus_sun_in_icrs_axes() -> None:
    epoch = date(2033, 4, 26)
    state = get_heliocentric_state("earth", date_to_utc_iso(epoch))
    astropy_epoch = Time("2033-04-26T00:00:00", scale="utc")
    earth_position, earth_velocity = get_body_barycentric_posvel(
        "earth", astropy_epoch, ephemeris="builtin"
    )
    sun_position, sun_velocity = get_body_barycentric_posvel(
        "sun", astropy_epoch, ephemeris="builtin"
    )

    np.testing.assert_allclose(
        state.position_km, (earth_position.xyz - sun_position.xyz).to_value(u.km), rtol=0, atol=1e-6
    )
    np.testing.assert_allclose(
        state.velocity_km_s,
        (earth_velocity.xyz - sun_velocity.xyz).to_value(u.km / u.s),
        rtol=0,
        atol=1e-12,
    )
    assert state.frame == HELIOCENTRIC_ICRS
    assert state.epoch_utc.endswith("Z")
    assert state.epoch_tdb
