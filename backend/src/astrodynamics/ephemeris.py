"""Solar-system ephemerides with explicit origin, axes, units, and time scales."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from functools import lru_cache

import astropy.units as u
import numpy as np
from astropy.coordinates import get_body_barycentric_posvel
from astropy.time import Time
from numpy.typing import NDArray

from astrodynamics.bodies import SUPPORTED_BODIES
from astrodynamics.exceptions import EphemerisError
from astrodynamics.frames import HELIOCENTRIC_ICRS

Vector = NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class EphemerisState:
    """A heliocentric inertial Cartesian state at one epoch.

    Position is in km and velocity in km/s. The origin is the instantaneous
    Astropy Sun barycentric state and the axes remain parallel to ICRS.
    """

    body: str
    epoch_utc: str
    epoch_tdb: str
    position_km: Vector
    velocity_km_s: Vector
    frame: str = HELIOCENTRIC_ICRS
    ephemeris: str = "astropy-builtin"


def date_to_utc_iso(epoch: date | datetime) -> str:
    """Represent a date/datetime as an explicit UTC ISO timestamp.

    Plain dates mean midnight UTC. Datetimes must already carry a time-zone.
    """

    if isinstance(epoch, datetime):
        if epoch.tzinfo is None:
            raise ValueError("Datetime ephemeris epochs must include a time-zone.")
        return epoch.astimezone(UTC).isoformat()
    return datetime.combine(epoch, time.min, tzinfo=UTC).isoformat()


@lru_cache(maxsize=4096)
def get_heliocentric_state(body: str, epoch_utc: str) -> EphemerisState:
    """Return an Astropy built-in heliocentric state in ICRS-parallel axes.

    Parameters
    ----------
    body:
        Lower-case Astropy body key. The milestone permits ``earth`` and ``mars``.
    epoch_utc:
        ISO-8601 timestamp with an explicit UTC offset.

    Notes
    -----
    Astropy evaluates its built-in solar-system ephemeris at the corresponding
    TDB instant. Subtracting the Sun barycentric state from the body's barycentric
    ICRS state changes the origin without rotating the axes.
    """

    if body not in SUPPORTED_BODIES or body == "sun":
        raise EphemerisError(f"Unsupported ephemeris body: {body!r}.")
    try:
        if epoch_utc.endswith("Z"):
            # Astropy supports leap-second timestamps, unlike datetime.
            epoch = Time(epoch_utc[:-1], format="isot", scale="utc")
        else:
            parsed_epoch = datetime.fromisoformat(epoch_utc)
            if parsed_epoch.tzinfo is None:
                raise ValueError("epoch must include an explicit UTC offset")
            epoch = Time(parsed_epoch.astimezone(UTC), scale="utc")
        epoch.precision = 9
        body_position, body_velocity = get_body_barycentric_posvel(body, epoch, ephemeris="builtin")
        sun_position, sun_velocity = get_body_barycentric_posvel("sun", epoch, ephemeris="builtin")
        position = (body_position.xyz - sun_position.xyz).to_value(u.km)
        velocity = (body_velocity.xyz - sun_velocity.xyz).to_value(u.km / u.s)
    except (TypeError, ValueError, OSError) as exc:
        raise EphemerisError(f"Could not evaluate {body} ephemeris at {epoch_utc}: {exc}") from exc

    return EphemerisState(
        body=body,
        epoch_utc=epoch.utc.isot + "Z",
        epoch_tdb=epoch.tdb.isot,
        position_km=np.frombuffer(
            np.asarray(position, dtype=np.float64).tobytes(), dtype=np.float64
        ),
        velocity_km_s=np.frombuffer(
            np.asarray(velocity, dtype=np.float64).tobytes(), dtype=np.float64
        ),
    )


@lru_cache(maxsize=10000)
def _tdb_midnight(day: date) -> tuple[float, float]:
    """A UTC civil midnight as the two parts of its TDB Julian date."""
    moment = Time(day.isoformat(), scale="utc").tdb
    return float(moment.jd1), float(moment.jd2)


def tdb_elapsed_seconds(departure: date, arrival: date) -> float:
    """Elapsed TDB seconds between two UTC civil midnights, including leap seconds."""
    first, second = _tdb_midnight(departure), _tdb_midnight(arrival)
    return ((second[0] - first[0]) + (second[1] - first[1])) * 86400.0
