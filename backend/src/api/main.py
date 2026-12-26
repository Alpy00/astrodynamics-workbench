"""FastAPI application assembly with no scientific equations."""

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.config import get_settings
from api.routes.advanced import router as advanced_router
from api.routes.earth_labs import router as earth_labs_router
from api.routes.health import router as health_router
from api.routes.maneuvers import router as maneuvers_router
from api.routes.mission_design import router as mission_design_router
from api.routes.missions import router as missions_router
from api.routes.orbital_elements import router as orbital_elements_router
from api.routes.spacecraft import router as spacecraft_router
from astrodynamics.exceptions import AstrodynamicsError

settings = get_settings()

app = FastAPI(
    title="Trajectarium API",
    version="2.0.1",
    description=(
        "Documented scientific API. Internal units: km, km/s, s, rad, km^3/s^2; "
        "dates explicitly state their time-scale treatment in response diagnostics."
    ),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(AstrodynamicsError)
async def astrodynamics_error_handler(_request: Request, exc: AstrodynamicsError) -> JSONResponse:
    """Expose expected domain failures as clear client errors."""

    return JSONResponse(status_code=422, content={"detail": str(exc)})


app.include_router(health_router)
app.include_router(missions_router)
app.include_router(orbital_elements_router)
app.include_router(maneuvers_router)

app.include_router(earth_labs_router)
app.include_router(advanced_router)
app.include_router(spacecraft_router)
app.include_router(mission_design_router)
