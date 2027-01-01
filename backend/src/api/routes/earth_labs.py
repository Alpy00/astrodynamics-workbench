"""Validated transport contracts for the Earth-orbit laboratories."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from api.satellite_data import current_elements
from api.terrain_data import SEA, is_listed, land_of, listed_ground_m, skyline_of
from astrodynamics.earth_labs import EarthOrbit, analyze_earth_orbit
from astrodynamics.ground_network import analyze_ground_network, find_next_site
from astrodynamics.ground_tracks import GroundStation, analyze_ground_track
from astrodynamics.link_budget import RadioLink, Surroundings, analyze_link
from astrodynamics.satellite_passes import CircularOrbit, find_passes

router = APIRouter(prefix="/api/v1", tags=["Earth-orbit laboratories"])


class OrbitRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    perigee_altitude_km: float = Field(default=400, ge=150, le=100000)
    apogee_altitude_km: float = Field(default=600, ge=150, le=100000)
    inclination_deg: float = Field(default=51.6, ge=0, le=180)
    raan_deg: float = Field(default=40, ge=-360, le=360)
    argument_of_periapsis_deg: float = Field(default=20, ge=-360, le=360)
    true_anomaly_deg: float = Field(default=0, ge=-360, le=360)
    duration_hours: float = Field(default=24, ge=0.1, le=168)
    epoch_utc: str = "2026-09-05T00:00:00Z"

    def orbit(self):
        return EarthOrbit(**self.model_dump(include=set(EarthOrbit.__dataclass_fields__)))


class EarthOrbitRequest(OrbitRequest):
    samples: int = Field(default=721, ge=121, le=1441)


class PropagationRequest(EarthOrbitRequest):
    relative_tolerance: float = Field(default=1e-10, ge=1e-12, le=1e-6)


class PerturbationRequest(EarthOrbitRequest):
    j2: bool = True
    drag: bool = False
    moon: bool = False
    sun: bool = False
    cd_area_mass_m2_kg: float = Field(default=0.022, gt=0, le=10)
    density_at_400_kg_m3: float = Field(default=4e-12, gt=0, le=1e-9)
    scale_height_km: float = Field(default=60, ge=10, le=200)


class GroundTrackRequest(EarthOrbitRequest):
    duration_hours: float = Field(default=12, ge=0.1, le=72)
    station_latitude_deg: float = Field(default=41, ge=-90, le=90)
    station_longitude_deg: float = Field(default=29, ge=-180, le=180)
    station_altitude_km: float = Field(default=0, ge=-0.5, le=10)
    minimum_elevation_deg: float = Field(default=10, ge=0, le=89)


class NetworkStation(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    name: str = Field(min_length=1, max_length=40)
    latitude_deg: float = Field(ge=-90, le=90)
    longitude_deg: float = Field(ge=-180, le=180)
    altitude_km: float = Field(default=0, ge=-0.5, le=10)
    minimum_elevation_deg: float = Field(default=10, ge=0, le=89)

    def station(self):
        values = self.model_dump(exclude={"name"})
        return self.name, GroundStation(**values)


class GroundNetworkRequest(OrbitRequest):
    duration_hours: float = Field(default=24, ge=0.1, le=72)
    stations: list[NetworkStation] = Field(min_length=1, max_length=6)


class NextSiteRequest(OrbitRequest):
    """``stations`` are already there; ``candidates`` are named places to compare."""

    duration_hours: float = Field(default=24, ge=0.1, le=72)
    stations: list[NetworkStation] = Field(default=[], max_length=6)
    candidates: list[NetworkStation] = Field(default=[], max_length=80)
    minimum_elevation_deg: float = Field(default=10, ge=0, le=89)


class LinkStation(NetworkStation):
    rain_mm_h: float = Field(default=0, ge=0, le=200)

    def station(self):
        values = self.model_dump(exclude={"name", "rain_mm_h"})
        return self.name, GroundStation(**values)

    def surroundings(self, hills: bool) -> Surroundings:
        """``hills`` reads the height map, for places that are not listed from the internet."""
        place = self.latitude_deg, self.longitude_deg
        skyline = skyline_of(*place) if hills else None
        ground = skyline.ground_m if skyline else listed_ground_m(*place)
        known = skyline is not None or is_listed(*place)
        return Surroundings(skyline, ground / 1000, self.rain_mm_h, known)


class LinkBudgetRequest(OrbitRequest):
    """One satellite radio, and the same dish and receiver at every station."""

    duration_hours: float = Field(default=24, ge=0.1, le=72)
    stations: list[LinkStation] = Field(min_length=1, max_length=6)
    hills: bool = False
    frequency_ghz: float = Field(default=2.25, ge=0.1, le=100)
    transmitter_power_w: float = Field(default=0.5, ge=1e-6, le=1e6)
    satellite_antenna_gain_dbi: float = Field(default=6, ge=-30, le=80)
    dish_diameter_m: float = Field(default=1.2, ge=0.05, le=500)
    dish_efficiency: float = Field(default=0.55, ge=0.05, le=1)
    system_noise_k: float = Field(default=150, ge=2, le=1e5)
    zenith_loss_db: float = Field(default=0.1, ge=0, le=50)
    other_losses_db: float = Field(default=3, ge=0, le=60)
    data_rate_bps: float = Field(default=5e6, ge=0.01, le=1e12)
    required_ebn0_db: float = Field(default=4.5, ge=-1.59, le=40)
    required_margin_db: float = Field(default=3, ge=0, le=40)
    antenna_aim: Literal["station", "down"] = "station"
    aiming_error_deg: float = Field(default=0, ge=0, le=90)
    bandwidth_mhz: float | None = Field(default=None, ge=1e-6, le=1e5)
    coding: str | None = Field(default=None, max_length=20)
    bits_per_symbol: float = Field(default=1, ge=0.01, le=12)

    def link(self):
        return RadioLink(**self.model_dump(include=set(RadioLink.__dataclass_fields__)))


class LandRequest(BaseModel):
    """A place on Earth. Places that are not listed are read from the internet."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    latitude_deg: float = Field(ge=-90, le=90)
    longitude_deg: float = Field(ge=-180, le=180)


class PassRequest(BaseModel):
    """A listed satellite, or ``own`` with a circular orbit. No start time means now."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    satellite: str = "iss"
    latitude_deg: float = 41.01
    longitude_deg: float = 28.98
    altitude_km: float = 0
    minimum_elevation_deg: float = 10
    start_utc: str | None = None
    days: float = 5
    orbit_height_km: float = 550
    orbit_tilt_deg: float = 53


@router.post("/ground-tracks/passes")
def satellite_passes(request: PassRequest):
    start = request.start_utc or datetime.now(UTC).isoformat(timespec="seconds")
    if request.satellite == "own":
        name = "Your satellite"
        elements = CircularOrbit(request.orbit_height_km, request.orbit_tilt_deg).elements(start)
    else:
        name, elements = current_elements(request.satellite)
    station = GroundStation(
        request.latitude_deg,
        request.longitude_deg,
        request.altitude_km,
        request.minimum_elevation_deg,
    )
    result = find_passes(elements, station, start, request.days)
    return {"satellite": name, "live_data": request.satellite != "own", **result}


@router.post("/propagation/analyze")
def propagation(request: PropagationRequest):
    return analyze_earth_orbit(request.orbit(), rtol=request.relative_tolerance)


@router.post("/perturbations/analyze")
def perturbations(request: PerturbationRequest):
    return analyze_earth_orbit(
        request.orbit(),
        perturbations=True,
        j2=request.j2,
        drag=request.drag,
        moon=request.moon,
        sun=request.sun,
        cd_area_mass=request.cd_area_mass_m2_kg,
        density_400=request.density_at_400_kg_m3,
        scale_height=request.scale_height_km,
    )


@router.post("/ground-tracks/analyze")
def ground_tracks(request: GroundTrackRequest):
    return analyze_ground_track(
        request.orbit(),
        GroundStation(
            request.station_latitude_deg,
            request.station_longitude_deg,
            request.station_altitude_km,
            request.minimum_elevation_deg,
        ),
    )


@router.post("/ground-network/analyze")
def ground_network(request: GroundNetworkRequest):
    return analyze_ground_network(request.orbit(), [item.station() for item in request.stations])


@router.post("/ground-network/sites")
def next_site(request: NextSiteRequest):
    return find_next_site(
        request.orbit(),
        [item.station() for item in request.stations],
        [item.station() for item in request.candidates],
        request.minimum_elevation_deg,
    )


@router.post("/link-budget/analyze")
def link_budget(request: LinkBudgetRequest):
    return analyze_link(
        request.orbit(),
        [item.station() for item in request.stations],
        request.link(),
        [item.surroundings(request.hills) for item in request.stations],
    )


@router.post("/terrain/land")
def land(request: LandRequest):
    """Heights (m above sea level) around a place, row by row from the north-west corner.

    ``null`` marks the sea. The station stands in the middle of the square.
    """
    found = land_of(request.latitude_deg, request.longitude_deg)
    rows = found.heights_m.tolist()
    return {
        "half_width_km": found.half_width_km,
        "heights_m": [[None if height == SEA else height for height in row] for row in rows],
    }
