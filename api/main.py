"""Compose the API modules and serve the built React frontend."""

from contextlib import asynccontextmanager
from os import environ
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from . import antennas, measurements, simulations

_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
_MAX_JSON_BYTES = 32 * 1024
_DEV_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")
_DESKTOP_CONTENT_POLICY = (
    "default-src 'self'; connect-src 'self'; font-src 'self'; "
    "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; "
    "frame-ancestors 'none'; form-action 'none'"
)


class _RequestBodyLimit:
    """Bound buffered JSON by counting the chunks before decoding the body."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        size = 0
        content_type = Headers(scope=scope).get("content-type", "").split(";", 1)[0].strip().lower()
        json_body = content_type == "application/json" or (
            content_type.startswith("application/") and content_type.endswith("+json")
        )

        async def receive_bounded():
            nonlocal size
            message = await receive()
            if message["type"] == "http.request":
                size += len(message.get("body", b""))
                if size > _MAX_JSON_BYTES:
                    raise HTTPException(status_code=413, detail="Request body exceeds the 32 KiB limit.")
                if size and not json_body:
                    raise HTTPException(status_code=415, detail="Send a JSON request body with Content-Type: application/json.")
            return message

        await self.app(scope, receive_bounded, send)


def create_app(*, desktop: bool = False) -> FastAPI:
    simulation = simulations.SimulationSession() if desktop else None

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            yield
        finally:
            if simulation is not None:
                simulation.close()

    app = FastAPI(
        title="AntennaLab API", version="0.1.0",
        openapi_url=None if desktop else "/openapi.json",
        lifespan=lifespan,
    )
    app.add_middleware(_RequestBodyLimit)

    @app.exception_handler(RequestValidationError)
    async def safe_validation_error(_request: Request, error: RequestValidationError):
        # Echoing invalid API input can make the error response itself unencodable.
        details = [{key: issue[key] for key in ("type", "loc", "msg")} for issue in error.errors()]
        return JSONResponse(status_code=422, content={"detail": details})

    @app.middleware("http")
    async def response_policy(request: Request, call_next):
        origin = request.headers.get("origin")
        if desktop and request.method == "POST" and (
            (origin is not None and origin != f"{request.url.scheme}://{request.url.netloc}")
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            response = JSONResponse(status_code=403, content={"detail": "Use the desktop application's own origin."})
        else:
            response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        if desktop:
            response.headers["Content-Security-Policy"] = _DESKTOP_CONTENT_POLICY
            response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        return response

    if desktop:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
    else:
        # An optional, separately hosted browser frontend needs a specific origin.
        configured_origins = environ.get("ANTENNALAB_CORS_ORIGINS", "").split(",")
        web_origins = [origin.strip() for origin in configured_origins
                       if origin.strip().startswith(("https://", "http://"))]
        app.add_middleware(
            CORSMiddleware, allow_origins=[*_DEV_ORIGINS, *web_origins],
            allow_methods=["GET", "POST"], allow_headers=["Content-Type", "Accept-Language"],
        )
    app.include_router(antennas.router)
    app.include_router(measurements.router)
    if simulation is not None:
        app.include_router(simulations.create_router(simulation))

    # The root mount serves the built frontend after the API routes.
    if _DIST.is_dir():
        app.mount("/", StaticFiles(directory=_DIST, html=True), name="frontend")
    return app


app = create_app()
