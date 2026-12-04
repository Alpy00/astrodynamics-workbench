"""Thin Cartesian/classical orbital-element conversion routes."""

from fastapi import APIRouter

from api.models import (
    ElementsToStateRequest,
    OrbitalElementsAnalysisResponse,
    StateToElementsRequest,
)
from astrodynamics.orbital_elements import (
    analyze_cartesian_state,
    classical_elements_degrees_to_analysis,
)

router = APIRouter(prefix="/api/v1/orbital-elements", tags=["Orbital elements"])


@router.post("/state-to-elements", response_model=OrbitalElementsAnalysisResponse)
def state_to_elements(request: StateToElementsRequest) -> object:
    """Validate Cartesian input and delegate the conversion to the core."""

    return analyze_cartesian_state(
        request.position_km,
        request.velocity_km_s,
        request.gravitational_parameter_km3_s2,
        samples=request.samples,
        central_body_radius_km=request.central_body_radius_km,
    )


@router.post("/elements-to-state", response_model=OrbitalElementsAnalysisResponse)
def elements_to_state(request: ElementsToStateRequest) -> object:
    """Validate degree-valued COE input and delegate conversion to the core."""

    return classical_elements_degrees_to_analysis(
        semi_major_axis_km=request.semi_major_axis_km,
        eccentricity=request.eccentricity,
        inclination_deg=request.inclination_deg,
        raan_deg=request.raan_deg,
        argument_of_periapsis_deg=request.argument_of_periapsis_deg,
        true_anomaly_deg=request.true_anomaly_deg,
        mu_km3_s2=request.gravitational_parameter_km3_s2,
        samples=request.samples,
        central_body_radius_km=request.central_body_radius_km,
    )
