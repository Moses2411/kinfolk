"""FastAPI application entrypoint: middleware, routers, seeding and PWA hosting."""

from __future__ import annotations

import asyncio
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app import __version__
from app.config import get_settings
from app.database import SessionLocal, init_db
from app.media_service import ensure_upload_root
from app.routers import auth as auth_router
from app.routers import discover as discover_router
from app.routers import feed as feed_router
from app.routers import media as media_router
from app.routers import moderation as moderation_router
from app.routers import public as public_router
from app.routers import stories as stories_router
from app.routers import tree as tree_router
from app.routers import verification as verification_router
from app.seed import seed_if_empty
from app.story_service import purge_expired_stories

logger = logging.getLogger("kinfolk")
settings = get_settings()

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
ICON_PATTERN = re.compile(r"^[A-Za-z0-9._-]+$")


async def _prepare_database() -> None:
    for attempt in range(1, settings.database_connect_retries + 1):
        try:
            init_db()
            return
        except OperationalError:
            if attempt >= settings.database_connect_retries:
                raise
            logger.warning(
                "Database not ready (attempt %s/%s); retrying in %.1fs",
                attempt,
                settings.database_connect_retries,
                settings.database_retry_delay_seconds,
            )
            await asyncio.sleep(settings.database_retry_delay_seconds)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.is_production and (
        settings.jwt_secret_key.startswith("dev-only")
        or settings.jwt_secret_key.startswith("replace-this")
    ):
        raise RuntimeError(
            "Refusing to start in production with a placeholder JWT secret. "
            "Set a strong JWT_SECRET_KEY in the environment."
        )
    await _prepare_database()
    ensure_upload_root()
    with SessionLocal() as db:
        report = seed_if_empty(db, settings)
        purged_stories = purge_expired_stories(db)
    if report:
        logger.info("Seeded a fresh family tree: %s", report)
    else:
        logger.info("Database already initialised; seed skipped.")
    if purged_stories:
        logger.info("Purged %s expired story item(s).", purged_stories)
    logger.info("KinFolk %s ready (%s)", __version__, settings.environment)
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="KinFolk — Family Heritage API",
        description=(
            "A private family heritage tree and kinship social network. "
            "Membership is anchored to a family node, activated by a single-use "
            "invite or a two-person vouch."
        ),
        version=__version__,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/api/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=settings.cors_allow_credentials,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-House"],
        max_age=600,
    )
    app.add_middleware(GZipMiddleware, minimum_size=600)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = (
            "camera=(), microphone=(), geolocation=(), payment=()"
        )
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        docs_route = request.url.path in {"/docs", "/redoc", "/api/openapi.json"}
        if docs_route:
            # Swagger UI and ReDoc load their renderer from jsDelivr.
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; "
                "img-src 'self' data: https://fastapi.tiangolo.com; "
                "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                "worker-src 'self' blob:; "
                "font-src 'self' https://cdn.jsdelivr.net; "
                "object-src 'none'; "
                "base-uri 'self'; "
                "frame-ancestors 'none'"
            )
        else:
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; "
                "img-src 'self' data:; "
                "style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; "
                "connect-src 'self'; "
                "font-src 'self'; "
                "worker-src 'self'; "
                "manifest-src 'self'; "
                "object-src 'none'; "
                "base-uri 'self'; "
                "form-action 'self'; "
                "frame-ancestors 'none'"
            )
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        if settings.is_production and request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains"
            )
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details: list[dict[str, Any]] = []
        for error in exc.errors():
            location = [str(part) for part in error.get("loc", []) if part != "body"]
            details.append(
                {
                    "field": ".".join(location) or "request",
                    "message": error.get("msg", "Invalid value"),
                }
            )
        first = details[0]["message"] if details else "Please check the information provided."
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": first, "errors": details},
        )

    app.include_router(auth_router.router)
    app.include_router(discover_router.router)
    app.include_router(public_router.router)
    app.include_router(tree_router.router)
    app.include_router(verification_router.router)
    app.include_router(feed_router.router)
    app.include_router(stories_router.router)
    app.include_router(media_router.router)
    app.include_router(moderation_router.router)

    @app.get("/api/health", tags=["system"])
    def health() -> JSONResponse:
        database_ok = True
        try:
            with SessionLocal() as db:
                db.execute(text("SELECT 1"))
        except Exception:  # pragma: no cover - defensive health probe
            database_ok = False
        payload = {
            "status": "ok" if database_ok else "degraded",
            "app": "KinFolk",
            "version": __version__,
            "environment": settings.environment,
            "database": "ok" if database_ok else "unavailable",
        }
        return JSONResponse(
            content=payload,
            status_code=200 if database_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    # ------------------------------------------------------------------
    # PWA / SPA shell (built React + Vite frontend)
    # ------------------------------------------------------------------
    index_html = FRONTEND_DIST / "index.html"

    def _index_response() -> FileResponse:
        return FileResponse(index_html, media_type="text/html")

    if FRONTEND_DIST.exists():
        assets_dir = FRONTEND_DIST / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/manifest.json", include_in_schema=False)
        def serve_manifest() -> FileResponse:
            return FileResponse(
                FRONTEND_DIST / "manifest.json",
                media_type="application/manifest+json",
            )

        @app.get("/sw.js", include_in_schema=False)
        def serve_service_worker() -> FileResponse:
            return FileResponse(
                FRONTEND_DIST / "sw.js",
                media_type="application/javascript",
                headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
            )

        @app.get("/favicon.svg", include_in_schema=False)
        def serve_favicon() -> FileResponse:
            return FileResponse(FRONTEND_DIST / "favicon.svg", media_type="image/svg+xml")

        @app.get("/icons/{filename}", include_in_schema=False)
        def serve_icon(filename: str) -> FileResponse:
            if not ICON_PATTERN.fullmatch(filename):
                raise HTTPException(status_code=404, detail="Icon not found.")
            path = FRONTEND_DIST / "icons" / filename
            if not path.is_file():
                raise HTTPException(status_code=404, detail="Icon not found.")
            media_type = "image/svg+xml" if filename.endswith(".svg") else "image/png"
            return FileResponse(
                path,
                media_type=media_type,
                headers={"Cache-Control": "public, max-age=86400"},
            )

        @app.get("/", include_in_schema=False)
        def serve_index() -> FileResponse:
            return _index_response()

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith(("api", "static", "docs", "redoc", "openapi.json")):
                raise HTTPException(status_code=404, detail="Not found.")
            return _index_response()

    else:

        @app.get("/", include_in_schema=False)
        def serve_missing_dist() -> JSONResponse:
            return JSONResponse(
                status_code=200,
                content={
                    "app": "KinFolk",
                    "message": (
                        "The frontend is not built. Run `npm install && npm run build` "
                        "inside the `frontend/` directory, or start the Vite dev server "
                        "for local development."
                    ),
                },
            )

    return app


app = create_app()
