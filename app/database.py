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
        "family_memberships": {
            "access_branch_id": "INTEGER REFERENCES family_nodes(id) ON DELETE SET NULL",
        },
        "family_posts": {
            "visibility": "VARCHAR(16) NOT NULL DEFAULT 'private'",
        },
        "users": {
            "hometown": "VARCHAR(160)",
            "bio": "TEXT",
            "is_platform_admin": "BOOLEAN NOT NULL DEFAULT false",
            "token_version": "INTEGER NOT NULL DEFAULT 0",
        },
        "invite_tokens": {
            "invitation_story": "TEXT",
            "invited_relationship": "VARCHAR(180)",
        },
        "story_comments": {
            "parent_id": "INTEGER REFERENCES story_comments(id) ON DELETE CASCADE",
            "is_hidden": "BOOLEAN NOT NULL DEFAULT false",
            "hidden_at": "TIMESTAMP",
        },
        "post_reports": {
            "status": "VARCHAR(16) NOT NULL DEFAULT 'open'",
            "action_taken": "VARCHAR(32)",
            "resolution_note": "TEXT",
            "resolved_by_user_id": "INTEGER REFERENCES users(id) ON DELETE SET NULL",
            "resolved_at": "TIMESTAMP",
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


def _migrate_vouch_requests() -> None:
    """Rebuild SQLite's legacy one-request-per-account table in place.

    Multi-house memberships allow the same account to have one pending lobby
    request per house, so the old global UNIQUE(claimant_user_id) constraint
    must become UNIQUE(tree_id, claimant_user_id).
    """

    if not settings.is_sqlite:
        return
    with engine.connect() as connection:
        table_sql = connection.execute(
            text(
                "SELECT sql FROM sqlite_master "
                "WHERE type = 'table' AND name = 'vouch_requests'"
            )
        ).scalar()
    if not table_sql or "uq_vouch_requests_tree_claimant" in table_sql:
        return
    if "UNIQUE (tree_id, claimant_user_id)" in table_sql.replace("\n", " "):
        return

    raw = engine.raw_connection()
    try:
        cursor = raw.cursor()
        # PRAGMA foreign_keys only takes effect outside a transaction.
        cursor.execute("PRAGMA foreign_keys=OFF")
        cursor.execute("BEGIN")
        cursor.execute("DROP TABLE IF EXISTS vouch_requests_new")
        cursor.execute(
            """
            CREATE TABLE vouch_requests_new (
                id INTEGER NOT NULL,
                tree_id INTEGER NOT NULL,
                claimant_user_id INTEGER NOT NULL,
                claimed_node_id INTEGER NOT NULL,
                relationship_note TEXT,
                status VARCHAR(32) NOT NULL,
                created_at DATETIME NOT NULL,
                decided_at DATETIME,
                decided_by_user_id INTEGER,
                PRIMARY KEY (id),
                CONSTRAINT uq_vouch_requests_tree_claimant
                    UNIQUE (tree_id, claimant_user_id),
                FOREIGN KEY(tree_id) REFERENCES family_trees (id) ON DELETE CASCADE,
                FOREIGN KEY(claimant_user_id) REFERENCES users (id) ON DELETE CASCADE,
                FOREIGN KEY(claimed_node_id) REFERENCES family_nodes (id) ON DELETE RESTRICT,
                FOREIGN KEY(decided_by_user_id) REFERENCES users (id) ON DELETE SET NULL
            )
            """
        )
        cursor.execute(
            """
            INSERT INTO vouch_requests_new (
                id, tree_id, claimant_user_id, claimed_node_id,
                relationship_note, status, created_at, decided_at,
                decided_by_user_id
            )
            SELECT
                id, tree_id, claimant_user_id, claimed_node_id,
                relationship_note, status, created_at, decided_at,
                decided_by_user_id
            FROM vouch_requests
            """
        )
        cursor.execute("DROP TABLE vouch_requests")
        cursor.execute("ALTER TABLE vouch_requests_new RENAME TO vouch_requests")
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS ix_vouch_requests_status "
            "ON vouch_requests (tree_id, status)"
        )
        violations = cursor.execute("PRAGMA foreign_key_check").fetchall()
        if violations:
            raise RuntimeError(
                f"vouch_requests migration left {len(violations)} foreign key violation(s)"
            )
        cursor.execute("COMMIT")
        cursor.execute("PRAGMA foreign_keys=ON")
    except Exception:
        try:
            raw.rollback()
        finally:
            raw.close()
        raise
    else:
        raw.close()


def _backfill_memberships() -> None:
    """Mirror legacy primary-house user links into family_memberships."""

    with engine.begin() as connection:
        rows = connection.execute(
            text(
                """
                SELECT u.id, u.family_node_id, n.tree_id, u.role, u.created_at
                FROM users u
                JOIN family_nodes n ON n.id = u.family_node_id
                WHERE u.family_node_id IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM family_memberships m
                      WHERE m.user_id = u.id AND m.tree_id = n.tree_id
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM family_memberships m2
                      WHERE m2.node_id = u.family_node_id
                  )
                """
            )
        ).all()
        for user_id, node_id, tree_id, role, created_at in rows:
            membership_role = "tree_admin" if str(role) == "tree_admin" else "member"
            connection.execute(
                text(
                    "INSERT INTO family_memberships "
                    "(user_id, tree_id, node_id, role, joined_at) "
                    "VALUES (:user_id, :tree_id, :node_id, :role, :joined_at)"
                ),
                {
                    "user_id": user_id,
                    "tree_id": tree_id,
                    "node_id": node_id,
                    "role": membership_role,
                    "joined_at": created_at,
                },
            )


def init_db() -> None:
    """Create tables and apply additive schema upgrades."""

    import app.models  # noqa: F401  (side-effect: model registration)

    Base.metadata.create_all(bind=engine)
    _add_missing_columns()
    _migrate_vouch_requests()
    _backfill_memberships()


def reset_engine_for_tests(test_engine: Engine) -> None:
    """Test hook: re-bind the global session factory to an isolated engine."""

    global engine
    engine = test_engine
    SessionLocal.configure(bind=test_engine)
