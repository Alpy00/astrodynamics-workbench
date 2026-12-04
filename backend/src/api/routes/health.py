"""Service health route."""

from fastapi import APIRouter

from api.models import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Report process availability without performing a scientific calculation."""

    return HealthResponse(status="ok", service="astrodynamics-workbench-api", version="0.3.2")
