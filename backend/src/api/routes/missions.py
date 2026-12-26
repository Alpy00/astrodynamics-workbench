"""Thin Earth-Mars mission-design HTTP routes."""

from fastapi import APIRouter

from api.models import (
    CruiseRequest,
    CruiseResponse,
    JudgementResponse,
    MissionPlanRequest,
    MissionPlanResponse,
    MissionSearchRequest,
    MissionSearchResponse,
    TrajectoryRequest,
    TrajectoryResponse,
)
from astrodynamics.challenges import check_mars_rules, judge_mars
from astrodynamics.cruise import compare_cruise
from astrodynamics.mission import MissionDesign, build_mission_plan
from astrodynamics.porkchop import evaluate_earth_mars_grid
from astrodynamics.trajectory import build_earth_mars_trajectory

router = APIRouter(prefix="/api/v1/missions/earth-mars", tags=["Earth-Mars mission design"])


@router.post("/cruise", response_model=CruiseResponse)
def cruise(request: CruiseRequest) -> object:
    """Compare solar and restricted N-body propagation of the selected transfer."""
    return compare_cruise(request.departure_date, request.tof_days, request.buffer_days)


@router.post("/plan", response_model=MissionPlanResponse)
def mission_plan(request: MissionPlanRequest) -> object:
    """Compare daily arrival budgets and return the selected mission timeline."""
    design = MissionDesign(**request.model_dump(exclude={"challenge"}))
    if not request.challenge:
        return build_mission_plan(design)
    check_mars_rules(design)
    plan = build_mission_plan(design)
    return MissionPlanResponse.model_validate(plan).model_copy(
        update={"challenge": JudgementResponse(**judge_mars(design, plan))}
    )


@router.post("/search", response_model=MissionSearchResponse)
def search_mission(request: MissionSearchRequest) -> object:
    """Validate a request and delegate the complete grid calculation to the core."""

    return evaluate_earth_mars_grid(
        departure_start=request.departure_start_date,
        departure_end=request.departure_end_date,
        minimum_tof_days=request.minimum_tof_days,
        maximum_tof_days=request.maximum_tof_days,
        departure_step_days=request.departure_step_days,
        tof_step_days=request.tof_step_days,
        optimization_metric=request.optimization_metric,
    )


@router.post("/trajectory", response_model=TrajectoryResponse)
def candidate_trajectory(request: TrajectoryRequest) -> object:
    """Validate candidate identity and delegate sampling to the scientific core."""

    return build_earth_mars_trajectory(
        departure=request.departure_date,
        tof_days=request.tof_days,
        samples=request.samples,
    )
