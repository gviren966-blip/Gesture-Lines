"""FastAPI application factory, lifespan, CORS, and consistent error handlers."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings, get_settings
from app.db import create_db_engine, init_db
from app.routers import health, lines, recordings, sessions, transcripts
from app.schemas import ApiError, ErrorResponse

API_PREFIX = "/api"
logger = logging.getLogger(__name__)

HTTP_CODE_MAP: dict[int, str] = {
    status.HTTP_400_BAD_REQUEST: "bad_request",
    status.HTTP_404_NOT_FOUND: "not_found",
    status.HTTP_405_METHOD_NOT_ALLOWED: "method_not_allowed",
    status.HTTP_413_CONTENT_TOO_LARGE: "file_too_large",
    status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: "unsupported_media_type",
    status.HTTP_422_UNPROCESSABLE_CONTENT: "validation_error",
    status.HTTP_501_NOT_IMPLEMENTED: "not_implemented",
}


def _error_json(status_code: int, code: str, detail: str) -> JSONResponse:
    """Serialize an ErrorResponse JSON payload."""
    payload = ErrorResponse(detail=detail, code=code)
    return JSONResponse(status_code=status_code, content=payload.model_dump())


def _register_exception_handlers(application: FastAPI) -> None:
    """Ensure every API error response uses consistent `{detail, code}` JSON."""

    @application.exception_handler(ApiError)
    async def handle_api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return _error_json(exc.status_code, exc.code, exc.detail)

    @application.exception_handler(StarletteHTTPException)
    async def handle_http_error(
        _request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        code = HTTP_CODE_MAP.get(exc.status_code, f"http_{exc.status_code}")
        return _error_json(exc.status_code, code, str(exc.detail))

    @application.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        messages = [
            f"{'.'.join(str(part) for part in err['loc'])}: {err['msg']}" for err in exc.errors()
        ]
        detail = "; ".join(messages) if messages else "Request validation failed."
        return _error_json(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "validation_error",
            detail,
        )

    @application.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error", exc_info=exc)
        return _error_json(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "internal_error",
            "Internal server error.",
        )


def create_app(settings: Settings | None = None) -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    engine = create_db_engine(resolved_settings.database_url)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        init_db(engine)
        resolved_settings.storage_dir.mkdir(parents=True, exist_ok=True)
        yield

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        lifespan=lifespan,
        responses={
            status.HTTP_400_BAD_REQUEST: {"model": ErrorResponse},
            status.HTTP_404_NOT_FOUND: {"model": ErrorResponse},
            status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": ErrorResponse},
            status.HTTP_500_INTERNAL_SERVER_ERROR: {"model": ErrorResponse},
        },
    )
    application.state.settings = resolved_settings
    application.state.engine = engine
    if settings is not None:
        application.dependency_overrides[get_settings] = lambda: resolved_settings

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    _register_exception_handlers(application)

    for router in (
        health.router,
        sessions.router,
        lines.router,
        recordings.router,
        transcripts.router,
    ):
        application.include_router(router, prefix=API_PREFIX)

    return application


app = create_app()
