"""The satellite itself: what it sees, how it turns and what it weighs. Thin routes only."""

from fastapi import APIRouter
from pydantic import Field

from api.routes.advanced import StrictRequest
from api.routes.earth_labs import NetworkStation
from astrodynamics.earth_observation import Camera, ObservationDesign, analyze_observation
from astrodynamics.pointing import PointingDesign, analyze_pointing
from astrodynamics.spacecraft_budget import BudgetDesign, analyze_budget

router = APIRouter(prefix="/api/v1", tags=["Satellite laboratories"])


class ObservationRequest(StrictRequest):
    epoch_utc: str = "2027-06-01T00:00:00Z"
    days: float = 30
    altitude_km: float = 510
    crossing_hour: float = 10.5
    northbound: bool = False
    start_position_deg: float = 0
    place: NetworkStation = Field(
        default_factory=lambda: NetworkStation(
            name="Istanbul", latitude_deg=41.01, longitude_deg=28.98
        )
    )
    max_look_deg: float = 30
    lowest_sun_deg: float = 15
    focal_length_m: float = 3.6
    aperture_m: float = 0.35
    pixel_um: float = 6.5
    pixels_across: int = 8000
    bits_per_pixel: float = 12
    wavelength_nm: float = 550
    strip_km: float = 20
    other_minutes: float = 1.5
    memory_gbit: float = 1000
    downlink_mbit_s: float = 300
    stations: list[NetworkStation] = Field(default_factory=list, max_length=6)

    def design(self) -> ObservationDesign:
        values = self.model_dump(exclude={"place", "stations"})
        camera = Camera(**{key: values.pop(key) for key in Camera.__dataclass_fields__})
        stations = tuple(item.station() for item in self.stations)
        return ObservationDesign(
            **values, camera=camera, place=self.place.station()[1], stations=stations
        )


@router.post("/earth-observation/analyze")
def earth_observation(request: ObservationRequest):
    return analyze_observation(request.design())


class PointingRequest(StrictRequest):
    mass_kg: float = 120
    width_m: float = 0.8
    height_m: float = 1
    panel_mass_kg: float = 8
    panel_span_m: float = 4
    wheel_torque_nm: float = 0.2
    wheel_momentum_nms: float = 4
    wheel_fill_percent: float = 0
    turn_deg: float = 60
    interval_s: float = 45
    pictures: int = 6
    altitude_km: float = 510
    strength_hz: float = 0.08
    damping: float = 0.8
    model_error_percent: float = 5
    noise_arcsec: float = 10
    outside_torque_nm: float = 1e-4
    error_limit_deg: float = 0.05
    seed: int = Field(default=1, ge=0, le=1_000_000)


@router.post("/pointing/analyze")
def pointing(request: PointingRequest):
    return analyze_pointing(PointingDesign(**request.model_dump()))


class BudgetRequest(StrictRequest):
    altitude_km: float = 510
    crossing_hour: float = 10.5
    years: float = 5
    mirror_m: float = 0.35
    # None: estimated from the mirror.
    camera_mass_kg: float | None = None
    camera_power_w: float | None = None
    camera_minutes: float = 4
    data_gbit_day: float = 1000
    contact_minutes_day: float = 60
    # None: just enough for the data.
    transmitter_w: float | None = None
    antenna_m: float = 0.2
    frequency_ghz: float = 8.2
    ground_dish_m: float = 3.7
    radio_mass_kg: float = 4
    radio_efficiency: float = 0.25
    antenna_kg_m2: float = 6
    turn_deg: float = 60
    turn_s: float = 40
    other_mass_kg: float = 20
    other_power_w: float = 100
    array_efficiency: float = 0.22
    array_kg_m2: float = 4
    battery_wh_kg: float = 130
    depth_limit_percent: float = 30
    body_density_kg_m3: float = 250
    structure_percent: float = 25
    isp_s: float = 220
    reserve_m_s: float = 30
    air_factor: float = 1
    tank_percent: float = 15
    mass_margin_percent: float = 20
    power_margin_percent: float = 20


@router.post("/spacecraft-budget/analyze")
def spacecraft_budget(request: BudgetRequest):
    return analyze_budget(BudgetDesign(**request.model_dump()))
