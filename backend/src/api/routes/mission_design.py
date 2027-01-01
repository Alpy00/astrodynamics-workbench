"""Missions with requirements. Thin routes only."""

from fastapi import APIRouter
from pydantic import Field

from api.routes.advanced import StrictRequest
from api.routes.earth_labs import NetworkStation
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.mission_design import (
    ContactDesign,
    ContactGoals,
    ContactMission,
    WatchDesign,
    WatchGoals,
    WatchMission,
    analyze_contact,
    analyze_watch,
    best_contact,
    best_watch,
)
from astrodynamics.spacecraft_budget import LOWEST_ELEVATION_DEG

router = APIRouter(prefix="/api/v1/mission-design", tags=["Mission design"])


class PlaceInput(StrictRequest):
    name: str = Field(min_length=1, max_length=60)
    latitude_deg: float = Field(ge=-90, le=90)
    longitude_deg: float = Field(ge=-180, le=180)


class WatchGoalsInput(StrictRequest):
    """A requirement that is ``null`` or missing is left out."""

    longest_wait_days: float | None = None
    detail_m: float | None = None
    arrival_hours: float | None = None
    mass_kg: float | None = None


class WatchDesignInput(StrictRequest):
    altitude_km: float
    crossing_hour: float
    max_look_deg: float
    mirror_m: float
    other_minutes: float
    antenna_m: float
    transmitter_w: float
    memory_gbit: float
    years: float


class WatchRequest(StrictRequest):
    goals: WatchGoalsInput
    design: WatchDesignInput
    place: PlaceInput
    stations: list[NetworkStation] = Field(max_length=6)

    def mission(self) -> WatchMission:
        place = self.place
        return WatchMission(
            design=WatchDesign(**self.design.model_dump()),
            goals=WatchGoals(**self.goals.model_dump()),
            place_name=place.name,
            place=GroundStation(place.latitude_deg, place.longitude_deg, 0.0, LOWEST_ELEVATION_DEG),
            stations=tuple(item.station() for item in self.stations),
        )


class ContactGoalsInput(StrictRequest):
    """A requirement that is ``null`` or missing is left out."""

    contact_percent: float | None = None
    longest_silence_h: float | None = None
    broken_silence_h: float | None = None
    data_gbit_day: float | None = None
    relays: float | None = None


class ContactDesignInput(StrictRequest):
    relays: int
    perilune_altitude_km: float
    apolune_altitude_km: float
    inclination_deg: float
    antenna_m: float
    transmitter_w: float
    speed_kbit_s: float


class ContactRequest(StrictRequest):
    goals: ContactGoalsInput
    design: ContactDesignInput
    place: PlaceInput
    stations: list[NetworkStation] = Field(max_length=6)

    def mission(self) -> ContactMission:
        return ContactMission(
            design=ContactDesign(**self.design.model_dump()),
            goals=ContactGoals(**self.goals.model_dump()),
            place_name=self.place.name,
            latitude_deg=self.place.latitude_deg,
            longitude_deg=self.place.longitude_deg,
            stations=tuple(item.station() for item in self.stations),
        )


@router.post("/watch")
def watch(request: WatchRequest):
    return analyze_watch(request.mission())


@router.post("/watch/best")
def watch_best(request: WatchRequest):
    return best_watch(request.mission())


@router.post("/contact")
def contact(request: ContactRequest):
    return analyze_contact(request.mission())


@router.post("/contact/best")
def contact_best(request: ContactRequest):
    return best_contact(request.mission())
