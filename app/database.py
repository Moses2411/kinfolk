"""SQLAlchemy engine, session factory and declarative base."""

from __future__ import annotations

from collections.abc import Generator
from typing import Any

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

settings = get_settings()

_connect_args: dict[str, Any] = {}
if settings.is_sqlite:
    _connect_args["check_same_thread"] = False

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args=_connect_args,
    future=True,
)

if settings.is_sqlite:

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
    class_=Session,
)


class Base(DeclarativeBase):
    """Declarative base used by every ORM model."""


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency that yields a short-lived database session."""

    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _add_missing_columns() -> None:
    """Lightweight forward-compatible upgrades for existing databases.

    New tables are handled by ``create_all``.  This covers additive columns
    added during the platform expansion (Heritage Atlas metadata and social
    fields) without introducing an Alembic dependency for a single-house demo.
    """

    specs: dict[str, dict[str, str]] = {
        "family_trees": {
            "hometown": "VARCHAR(160)",
            "founded_year": "INTEGER",
            "motto": "VARCHAR(180)",
            "origin_story": "TEXT",
            "visibility": "VARCHAR(16) NOT NULL DEFAULT 'private'",
            "cover_theme": "VARCHAR(24) NOT NULL DEFAULT 'ochre'",
            "is_featured": "BOOLEAN NOT NULL DEFAULT false",
        },
        "family_nodes": {
            "birth_year": "INTEGER",
            "death_year": "INTEGER",
            "life_story": "TEXT",
        },
        "family_posts": {
            "visibility": "VARCHAR(16) NOT NULL DEFAULT 'private'",
        },
        "users": {
            "hometown": "VARCHAR(160)",
            "bio": "TEXT",
        },
        "invite_tokens": {
            "invitation_story": "TEXT",
            "invited_relationship": "VARCHAR(180)",
        },
        "story_comments": {
            "parent_id": "INTEGER REFERENCES story_comments(id) ON DELETE CASCADE",
        },
        "media_assets": {
            "node_id": "INTEGER REFERENCES family_nodes(id) ON DELETE CASCADE",
            "tree_id": "INTEGER REFERENCES family_trees(id) ON DELETE CASCADE",
            "purpose": "VARCHAR(16) NOT NULL DEFAULT 'post'",
        },
    }
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as connection:
        for table, columns in specs.items():
            if table not in existing_tables:
                continue
            existing_columns = {
                column["name"] for column in inspector.get_columns(table)
            }
            for name, ddl in columns.items():
                if name in existing_columns:
                    continue
                connection.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")
                )


def init_db() -> None:
    """Create tables and apply additive schema upgrades."""

    import app.models  # noqa: F401  (side-effect: model registration)

    Base.metadata.create_all(bind=engine)
    _add_missing_columns()


def reset_engine_for_tests(test_engine: Engine) -> None:
    """Test hook: re-bind the global session factory to an isolated engine."""

    global engine
    engine = test_engine
    SessionLocal.configure(bind=test_engine)
