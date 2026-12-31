"""Security primitives: secret hashing, JWT issuance and route guards."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User, UserRole, UserStatus
from app.timeutils import utcnow

settings = get_settings()
bearer_scheme = HTTPBearer(auto_error=False, description="JWT access token")


# ---------------------------------------------------------------------------
# Hashing (stdlib PBKDF2-HMAC-SHA256 — no native build requirements)
# ---------------------------------------------------------------------------
def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def hash_secret(secret: str, *, iterations: int | None = None, salt: bytes | None = None) -> str:
    rounds = iterations or settings.password_hash_iterations
    salt_bytes = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", secret.encode("utf-8"), salt_bytes, rounds, dklen=32
    )
    return f"pbkdf2_sha256${rounds}${_b64encode(salt_bytes)}${_b64encode(digest)}"


def verify_secret(secret: str, stored: str) -> bool:
    try:
        scheme, rounds_raw, salt_raw, digest_raw = stored.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        rounds = int(rounds_raw)
        salt = _b64decode(salt_raw)
        expected = _b64decode(digest_raw)
    except (ValueError, TypeError):
        return False
    candidate = hashlib.pbkdf2_hmac(
        "sha256", secret.encode("utf-8"), salt, rounds, dklen=len(expected)
    )
    return hmac.compare_digest(candidate, expected)


def hash_password(password: str) -> str:
    return hash_secret(password)


def verify_password(password: str, stored: str) -> bool:
    return verify_secret(password, stored)


def normalise_kinship_answer(answer: str) -> str:
    """Case/whitespace-insensitive comparison for human answers."""

    return " ".join(answer.strip().casefold().split())


def hash_kinship_answer(answer: str) -> str:
    return hash_secret(normalise_kinship_answer(answer))


def verify_kinship_answer(answer: str, stored_hash: str) -> bool:
    return verify_secret(normalise_kinship_answer(answer), stored_hash)


def hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# JWT
# ---------------------------------------------------------------------------
def create_access_token(user: User) -> str:
    issued_at = utcnow()
    payload = {
        "sub": str(user.id),
        "role": user.role.value,
        "iat": issued_at,
        "exp": issued_at + timedelta(minutes=settings.access_token_expire_minutes),
        "jti": secrets.token_hex(12),
        "iss": settings.app_name,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def _credentials_error(detail: str = "Your session is invalid or has expired.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _credentials_error("Authentication required.")
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.app_name,
            options={"require": ["exp", "sub", "iss"]},
        )
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        raise _credentials_error() from None

    user = db.get(User, user_id)
    if user is None:
        raise _credentials_error("This account no longer exists.")
    if user.status in {UserStatus.REJECTED, UserStatus.DISABLED}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is not permitted to access the family tree.",
        )
    return user


def get_optional_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[Session, Depends(get_db)],
) -> User | None:
    """Optional authentication for public discovery endpoints.

    An absent or malformed token simply means "guest"; it never blocks a
    public read.
    """

    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.app_name,
            options={"require": ["exp", "sub", "iss"]},
        )
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        return None
    user = db.get(User, user_id)
    if user is None or user.status in {UserStatus.REJECTED, UserStatus.DISABLED}:
        return None
    return user


def require_active_account(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active account is required for this action.",
        )
    return user


def require_verified_member(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    if (
        user.status != UserStatus.ACTIVE
        or not user.is_verified
        or user.role not in {UserRole.MEMBER, UserRole.TREE_ADMIN}
        or user.family_node_id is None
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your membership must be verified before you can access this area.",
        )
    return user


def require_admin(user: Annotated[User, Depends(require_verified_member)]) -> User:
    if user.role != UserRole.TREE_ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a tree admin can perform this action.",
        )
    return user


def require_pending_or_member(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    if user.status not in {UserStatus.PENDING_VOUCH, UserStatus.ACTIVE}:
        raise HTTPException(status_code=403, detail="This account cannot access the lobby.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]
ActiveUser = Annotated[User, Depends(require_active_account)]
VerifiedUser = Annotated[User, Depends(require_verified_member)]
AdminUser = Annotated[User, Depends(require_admin)]
