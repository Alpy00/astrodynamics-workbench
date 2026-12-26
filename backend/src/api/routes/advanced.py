"""Thin routes for the mission-design, Earth-operations, cislunar and sky laboratories."""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from api.routes.earth_labs import EarthOrbitRequest, NetworkStation
from astrodynamics.asteroid_deflection import DeflectionDesign, analyze_deflection
from astrodynamics.atmospheric_entry import EntryDesign, analyze_entry
from astrodynamics.challenges import (
    check_relay_rules,
    check_rescue_rules,
    fly_to_shackleton,
    judge_relays,
    judge_rescue,
)
from astrodynamics.cislunar import CislunarDesign, analyze_cislunar_orbit
from astrodynamics.conjunction import ConjunctionDesign, assess_conjunction
from astrodynamics.constellation import Constellation, analyze_constellation
from astrodynamics.cr3bp import NRHO_9_2_PERIOD_DAYS
from astrodynamics.dispersion import DispersionStudy, simulate_dispersion
from astrodynamics.docking import DockingDesign, plan_docking
from astrodynamics.eclipse_power import PowerSystem, analyze_eclipse_power
from astrodynamics.gravity_assist import search_gravity_assist
from astrodynamics.landing_simulator import FlightState, prepare_landing, step_landing
from astrodynamics.launch import LaunchDesign, Stage, analyze_launch
from astrodynamics.low_thrust import LowThrustDesign, design_low_thrust
from astrodynamics.lunar_ascent import AscentDesign, plan_lunar_ascent
from astrodynamics.lunar_landing import LandingDesign, plan_lunar_landing
from astrodynamics.lunar_mission import MissionDesign, plan_lunar_mission
from astrodynamics.lunar_relay import RelayDesign, RelayRadio, analyze_lunar_relay
from astrodynamics.lunar_transfer import (
    TransferDesign,
    design_lunar_transfer,
    scan_direct_departures,
)
from astrodynamics.mars_arrival import MarsArrivalDesign, plan_mars_arrival
from astrodynamics.mission_replay import replay_mission
from astrodynamics.orbit_determination import TrackingDesign, determine_orbit
from astrodynamics.orbit_gallery import explore_orbit
from astrodynamics.orbit_lifetime import LifetimeDesign, plan_orbit_lifetime
from astrodynamics.polar_descent import earth_month
from astrodynamics.rendezvous import RendezvousDesign, plan_rendezvous
from astrodynamics.station_keeping import StationKeepingDesign, plan_station_keeping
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


class DockingRequest(StrictRequest):
    station_altitude_km: float = 420
    behind_km: float = 600
    below_km: float = 20
    hold_km: float = 2
    near_m: float = 250
    side: Literal["behind", "below"] = "behind"
    contact_speed_m_s: float = 0.1
    mass_kg: float = 12000
    isp_s: float = 300
    challenge: bool = False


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
    depth_limit_percent: float = 40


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


@router.post("/rendezvous/docking")
def docking(request: DockingRequest):
    design = DockingDesign(**request.model_dump(exclude={"challenge"}))
    if not request.challenge:
        return plan_docking(design)
    check_rescue_rules(design)
    plan = plan_docking(design)
    return plan | judge_rescue(design, plan)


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


class LunarTransferScanRequest(LunarTransferRequest):
    span_days: float = 28
    step_days: float = 2


@router.post("/lunar-transfer/scan")
def lunar_transfer_scan(request: LunarTransferScanRequest):
    values = request.model_dump(exclude={"kind", "span_days", "step_days"})
    return scan_direct_departures(TransferDesign(**values), request.span_days, request.step_days)


class LunarLandingRequest(StrictRequest):
    landing_utc: str = "2027-04-14T12:00:00Z"
    site_latitude_deg: float = 0.674
    site_longitude_deg: float = 23.473
    orbit_altitude_km: float = 100
    perilune_altitude_km: float = 15
    gate_altitude_m: float = 100
    touchdown_speed_m_s: float = 1.5
    initial_mass_kg: float = 1000
    dry_mass_kg: float = 450
    max_thrust_n: float = 3000
    min_throttle: float = 0.1
    isp_s: float = 320
    altitude_bias_m: float = 0
    safe_speed_m_s: float = 3


@router.post("/lunar-landing/plan")
def lunar_landing(request: LunarLandingRequest):
    return plan_lunar_landing(LandingDesign(**request.model_dump()))


class LunarAscentRequest(StrictRequest):
    launch_utc: str = "2028-03-10T12:00:00Z"
    latitude_deg: float = 0.674
    longitude_deg: float = 23.473
    orbit_altitude_km: float = 100
    inclination_deg: float = 90
    heading: Literal["north", "south"] = "north"
    waiting_ship: bool = False
    node_longitude_deg: float = 0
    wait_for_plane: bool = True
    insertion_altitude_km: float = 18
    mass_kg: float = 4960
    propellant_kg: float = 2350
    thrust_n: float = 15570
    isp_s: float = 311
    rise_s: float = 10


@router.post("/lunar-ascent/plan")
def lunar_ascent(request: LunarAscentRequest):
    return plan_lunar_ascent(AscentDesign(**request.model_dump()))


class RelayRadioRequest(StrictRequest):
    eirp_dbw: float = 21.5
    receiver_g_t_db_k: float = -10.13
    data_rate_bps: float = 3e5
    frequency_ghz: float = 2.245
    required_ebn0_db: float = 4.5
    required_margin_db: float = 3


class LunarRelayRequest(StrictRequest):
    """A place on the Moon, relays on equal orbits, and stations on Earth. No radio: sight only."""

    site_latitude_deg: float = -89.5
    site_longitude_deg: float = -137
    site_minimum_elevation_deg: float = 5
    relays: int = 3
    layout: Literal["even", "behind", "planes"] = "even"
    apart_deg: float = 30
    perilune_altitude_km: float = 879.2
    apolune_altitude_km: float = 8728.8
    inclination_deg: float = 56.2
    argument_of_perilune_deg: float = 90
    node_deg: float = 0
    first_anomaly_deg: float = 0
    start_utc: str = "2027-01-01T00:00:00Z"
    duration_days: float = 28
    radio: RelayRadioRequest | None = None
    stations: list[NetworkStation] = Field(min_length=1, max_length=6)
    challenge: bool = False


@router.post("/lunar-relay/analyze")
def lunar_relay(request: LunarRelayRequest):
    values = request.model_dump(exclude={"radio", "stations", "challenge"})
    radio = RelayRadio(**request.radio.model_dump()) if request.radio else None
    design, stations = (
        RelayDesign(**values, radio=radio),
        [item.station() for item in request.stations],
    )
    if not request.challenge:
        return analyze_lunar_relay(design, stations)
    check_relay_rules(design, stations)
    result = analyze_lunar_relay(design, stations)
    return result | {"challenge": judge_relays(design, stations, result)}


class ConstellationRequest(StrictRequest):
    planes: int = Field(default=6, ge=1, le=72)
    per_plane: int = Field(default=2, ge=1, le=72)
    phase_steps: int = Field(default=1, ge=0, le=72)
    altitude_km: float = 1200
    inclination_deg: float = 53
    spread_deg: float = 360
    first_node_deg: float = 0
    duration_days: float = 1
    epoch_utc: str = "2026-12-26T00:00:00Z"
    place: NetworkStation


@router.post("/constellations/analyze")
def constellation(request: ConstellationRequest):
    design = Constellation(**request.model_dump(exclude={"place"}))
    return analyze_constellation(design, *request.place.station())


class ConjunctionRequest(StrictRequest):
    epoch_utc: str = "2027-03-01T00:00:00Z"
    hours_to_tca: float = 30
    altitude_km: float = 550
    primary_inclination_deg: float = 53
    primary_raan_deg: float = 0
    secondary_inclination_deg: float = 97.6
    secondary_raan_deg: float = 40
    miss_radial_m: float = 60
    miss_cross_m: float = 120
    primary_sigma_m: Vector = Field(default_factory=lambda: [10, 80, 8])
    secondary_sigma_m: Vector = Field(default_factory=lambda: [40, 400, 30])
    hard_body_radius_m: float = 15
    pc_threshold: float = 1e-4
    lead_hours: float = 12
    burn_direction: Literal["along-track", "radial"] = "along-track"


@router.post("/conjunction/assess")
def conjunction(request: ConjunctionRequest):
    values = request.model_dump()
    values["primary_sigma_m"] = tuple(values["primary_sigma_m"])
    values["secondary_sigma_m"] = tuple(values["secondary_sigma_m"])
    return assess_conjunction(ConjunctionDesign(**values))


class OrbitDeterminationRequest(StrictRequest):
    perigee_altitude_km: float = 500
    apogee_altitude_km: float = 520
    inclination_deg: float = 97.4
    raan_deg: float = 30
    argument_of_periapsis_deg: float = 0
    true_anomaly_deg: float = 0
    epoch_utc: str = "2027-03-01T00:00:00Z"
    tracking_hours: float = 24
    prediction_hours: float = 24
    stations: list[str] = Field(default_factory=lambda: ["kiruna", "svalbard"], max_length=8)
    measurements: Literal["range-and-rate", "range", "range-rate"] = "range-and-rate"
    range_sigma_m: float = 5
    range_rate_sigma_mm_s: float = 1
    interval_s: float = 30
    min_elevation_deg: float = 10
    initial_error_km: float = 5
    initial_error_m_s: float = 5
    truth_j2: bool = False
    seed: int = 1


@router.post("/orbit-determination/fit")
def orbit_determination(request: OrbitDeterminationRequest):
    values = request.model_dump()
    values["stations"] = tuple(dict.fromkeys(values["stations"]))
    return determine_orbit(TrackingDesign(**values))


class OrbitLifetimeRequest(StrictRequest):
    perigee_altitude_km: float = 550
    apogee_altitude_km: float = 550
    mass_kg: float = 150
    drag_area_m2: float = 1
    drag_coefficient: float = 2.2
    density_factor: float = 1
    start_utc: str = "2027-01-01T00:00:00Z"
    rule: Literal["fcc-5", "iadc-25"] = "fcc-5"
    isp_s: float = 220


@router.post("/orbit-lifetime/plan")
def orbit_lifetime(request: OrbitLifetimeRequest):
    return plan_orbit_lifetime(LifetimeDesign(**request.model_dump()))


class StationKeepingRequest(StrictRequest):
    point: Literal[1, 2] = 2
    family: Literal["northern-halo", "southern-halo"] = "southern-halo"
    period_days: float = NRHO_9_2_PERIOD_DAYS
    revolutions: int = 10
    trials: int = 40
    nav_position_km: float = 1
    nav_velocity_cm_s: float = 1
    execution_percent: float = 2
    pointing_deg: float = 1
    seed: int = 7


@router.post("/cislunar/station-keeping")
def station_keeping(request: StationKeepingRequest):
    return plan_station_keeping(StationKeepingDesign(**request.model_dump()))


class LunarMissionRequest(StrictRequest):
    departure_utc: str = "2027-03-08T06:00:00Z"
    parking_altitude_km: float = 200
    parking_inclination_deg: float = 28.5
    lunar_altitude_km: float = 100
    direct_days: float = 4.5
    loiter_days: float = 2
    site_latitude_deg: float = 0.674
    site_longitude_deg: float = 23.473
    payload_kg: float = 100
    architecture: Literal["single", "two-stage"] = "single"
    lander_dry_kg: float = 300
    carrier_dry_kg: float = 150
    tank_fraction: float = 0.1
    isp_s: float = 320
    thrust_to_weight: float = 1.8
    tcm_m_s: float = 30
    hover_s: float = 30
    margin_percent: float = 5
    launcher_capacity_kg: float = 2500


@router.post("/lunar-mission/plan")
def lunar_mission(request: LunarMissionRequest):
    return plan_lunar_mission(MissionDesign(**request.model_dump()))


class OrbitGalleryRequest(StrictRequest):
    orbit: str = "molniya"
    inclination_deg: float | None = None


@router.post("/orbit-gallery/explore")
def orbit_gallery(request: OrbitGalleryRequest):
    return explore_orbit(**request.model_dump())


class MissionReplayRequest(StrictRequest):
    mission: str = "artemis-2"


@router.post("/missions/replay")
def mission_replay(request: MissionReplayRequest):
    return replay_mission(request.mission)


class LandingPrepareRequest(StrictRequest):
    scenario: Literal["final", "approach", "orbit"] = "final"
    vehicle: Literal["robotic", "crewed"] = "robotic"


@router.post("/landing-simulator/prepare")
def landing_prepare(request: LandingPrepareRequest):
    return prepare_landing(**request.model_dump())


class FlightStateRequest(StrictRequest):
    downrange_m: float
    height_m: float
    horizontal_m_s: float
    vertical_m_s: float
    tilt_deg: float
    mass_kg: float
    elapsed_s: float = 0


class LandingStepRequest(StrictRequest):
    state: FlightStateRequest
    vehicle: Literal["robotic", "crewed"] = "robotic"
    throttle: float = 0
    turn: float = 0
    seconds: float = 0.2
    autopilot: bool = False


@router.post("/landing-simulator/step")
def landing_step(request: LandingStepRequest):
    controls = request.model_dump(exclude={"state"})
    return step_landing(FlightState(**request.state.model_dump()), **controls)


class ShackletonRequest(StrictRequest):
    start_utc: str = "2027-01-01T00:00:00Z"


@router.post("/landing-simulator/shackleton")
def shackleton_month(request: ShackletonRequest):
    return earth_month(request.start_utc)


class ShackletonStepRequest(LandingStepRequest):
    start_utc: str
    side: Literal["near", "far"]
    silence_s: float = 0
    helped_s: float = 0


@router.post("/landing-simulator/shackleton/step")
def shackleton_step(request: ShackletonStepRequest):
    values = request.model_dump(exclude={"state"})
    return fly_to_shackleton(FlightState(**request.state.model_dump()), **values)


class EntryRequest(StrictRequest):
    speed_km_s: float = 7.8
    angles_deg: list[float] = Field(default=[1.5, 4, 10], min_length=3, max_length=3)
    mass_kg: float = 5500
    diameter_m: float = 3.9
    nose_radius_m: float = 4.7
    drag_coefficient: float = 1.3
    lift_to_drag: float = 0
    limit_g: float = 12


@router.post("/atmospheric-entry/analyze")
def atmospheric_entry(request: EntryRequest):
    values = request.model_dump()
    return analyze_entry(EntryDesign(**values | {"angles_deg": tuple(values["angles_deg"])}))


class DeflectionRequest(StrictRequest):
    impact_date: date = date(2045, 6, 15)
    semi_major_axis_au: float = 1.35
    eccentricity: float = 0.32
    inclination_deg: float = 6
    outbound: bool = True
    warning_years: float = 5
    method: Literal["push", "impactor"] = "push"
    speed_change_cm_s: float = 1
    diameter_m: float = 160
    density_kg_m3: float = 2400
    impactor_mass_kg: float = 580
    impactor_speed_km_s: float = 6.1
    momentum_factor: float = 3.6
    speed_up: bool = True


@router.post("/asteroid-deflection/analyze")
def asteroid_deflection(request: DeflectionRequest):
    return analyze_deflection(DeflectionDesign(**request.model_dump()))


class LaunchRequest(StrictRequest):
    payload_kg: float = 15_000
    lower_propellant_kg: float = 410_900
    lower_dry_kg: float = 22_200
    lower_thrust_kn: float = 7_607
    lower_isp_sea_s: float = 282
    lower_isp_vacuum_s: float = 311
    upper_propellant_kg: float = 107_500
    upper_dry_kg: float = 4_000
    upper_thrust_kn: float = 934
    upper_isp_s: float = 348
    width_m: float = 3.7
    drag_coefficient: float = 0.3
    latitude_deg: float = 28.5
    longitude_deg: float = -80.6
    lean_start_s: float = 10
    lean_deg: float = 2.5
    other_deg: float = 0


@router.post("/launch/analyze")
def launch(request: LaunchRequest):
    values = request.model_dump()
    lower = Stage(
        values.pop("lower_propellant_kg"),
        values.pop("lower_dry_kg"),
        values.pop("lower_thrust_kn") * 1000,
        values.pop("lower_isp_vacuum_s"),
        values.pop("lower_isp_sea_s"),
    )
    upper = Stage(
        values.pop("upper_propellant_kg"),
        values.pop("upper_dry_kg"),
        values.pop("upper_thrust_kn") * 1000,
        values.pop("upper_isp_s"),
    )
    return analyze_launch(LaunchDesign(lower=lower, upper=upper, **values))
