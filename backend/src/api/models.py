"""Pydantic request and response contracts for the public REST API."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

# Far above every orbit of the solar system, and small enough that no calculation overflows.
LARGEST = 1e15
Length = Annotated[float, Field(ge=-LARGEST, le=LARGEST)]
Speed = Annotated[float, Field(ge=-LARGEST, le=LARGEST)]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str


class MissionSearchRequest(BaseModel):
    departure_start_date: date = Field(examples=["2033-01-01"])
    departure_end_date: date = Field(examples=["2033-12-31"])
    minimum_tof_days: int = Field(ge=30, le=1_500, examples=[150])
    maximum_tof_days: int = Field(ge=30, le=1_500, examples=[400])
    departure_step_days: int = Field(ge=1, le=90, examples=[5])
    tof_step_days: int = Field(ge=1, le=90, examples=[5])
    optimization_metric: Literal["c3", "departure_v_inf", "arrival_v_inf"] = "c3"

    @model_validator(mode="after")
    def validate_ranges(self) -> "MissionSearchRequest":
        if self.departure_end_date < self.departure_start_date:
            raise ValueError("Departure end date must not precede the start date.")
        if self.maximum_tof_days < self.minimum_tof_days:
            raise ValueError("Maximum time of flight must not be below the minimum.")
        return self


class CandidateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    candidate_id: str
    departure_date: str
    arrival_date: str
    tof_days: int
    c3_km2_s2: float
    departure_v_inf_km_s: float
    arrival_v_inf_km_s: float


class GridResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    departure_dates: list[str]
    tof_days: list[int]
    arrival_dates: list[list[str]]
    c3_km2_s2: list[list[float | None]]
    departure_v_inf_km_s: list[list[float | None]]
    arrival_v_inf_km_s: list[list[float | None]]


class MissionSearchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    attempted_solution_count: int
    successful_solution_count: int
    failed_solution_count: int
    candidates: list[CandidateResponse]
    grid: GridResponse
    best_candidate: CandidateResponse | None
    optimization_metric: str
    diagnostics: dict[str, str]
    warnings: list[str]


class CruiseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    departure_date: date
    tof_days: int = Field(ge=30, le=1500)
    buffer_days: Literal[5, 10] = 5


class CruiseArcResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    positions_km: list[list[float]]
    speed_km_s: list[float]
    position_gap_km: list[float]
    velocity_gap_km_s: list[float]


class CruiseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    frame: str
    bodies: list[str]
    buffer_days: int
    elapsed_days: list[float]
    epochs_utc: list[str]
    baseline: CruiseArcResponse
    uncorrected: CruiseArcResponse
    without_earth_gap_km: float | None
    corrected: CruiseArcResponse | None
    entry_delta_v_km_s: float | None
    exit_delta_v_km_s: float | None


class TrajectoryRequest(BaseModel):
    departure_date: date = Field(examples=["2033-04-26"])
    tof_days: int = Field(ge=30, le=1_500, examples=[275])
    samples: int = Field(default=121, ge=16, le=361)


class TrajectorySeriesResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    positions_km: list[list[float]]


class TrajectoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    departure_date: str
    arrival_date: str
    tof_days: int
    elapsed_days: list[float]
    spacecraft: TrajectorySeriesResponse
    earth: TrajectorySeriesResponse
    mars: TrajectorySeriesResponse
    c3_km2_s2: float
    departure_v_inf_km_s: float
    arrival_v_inf_km_s: float
    frame: str
    assumptions: list[str]


class MissionPlanRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    departure_date: date
    arrival_start_date: date
    arrival_end_date: date
    selected_arrival_date: date | None = None
    c3_limit_km2_s2: float
    parking_altitude_km: float
    dry_mass_kg: float
    propellant_kg: float
    specific_impulse_s: float
    capture_altitude_km: float | None = Field(description="Circular Mars orbit, null for flyby")
    challenge: bool = Field(default=False, description="Judge the plan as Save the Mars mission")


class ArrivalOptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    candidate: CandidateResponse
    injection_delta_v_km_s: float
    capture_delta_v_km_s: float
    propellant_required_kg: float
    c3_margin_km2_s2: float
    delta_v_margin_km_s: float
    fits_budgets: bool


class MissionTimelineResponse(TrajectoryResponse):
    epochs_utc: list[str]
    spacecraft_speed_km_s: list[float]
    endpoint_error_km: float


class ConditionResponse(BaseModel):
    label: str
    value: float | None
    limit: float
    unit: str
    at_least: bool
    passed: bool
    hint: str


class JudgementResponse(BaseModel):
    conditions: list[ConditionResponse]
    passed: bool


class MissionPlanResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    options: list[ArrivalOptionResponse]
    selected: ArrivalOptionResponse
    available_delta_v_km_s: float
    failed_arrivals: list[str]
    trajectory: MissionTimelineResponse
    reference_path_km: list[list[float]] | None
    challenge: JudgementResponse | None = None


class StateToElementsRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    position_km: list[Length] = Field(min_length=3, max_length=3, examples=[[7000, 0, 0]])
    velocity_km_s: list[Speed] = Field(min_length=3, max_length=3, examples=[[0, 7.546053, 1.0]])
    gravitational_parameter_km3_s2: float = Field(gt=0, le=LARGEST, examples=[398600.4418])
    central_body_radius_km: float | None = Field(default=None, gt=0, le=LARGEST, examples=[6371.0])
    samples: int = Field(default=241, ge=60, le=721)


class ElementsToStateRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    semi_major_axis_km: Length = Field(examples=[10000.0])
    eccentricity: float = Field(ge=0, examples=[0.2])
    inclination_deg: float = Field(ge=0, le=180, examples=[28.5])
    raan_deg: float = Field(ge=-360, le=360, examples=[40.0])
    argument_of_periapsis_deg: float = Field(ge=-360, le=360, examples=[60.0])
    true_anomaly_deg: float = Field(ge=-360, le=360, examples=[30.0])
    gravitational_parameter_km3_s2: float = Field(gt=0, le=LARGEST, examples=[398600.4418])
    central_body_radius_km: float | None = Field(default=None, gt=0, le=LARGEST, examples=[6371.0])
    samples: int = Field(default=241, ge=60, le=721)


class CartesianStateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    position_km: list[float]
    velocity_km_s: list[float]


class ClassicalElementsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    semi_major_axis_km: float | None
    semi_latus_rectum_km: float
    eccentricity: float
    inclination_rad: float
    raan_rad: float
    argument_of_periapsis_rad: float
    true_anomaly_rad: float
    inclination_deg: float
    raan_deg: float
    argument_of_periapsis_deg: float
    true_anomaly_deg: float
    specific_orbital_energy_km2_s2: float
    specific_angular_momentum_km2_s: list[float]
    specific_angular_momentum_magnitude_km2_s: float
    eccentricity_vector: list[float]
    periapsis_radius_km: float
    apoapsis_radius_km: float | None
    orbital_period_s: float | None
    orbit_type: Literal["circular", "elliptic", "parabolic", "hyperbolic"]
    singularity_convention: str


class OrbitSampleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    true_anomaly_deg: list[float]
    positions_km: list[list[float]]
    closed: bool


class OrbitalElementsAnalysisResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    state: CartesianStateResponse
    elements: ClassicalElementsResponse
    orbit: OrbitSampleResponse
    gravitational_parameter_km3_s2: float
    central_body_radius_km: float | None
    surface_intersection: bool | None
    frame: str
    assumptions: list[str]


class ManeuverAnalysisRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    initial_orbit_radius_km: float = Field(gt=0, le=LARGEST, examples=[7000.0])
    final_orbit_radius_km: float = Field(gt=0, le=LARGEST, examples=[42164.0])
    intermediate_apoapsis_km: float = Field(gt=0, le=LARGEST, examples=[100000.0])
    inclination_change_deg: float = Field(default=28.5, ge=0, le=180)
    gravitational_parameter_km3_s2: float = Field(gt=0, le=LARGEST, examples=[398600.436])
    central_body_radius_km: float | None = Field(
        default=None, gt=0, le=LARGEST, examples=[6371.0084]
    )
    samples: int = Field(default=181, ge=60, le=721)


class BurnEventResponse(BaseModel):
    label: str
    delta_v_km_s: float
    direction: Literal[
        "prograde",
        "retrograde",
        "normal",
        "anti-normal",
        "no burn",
        "prograde + normal",
        "retrograde + normal",
        "prograde + anti-normal",
        "retrograde + anti-normal",
    ]
    plane_change_deg: float


class TransferManeuverResponse(BaseModel):
    burns_km_s: list[float]
    total_delta_v_km_s: float
    transfer_time_s: float
    burn_events: list[BurnEventResponse]


class PlaneChangeResponse(BaseModel):
    at_initial_orbit_km_s: float
    at_final_orbit_km_s: float
    at_hohmann_slowest_apsis_km_s: float
    animation_radius_km: float
    animation_burn_event: BurnEventResponse


class CombinedManeuverResponse(BaseModel):
    first_burn_plane_change_deg: float
    second_burn_plane_change_deg: float
    burns_km_s: list[float]
    total_delta_v_km_s: float
    separate_maneuvers_delta_v_km_s: float
    savings_km_s: float
    burn_events: list[BurnEventResponse]


class ManeuverComparisonResponse(BaseModel):
    lower_delta_v_transfer: Literal["hohmann", "bielliptic"]
    delta_v_difference_km_s: float
    bielliptic_time_ratio: float


class ManeuverGeometryResponse(BaseModel):
    initial_orbit_positions_km: list[list[float]]
    final_orbit_positions_km: list[list[float]]
    hohmann_positions_km: list[list[float]]
    bielliptic_first_positions_km: list[list[float]]
    bielliptic_second_positions_km: list[list[float]]
    plane_change_initial_positions_km: list[list[float]]
    plane_change_final_positions_km: list[list[float]]
    combined_transfer_positions_km: list[list[float]]
    combined_final_orbit_positions_km: list[list[float]]


class ManeuverAnalysisResponse(BaseModel):
    hohmann: TransferManeuverResponse
    bielliptic: TransferManeuverResponse
    plane_change: PlaneChangeResponse
    combined: CombinedManeuverResponse
    comparison: ManeuverComparisonResponse
    geometry: ManeuverGeometryResponse
    gravitational_parameter_km3_s2: float
    central_body_radius_km: float | None
    frame: str
    assumptions: list[str]
