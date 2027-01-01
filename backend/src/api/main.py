"""FastAPI application assembly with no scientific equations."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from astropy.utils.data import conf
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from api.config import Settings, get_settings
from api.public_service import PublicService
from api.routes.advanced import router as advanced_router
from api.routes.earth_labs import router as earth_labs_router
from api.routes.health import router as health_router
from api.routes.maneuvers import router as maneuvers_router
from api.routes.mission_design import router as mission_design_router
from api.routes.missions import router as missions_router
from api.routes.orbital_elements import router as orbital_elements_router
from api.routes.spacecraft import router as spacecraft_router
from astrodynamics.exceptions import AstrodynamicsError

DESCRIPTION = (
    "Documented scientific API. Internal units: km, km/s, s, rad, km^3/s^2; "
    "dates explicitly state their time-scale treatment in response diagnostics."
)
ROUTERS = (
    health_router,
    missions_router,
    orbital_elements_router,
    maneuvers_router,
    earth_labs_router,
    advanced_router,
    spacecraft_router,
    mission_design_router,
)


@asynccontextmanager
async def without_downloads(_app: FastAPI) -> AsyncIterator[None]:
    """Keep Astropy on its bundled Earth-orientation data, as the desktop application does."""

    with conf.set_temp("allow_internet", False):
        yield


async def astrodynamics_error_handler(_request: Request, exc: AstrodynamicsError) -> JSONResponse:
    """Expose expected domain failures as clear client errors."""

    return JSONResponse(status_code=422, content={"detail": str(exc)})


async def invalid_request_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Name the fields that are wrong. The input itself is left out: NaN has no place in JSON."""

    detail = [{key: item[key] for key in ("type", "loc", "msg")} for item in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": detail})


class UnexpectedErrors:
    """Turn a programming error into a readable answer that also passes the CORS headers.

    Without this the browser hides the answer and the page reports an unreachable server.
    """

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def watch(message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, watch)
        except Exception:
            logging.getLogger("uvicorn.error").exception("Unexpected error in %s", scope["path"])
            if started:
                raise
            detail = (
                "These inputs cannot be calculated. Try values that are closer to the examples."
            )
            await JSONResponse(status_code=500, content={"detail": detail})(scope, receive, send)


def create_app(settings: Settings) -> FastAPI:
    """Assemble the API. ``public_service`` adds what a server open to everyone needs."""

    public = settings.public_service
    app = FastAPI(
        title="Trajectarium API",
        version="2.0.1",
        description=DESCRIPTION,
        lifespan=without_downloads if public else None,
    )
    if public:
        app.add_middleware(PublicService, address_header=settings.visitor_address_header)
        app.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=5)
    app.add_middleware(UnexpectedErrors)
    # Added last, so it is outermost and a refusal also reaches the browser as a readable answer.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
        max_age=86400 if public else 600,
    )
    app.add_exception_handler(AstrodynamicsError, astrodynamics_error_handler)
    app.add_exception_handler(RequestValidationError, invalid_request_handler)
    for router in ROUTERS:
        app.include_router(router)
    return app


app = create_app(get_settings())
