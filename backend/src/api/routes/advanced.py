"""Thin routes for the mission-design, Earth-operations, cislunar and sky laboratories."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from api.routes.earth_labs import EarthOrbitRequest
from astrodynamics.cislunar import CislunarDesign, analyze_cislunar_orbit
from astrodynamics.cr3bp import NRHO_9_2_PERIOD_DAYS
from astrodynamics.dispersion import DispersionStudy, simulate_dispersion
from astrodynamics.eclipse_power import PowerSystem, analyze_eclipse_power
from astrodynamics.gravity_assist import search_gravity_assist
from astrodynamics.low_thrust import LowThrustDesign, design_low_thrust
from astrodynamics.lunar_transfer import TransferDesign, design_lunar_transfer
from astrodynamics.mars_arrival import MarsArrivalDesign, plan_mars_arrival
from astrodynamics.rendezvous import RendezvousDesign, plan_rendezvous
from astrodynamics.sun_earth_moon import SkyRequest, analyze_sun_earth_moon

router = APIRouter(prefix="/api/v1", tags=["Advanced laboratories"])
Vector = Annotated[list[float], Field(min_length=3, max_length=3)]


class StrictRequest(BaseModel):
    """Finite numbers and known fields only. The core enforces physical ranges."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")


class GravityAssistRequest(StrictRequest):
    departure_start_date: date = date(2029, 7, 1)
    departure_end_date: date = date(2030, 12, 31)
    leg_1_min_days: int = 80
    leg_1_max_days: int = 240
    leg_2_min_days: int = 120
    leg_2_max_days: int = 400
    step_days: int = 10
    minimum_altitude_km: float = 300


class LowThrustRequest(StrictRequest):
    departure_date: date = date(2033, 4, 1)
    tof_days: int = 400
    initial_mass_kg: float = 1200
    maximum_thrust_n: float = 0.3
    specific_impulse_s: float = 3000
    departure_v_inf_limit_km_s: float = 2
    segments: int = 24


class MarsArrivalRequest(StrictRequest):
    departure_date: date = date(2033, 5, 6)
    tof_days: int = 271
    target_altitude_km: float = 400
    inclination_deg: float = 93
    southern_aim: bool = False
    capture_apoapsis_altitude_km: float = 45000
    drag_altitude_km: float = 110
    drag_area_mass_m2_kg: float = 0.065
    density_at_110_kg_m3: float = 3e-8
    scale_height_km: float = 8


class DispersionRequest(StrictRequest):
    departure_date: date = date(2033, 5, 6)
    tof_days: int = 271
    injection_sigma_m_s: float = 5
    first_correction_day: float = 15
    second_correction_days_before: float = 20
    execution_sigma_percent: float = 1
    execution_floor_mm_s: float = 2
    navigation_position_sigma_km: float = 5
    navigation_velocity_sigma_mm_s: float = 5
    target_altitude_km: float = 400
    inclination_deg: float = 93
    corridor_km: float = 50
    samples: int = 1000
    seed: int = 2033


class RendezvousRequest(StrictRequest):
    target_altitude_km: float = 420
    position_km: Vector = [-2, -15, 0.5]
    velocity_m_s: Vector = [0, 3.4, 0]
    hold_position_km: Vector = [0, -0.25, 0]
    transfer_minutes: float = 60
    keep_out_km: float = 0.2


class CislunarRequest(StrictRequest):
    point: int = 2
    family: str = "southern-halo"
    position_percent: float = 50
    period_days: float | None = NRHO_9_2_PERIOD_DAYS
    velocity_error_cm_s: float = 1
    drift_periods: float = 6
    manifold_days: float = 20
    manifold_count: int = 12
    manifold_offset_km: float = 50


class SunEarthMoonRequest(StrictRequest):
    """A UTC window: ISO 8601 times with a timezone, sampled evenly."""

    start_utc: str = "2026-12-19T00:00:00Z"
    end_utc: str = "2026-12-21T00:00:00Z"
    samples: int = 97


class LunarTransferRequest(StrictRequest):
    """TLI epoch with a timezone; km, degrees, days, kg and s as in ``TransferDesign``."""

    departure_utc: str = "2027-01-15T00:00:00Z"
    kind: str = "direct"
    parking_altitude_km: float = 200
    parking_inclination_deg: float = 28.5
    lunar_altitude_km: float = 100
    lunar_inclination_deg: float = 90
    direct_days: float = 4.5
    spacecraft_mass_kg: float = 1000
    isp_s: float = 320


class EclipsePowerRequest(EarthOrbitRequest):
    duration_hours: float = Field(default=12, ge=0.1, le=168)
    array_area_m2: float = 2
    array_efficiency: float = 0.28
    sun_tracking: bool = True
    load_w: float = 250
    battery_wh: float = 300
    charge_efficiency: float = 0.9
    initial_charge_percent: float = 100


@router.post("/missions/earth-venus-mars/search")
def gravity_assist(request: GravityAssistRequest):
    return search_gravity_assist(
        request.departure_start_date,
        request.departure_end_date,
        (request.leg_1_min_days, request.leg_1_max_days),
        (request.leg_2_min_days, request.leg_2_max_days),
        request.step_days,
        request.minimum_altitude_km,
    )


@router.post("/missions/earth-mars/low-thrust")
def low_thrust(request: LowThrustRequest):
    return design_low_thrust(LowThrustDesign(**request.model_dump()))


@router.post("/missions/mars-arrival/plan")
def mars_arrival(request: MarsArrivalRequest):
    return plan_mars_arrival(MarsArrivalDesign(**request.model_dump()))


@router.post("/missions/mars-arrival/dispersion")
def dispersion(request: DispersionRequest):
    return simulate_dispersion(DispersionStudy(**request.model_dump()))


@router.post("/rendezvous/plan")
def rendezvous(request: RendezvousRequest):
    return plan_rendezvous(RendezvousDesign(**request.model_dump()))


@router.post("/eclipse-power/analyze")
def eclipse_power(request: EclipsePowerRequest):
    return analyze_eclipse_power(
        request.orbit(),
        PowerSystem(**request.model_dump(include=set(PowerSystem.__dataclass_fields__))),
    )


@router.post("/cislunar/analyze")
def cislunar(request: CislunarRequest):
    return analyze_cislunar_orbit(CislunarDesign(**request.model_dump()))


@router.post("/sun-earth-moon/analyze")
def sun_earth_moon(request: SunEarthMoonRequest):
    return analyze_sun_earth_moon(SkyRequest(**request.model_dump()))


@router.post("/lunar-transfer/design")
def lunar_transfer(request: LunarTransferRequest):
    design = TransferDesign(**request.model_dump(exclude={"kind"}))
    return design_lunar_transfer(design, request.kind)
