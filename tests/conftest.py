from __future__ import annotations

import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite+pysqlite:///:memory:"
os.environ["JWT_SECRET_KEY"] = "test-only-secret-key-for-kinfolk-suite-0001"
os.environ["ENVIRONMENT"] = "test"
os.environ["ADMIN_EMAIL"] = "moses@kinfolk.app"
os.environ["ADMIN_PASSWORD"] = "Heritage#Moses2024"
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="kinfolk-test-media-")
# A low PBKDF2 work factor keeps the suite fast; production defaults stay 600k.
os.environ["PASSWORD_HASH_ITERATIONS"] = "10000"
os.environ["EMAIL_BACKEND"] = "console"
os.environ["PUBLIC_BASE_URL"] = ""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.database import Base, get_db
from app.main import app
from app.seed import seed_database

TEST_ENGINE = create_engine(
    "sqlite+pysqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
    future=True,
)


@event.listens_for(TEST_ENGINE, "connect")
def _fk_pragma(dbapi_connection, _record):  # type: ignore[no-untyped-def]
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


TestingSessionLocal = sessionmaker(
    bind=TEST_ENGINE, autoflush=False, expire_on_commit=False, class_=Session
)


@pytest.fixture()
def db() -> Generator[Session, None, None]:
    Base.metadata.drop_all(bind=TEST_ENGINE)
    Base.metadata.create_all(bind=TEST_ENGINE)
    with TestingSessionLocal() as session:
        seed_database(session, get_settings(), include_public_houses=False)
    with TestingSessionLocal() as session:
        yield session


@pytest.fixture()
def client(db: Session) -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    test_client = TestClient(app, base_url="http://testserver")
    yield test_client
    test_client.close()
    app.dependency_overrides.clear()


@pytest.fixture()
def public_atlas(db: Session, session_factory) -> None:
    """Add the six public heritage houses for discovery tests."""

    from app.seed import seed_public_houses

    with session_factory() as session:
        seed_public_houses(session)


@pytest.fixture()
def settings():
    return get_settings()


@pytest.fixture()
def session_factory():
    return TestingSessionLocal
