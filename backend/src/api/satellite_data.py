"""Public orbit data for a short list of well-known satellites, fetched from CelesTrak.

Only the catalogue number leaves this computer. CelesTrak refreshes its data every two hours
and asks clients not to fetch more often, so each answer is reused for that long.
"""

import json
import ssl
import time
import urllib.request
from functools import lru_cache

import certifi

from astrodynamics.exceptions import AstrodynamicsError
from astrodynamics.sgp4 import MeanElements

URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR={number}&FORMAT=JSON"
REUSE_S = 7200
TIMEOUT_S = 10
SATELLITES = {
    "iss": ("International Space Station", 25544),
    "tiangong": ("Tiangong space station", 48274),
    "hubble": ("Hubble Space Telescope", 20580),
    "landsat-9": ("Landsat 9", 49260),
    "sentinel-2a": ("Sentinel-2A", 40697),
    "noaa-20": ("NOAA-20", 43013),
}


class SatelliteDataError(AstrodynamicsError):
    """Public orbit data could not be read."""


@lru_cache(maxsize=32)
def _read(number: int, _slot: int) -> MeanElements:
    request = urllib.request.Request(
        URL.format(number=number), headers={"User-Agent": "Mozilla/5.0 (compatible; python-urllib)"}
    )
    context = ssl.create_default_context(cafile=certifi.where())
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S, context=context) as response:
            row = json.loads(response.read(20_000))[0]
        return MeanElements(
            epoch_utc=row["EPOCH"] + "Z",
            mean_motion_rev_day=float(row["MEAN_MOTION"]),
            eccentricity=float(row["ECCENTRICITY"]),
            inclination_deg=float(row["INCLINATION"]),
            raan_deg=float(row["RA_OF_ASC_NODE"]),
            argument_of_perigee_deg=float(row["ARG_OF_PERICENTER"]),
            mean_anomaly_deg=float(row["MEAN_ANOMALY"]),
            bstar=float(row["BSTAR"]),
        )
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        raise SatelliteDataError(
            "The satellite's current orbit could not be downloaded from CelesTrak. Check the "
            "internet connection, or choose “My own satellite”, which works offline."
        ) from exc


def current_elements(key: str) -> tuple[str, MeanElements]:
    """Name and latest public mean elements of a listed satellite."""
    if key not in SATELLITES:
        raise SatelliteDataError("This satellite is not in the list.")
    name, number = SATELLITES[key]
    return name, _read(number, int(time.time() // REUSE_S))
