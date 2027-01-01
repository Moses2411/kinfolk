"""Application configuration loaded from environment variables / .env."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import EmailStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings.

    The defaults are deliberately developer-friendly (SQLite + a clearly
    documented demo admin).  Production deployments must override every
    secret through the environment; see ``.env.example``.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Application ---------------------------------------------------------
    app_name: str = "KinFolk"
    app_tagline: str = "The living heritage network for every family"
    environment: Literal["development", "production", "test"] = "development"
    api_prefix: str = "/api"
    # Canonical public origin used in invite / reset links and emails, e.g.
    # "https://kinfolk.example". When empty, the request's own base URL is used.
    public_base_url: str = ""

    # Persistence ---------------------------------------------------------
    # Local default is SQLite so the app can be evaluated without Docker.
    # docker-compose.yml supplies a PostgreSQL URL.
    database_url: str = "sqlite:///./family.db"
    database_connect_retries: int = 12
    database_retry_delay_seconds: float = 1.5

    # Security ------------------------------------------------------------
    jwt_secret_key: str = "dev-only-kinfolk-secret-change-me-before-deploying-2026"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 7  # 7 days (PWA friendly)
    invite_expire_hours: int = 72
    upload_dir: str = "./uploads"
    # "filesystem" keeps uploads under UPLOAD_DIR; "database" stores the
    # processed WebP full/thumb bytes in PostgreSQL/SQLite so they survive
    # ephemeral hosting such as Render's free web tier.
    media_storage: Literal["filesystem", "database"] = "filesystem"
    media_max_upload_mb: int = 10
    media_url_expire_minutes: int = 180
    media_signing_key: str = ""
    password_min_length: int = 8
    password_hash_iterations: int = 600_000
    login_max_failures: int = 12
    login_failure_window_seconds: int = 300
    password_reset_expire_minutes: int = 30

    # Email / account recovery -------------------------------------------
    # "console" logs messages instead of sending them (perfect for local
    # development). Set EMAIL_BACKEND=smtp and the SMTP_* values in production.
    email_backend: Literal["console", "smtp"] = "console"
    email_from: str = "KinFolk <no-reply@kinfolk.local>"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False

    # Seeded founder / tree admin ----------------------------------------
    admin_email: EmailStr = "moses@kinfolk.app"
    admin_password: str = "Heritage#Moses2024"
    admin_full_name: str = "Moses"
    family_tree_name: str = "Joseph Edache Family"
    family_tree_slug: str = "joseph-edache-family"
    family_tree_description: str = (
        "The living record of the Joseph Edache Family — Joseph and Veronica at "
        "the root, seven branches, nine grandchildren, and every story in between."
    )

    # HTTP ----------------------------------------------------------------
    cors_origins: str = "http://localhost:8000,http://127.0.0.1:8000"
    cors_allow_credentials: bool = False

    @field_validator("admin_password")
    @classmethod
    def validate_admin_password(cls, value: str) -> str:
        if len(value) < 8:
            raise ValueError("ADMIN_PASSWORD must contain at least 8 characters")
        return value

    @field_validator("public_base_url")
    @classmethod
    def clean_public_base_url(cls, value: str) -> str:
        return value.strip().rstrip("/")

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
        if self.public_base_url.startswith(("http://", "https://")):
            origin = "/".join(self.public_base_url.split("/")[:3])
            if origin not in origins:
                origins.append(origin)
        return origins

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def is_development(self) -> bool:
        return self.environment == "development"

    @property
    def is_test(self) -> bool:
        return self.environment == "test"

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def smtp_configured(self) -> bool:
        return self.email_backend == "smtp" and bool(self.smtp_host)


@lru_cache
def get_settings() -> Settings:
    return Settings()
