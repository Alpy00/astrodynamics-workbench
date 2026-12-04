"""Thin impulsive-maneuver analysis route."""

from fastapi import APIRouter

from api.models import ManeuverAnalysisRequest, ManeuverAnalysisResponse
from astrodynamics.maneuvers import analyze_maneuvers

router = APIRouter(prefix="/api/v1/maneuvers", tags=["Maneuver analysis"])


@router.post("/analyze", response_model=ManeuverAnalysisResponse)
def analyze(request: ManeuverAnalysisRequest) -> object:
    """Validate the public contract and delegate all equations to the core."""

    return analyze_maneuvers(
        radius_1_km=request.initial_orbit_radius_km,
        radius_2_km=request.final_orbit_radius_km,
        intermediate_apoapsis_km=request.intermediate_apoapsis_km,
        inclination_change_deg=request.inclination_change_deg,
        mu_km3_s2=request.gravitational_parameter_km3_s2,
        central_body_radius_km=request.central_body_radius_km,
        samples=request.samples,
    )
