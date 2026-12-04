"""Validated transport contracts for the three Earth-orbit laboratories."""

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from astrodynamics.earth_labs import EarthOrbit, analyze_earth_orbit
from astrodynamics.ground_tracks import GroundStation, analyze_ground_track

router = APIRouter(prefix="/api/v1", tags=["Earth-orbit laboratories"])


class EarthOrbitRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    perigee_altitude_km: float = Field(default=400, ge=150, le=100000)
    apogee_altitude_km: float = Field(default=600, ge=150, le=100000)
    inclination_deg: float = Field(default=51.6, ge=0, le=180)
    raan_deg: float = Field(default=40, ge=-360, le=360)
    argument_of_periapsis_deg: float = Field(default=20, ge=-360, le=360)
    true_anomaly_deg: float = Field(default=0, ge=-360, le=360)
    duration_hours: float = Field(default=24, ge=0.1, le=168)
    samples: int = Field(default=721, ge=121, le=1441)
    epoch_utc: str = "2026-09-05T00:00:00Z"

    def orbit(self):
        return EarthOrbit(**self.model_dump(include=set(EarthOrbit.__dataclass_fields__)))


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
