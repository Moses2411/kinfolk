"""Authentication, invite claiming and the lobby intake endpoints."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app import email_service
from app.audit import record_audit
from app.auth import (
    OptionalUser,
    create_access_token,
    get_current_user,
    hash_invite_token,
    hash_kinship_answer,
    hash_password,
    hash_reset_token,
    verify_kinship_answer,
    verify_password,
)
from app.config import get_settings
from app.database import get_db
from app.membership import add_membership, membership_for_tree
from app.models import (
    FamilyMembership,
    FamilyNode,
    FamilyTree,
    FamilyVisibility,
    InviteToken,
    PasswordResetToken,
    User,
    UserRole,
    UserStatus,
    VouchApproval,
    VouchRequest,
    VouchStatus,
)
from app.presenters import lobby_status_payload, user_profile
from app.ratelimit import SlidingWindowLimiter, credential_limiter, recovery_limiter
from app.schemas import (
    ClaimInviteRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LobbyAttachRequest,
    LobbyJoinRequest,
    LobbyJoinResponse,
    LobbyStatusResponse,
    LoginRequest,
    MessageResponse,
    PasswordChange,
    PasswordChangeResponse,
    ProfileUpdate,
    ResetPasswordRequest,
    SignupRequest,
    TokenResponse,
    UserProfile,
)
from app.timeutils import as_utc, utcnow

router = APIRouter(prefix="/api/auth", tags=["auth"])
DbSession = Annotated[Session, Depends(get_db)]
Viewer = Annotated[User, Depends(get_current_user)]

settings = get_settings()
# Per-IP throttle on account creation (20 new accounts per hour per host).
signup_limiter = SlidingWindowLimiter(max_events=20, window_seconds=3600)

GENERIC_RESET_MESSAGE = (
    "If an account exists for that email, a reset link is on its way. "
    "Check your inbox and spam folder."
)


def _normalise_email(email: str) -> str:
    return email.strip().lower()


def _client_host(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _limiter_key(request: Request, email: str) -> str:
    host = request.client.host if request.client else "unknown"
    return f"{host}:{_normalise_email(email)}"


def _ensure_not_limited(key: str) -> None:
    if credential_limiter.is_limited(key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please wait a few minutes and try again.",
        )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: DbSession) -> TokenResponse:
    email = _normalise_email(str(payload.email))
    limiter_key = _limiter_key(request, email)
    _ensure_not_limited(limiter_key)

    user = db.scalar(select(User).where(func.lower(User.email) == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        credential_limiter.record_failure(limiter_key)
        record_audit(
            db,
            "auth.login_failed",
            target_type="user",
            target_id=user.id if user else None,
            detail={"email": email},
            request=request,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The email or password is incorrect.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if user.status == UserStatus.DISABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled by a tree admin.",
        )
    if user.status == UserStatus.REJECTED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This membership application was not approved.",
        )

    credential_limiter.reset(limiter_key)
    user.last_login_at = utcnow()
    record_audit(
        db,
        "auth.login",
        actor=user,
        tree_id=user.family_node.tree_id if user.family_node else None,
        target_type="user",
        target_id=user.id,
        request=request,
    )
    db.commit()
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user), user=user_profile(user, db)
    )


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, request: Request, db: DbSession) -> TokenResponse:
    """Create a platform explorer account.

    Explorers can browse the public Heritage Atlas, follow houses, react to and
    comment on public family stories, and found a new family house. They do
    **not** receive access to any private family tree or feed.
    """

    email = _normalise_email(str(payload.email))
    limiter_key = _limiter_key(request, email)
    _ensure_not_limited(limiter_key)
    if not settings.is_test and not signup_limiter.allow(f"signup:{_client_host(request)}"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many accounts were created from this network. Please try again later.",
        )
    if db.scalar(select(User.id).where(func.lower(User.email) == email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this email. Sign in instead.",
        )
    try:
        user = User(
            email=email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=UserRole.EXPLORER,
            status=UserStatus.ACTIVE,
            is_verified=False,
            hometown=payload.hometown,
            bio=payload.bio,
        )
        db.add(user)
        db.flush()
        record_audit(
            db,
            "explorer.signup",
            actor=user,
            target_type="user",
            target_id=user.id,
            detail={"email": email, "hometown": payload.hometown},
            request=request,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this email. Sign in instead.",
        ) from None
    credential_limiter.reset(limiter_key)
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user), user=user_profile(user, db)
    )


@router.post("/claim", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def claim_invite(
    payload: ClaimInviteRequest,
    request: Request,
    db: DbSession,
    viewer: OptionalUser,
) -> TokenResponse:
    if viewer is not None:
        email = _normalise_email(viewer.email)
    else:
        if not payload.email or not payload.full_name or not payload.password:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "Enter your name, email and password to create an account, "
                    "or sign in first to add this house to your existing account."
                ),
            )
        email = _normalise_email(str(payload.email))
    limiter_key = _limiter_key(request, email)
    _ensure_not_limited(limiter_key)

    invite = db.scalar(
        select(InviteToken)
        .where(InviteToken.token_hash == hash_invite_token(payload.token))
        .options(joinedload(InviteToken.family_node))
        .with_for_update(of=InviteToken)
    )
    if invite is None:
        credential_limiter.record_failure(limiter_key)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is not valid.",
        )
    if invite.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has already been used. Invitations are single-use.",
        )
    if invite.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has been revoked by the family.",
        )
    if as_utc(invite.expires_at) <= utcnow():
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has expired. Ask a family member for a fresh link.",
        )
    if invite.family_node is None:
        raise HTTPException(status_code=410, detail="The family place no longer exists.")

    if viewer is not None and membership_for_tree(viewer, invite.tree_id) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already belong to this family house.",
        )
    already_claimed = db.scalar(
        select(FamilyMembership.id).where(
            FamilyMembership.node_id == invite.family_node_id
        )
    )
    if already_claimed is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This family place has already been claimed.",
        )
    pending_lobby = db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.claimed_node_id == invite.family_node_id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    )
    if pending_lobby is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Someone is already in the lobby for this family place. "
                "Ask a tree admin to resolve the waiting request first."
            ),
        )
    if viewer is None and db.scalar(
        select(User.id).where(func.lower(User.email) == email)
    ) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this email. Sign in instead.",
        )

    if invite.kinship_challenge_question:
        supplied = (payload.kinship_answer or "").strip()
        if not supplied:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This invitation asks a kinship challenge question.",
            )
        if not invite.kinship_challenge_answer_hash or not verify_kinship_answer(
            supplied, invite.kinship_challenge_answer_hash
        ):
            credential_limiter.record_failure(limiter_key)
            record_audit(
                db,
                "invite.challenge_failed",
                tree_id=invite.tree_id,
                target_type="invite",
                target_id=invite.id,
                detail={"email": email},
                request=request,
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="That kinship answer is not correct. Please try again.",
            )

    try:
        existing_path = "single_use_invite"
        if viewer is not None:
            user = viewer
            if user.memberships:
                existing_path = "multi_house_invite"
        else:
            user = User(
                email=email,
                full_name=payload.full_name,
                password_hash=hash_password(payload.password),
                role=UserRole.MEMBER,
                status=UserStatus.ACTIVE,
                is_verified=False,
            )
            db.add(user)
            db.flush()
        add_membership(db, user, invite.family_node, UserRole.MEMBER)
        invite.used_at = utcnow()
        invite.used_by_user_id = user.id
        record_audit(
            db,
            "invite.claimed",
            actor=user,
            tree_id=invite.tree_id,
            target_type="family_node",
            target_id=invite.family_node_id,
            detail={
                "invite_id": invite.id,
                "email": email,
                "path": existing_path,
            },
            request=request,
        )
        record_audit(
            db,
            "membership.activated",
            actor=user,
            tree_id=invite.tree_id,
            target_type="user",
            target_id=user.id,
            detail={
                "path": existing_path,
                "node": invite.family_node.full_name,
            },
            request=request,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation was just claimed. Please sign in or request a new link.",
        ) from None

    credential_limiter.reset(limiter_key)
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user), user=user_profile(user, db)
    )


@router.post(
    "/lobby", response_model=LobbyJoinResponse, status_code=status.HTTP_201_CREATED
)
def request_lobby_access(
    payload: LobbyJoinRequest, request: Request, db: DbSession
) -> LobbyJoinResponse:
    """Create a pending account and a two-person vouch request."""

    email = _normalise_email(str(payload.email))
    limiter_key = _limiter_key(request, email)
    _ensure_not_limited(limiter_key)

    node = db.get(FamilyNode, payload.claimed_node_id)
    if node is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="That family place could not be found.",
        )
    keepers = db.scalar(
        select(func.count(FamilyMembership.id))
        .join(User, User.id == FamilyMembership.user_id)
        .where(
            FamilyMembership.tree_id == node.tree_id,
            FamilyMembership.role.in_([UserRole.TREE_ADMIN, UserRole.MEMBER]),
            User.status == UserStatus.ACTIVE,
            User.is_verified.is_(True),
        )
    )
    if not keepers:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This archive has no verified keepers yet, so there is no one to vouch.",
        )
    if db.scalar(
        select(FamilyMembership.id).where(FamilyMembership.node_id == node.id)
    ) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This family place has already been claimed by a verified member.",
        )
    if db.scalar(select(User.id).where(func.lower(User.email) == email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account already exists for this email. Sign in instead.",
        )
    active_invite = db.scalar(
        select(InviteToken.id).where(
            InviteToken.family_node_id == node.id,
            InviteToken.used_at.is_(None),
            InviteToken.revoked_at.is_(None),
            InviteToken.expires_at > utcnow(),
        )
    )
    if active_invite is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "An invitation is already open for this family place. "
                "Ask the member who issued it to share it with you."
            ),
        )
    pending_for_node = db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.claimed_node_id == node.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    )
    if pending_for_node is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Someone is already waiting to be vouched for this family place.",
        )

    try:
        user = User(
            email=email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=UserRole.PENDING_VOUCH,
            status=UserStatus.PENDING_VOUCH,
            is_verified=False,
            family_node_id=None,
        )
        db.add(user)
        db.flush()
        vouch_request = VouchRequest(
            tree_id=node.tree_id,
            claimant_user_id=user.id,
            claimed_node_id=node.id,
            relationship_note=payload.relationship_note,
            status=VouchStatus.PENDING,
        )
        db.add(vouch_request)
        db.flush()
        record_audit(
            db,
            "lobby.requested",
            actor=user,
            tree_id=node.tree_id,
            target_type="vouch_request",
            target_id=vouch_request.id,
            detail={"email": email, "node": node.full_name},
            request=request,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This application conflicts with an existing request. Please sign in.",
        ) from None

    db.refresh(user)
    return LobbyJoinResponse(
        access_token=create_access_token(user),
        user=user_profile(user, db),
        request_id=vouch_request.id,
    )


@router.post(
    "/lobby-attach", response_model=LobbyJoinResponse, status_code=status.HTTP_201_CREATED
)
def attach_explorer_to_lobby(
    payload: LobbyAttachRequest, request: Request, user: Viewer, db: DbSession
) -> LobbyJoinResponse:
    """Let any signed-in active account ask to join a public house."""

    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an active account can ask to join a family house.",
        )
    node = db.get(FamilyNode, payload.claimed_node_id)
    if node is None:
        raise HTTPException(status_code=404, detail="That family place was not found.")
    tree = db.get(FamilyTree, node.tree_id)
    if tree is None or tree.visibility != FamilyVisibility.PUBLIC:
        raise HTTPException(
            status_code=403,
            detail="This house is private. Ask a family member for an invitation.",
        )
    if membership_for_tree(user, tree.id) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already belong to this family house.",
        )
    keepers = db.scalar(
        select(func.count(FamilyMembership.id))
        .join(User, User.id == FamilyMembership.user_id)
        .where(
            FamilyMembership.tree_id == tree.id,
            FamilyMembership.role.in_([UserRole.TREE_ADMIN, UserRole.MEMBER]),
            User.status == UserStatus.ACTIVE,
            User.is_verified.is_(True),
        )
    )
    if not keepers:
        raise HTTPException(
            status_code=409,
            detail="This archive has no verified keepers yet, so there is no one to vouch.",
        )
    if db.scalar(
        select(FamilyMembership.id).where(FamilyMembership.node_id == node.id)
    ) is not None:
        raise HTTPException(status_code=409, detail="This family place is already claimed.")
    if db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.tree_id == tree.id,
            VouchRequest.claimant_user_id == user.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    ) is not None:
        raise HTTPException(
            status_code=409,
            detail="You already have a request in review for this family house.",
        )
    if db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.claimed_node_id == node.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    ) is not None:
        raise HTTPException(
            status_code=409, detail="Someone is already in the lobby for this family place."
        )
    if db.scalar(
        select(InviteToken.id).where(
            InviteToken.family_node_id == node.id,
            InviteToken.used_at.is_(None),
            InviteToken.revoked_at.is_(None),
            InviteToken.expires_at > utcnow(),
        )
    ) is not None:
        raise HTTPException(
            status_code=409,
            detail="An invitation is already open for this place. Ask the keeper to share it.",
        )

    has_existing_house = bool(user.memberships)
    vouch_request = VouchRequest(
        tree_id=node.tree_id,
        claimant_user_id=user.id,
        claimed_node_id=node.id,
        relationship_note=payload.relationship_note,
        status=VouchStatus.PENDING,
    )
    db.add(vouch_request)
    if not has_existing_house:
        # A pure explorer waiting on their first house uses the pending lobby.
        # Members of other houses stay active globally while this house reviews.
        user.role = UserRole.PENDING_VOUCH
        user.status = UserStatus.PENDING_VOUCH
        user.is_verified = False
    db.flush()
    record_audit(
        db,
        "lobby.requested",
        actor=user,
        tree_id=node.tree_id,
        target_type="vouch_request",
        target_id=vouch_request.id,
        detail={
            "node": node.full_name,
            "path": "member_attach" if has_existing_house else "explorer_attach",
            "existing_member": has_existing_house,
        },
        request=request,
    )
    db.commit()
    db.refresh(user)
    return LobbyJoinResponse(
        access_token=create_access_token(user),
        user=user_profile(user, db),
        request_id=vouch_request.id,
    )


@router.get("/me", response_model=UserProfile)
def me(user: Viewer, db: DbSession) -> UserProfile:
    return user_profile(user, db)


@router.patch("/me", response_model=UserProfile)
def update_profile(
    payload: ProfileUpdate,
    request: Request,
    user: Viewer,
    db: DbSession,
) -> UserProfile:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No changes were supplied.")
    old_name = user.full_name
    for field, value in changes.items():
        setattr(user, field, value.strip() if isinstance(value, str) else value)
    if "full_name" in changes and user.full_name != old_name:
        # Keep the account name and every claimed place in every house aligned.
        claimed_nodes = list(
            db.scalars(
                select(FamilyNode)
                .join(
                    FamilyMembership,
                    FamilyMembership.node_id == FamilyNode.id,
                )
                .where(FamilyMembership.user_id == user.id)
            ).all()
        )
        for node in claimed_nodes:
            node.full_name = user.full_name
    record_audit(
        db,
        "profile.updated",
        actor=user,
        target_type="user",
        target_id=user.id,
        detail={"fields": sorted(changes.keys())},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return user_profile(user, db)


@router.post("/change-password", response_model=PasswordChangeResponse)
def change_password(
    payload: PasswordChange,
    request: Request,
    user: Viewer,
    db: DbSession,
) -> PasswordChangeResponse:
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="The current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    # Revoke every session issued under the previous password, then hand this
    # client a fresh token so the person changing their password stays signed in.
    user.token_version = int(user.token_version or 0) + 1
    for token in db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    ).all():
        token.used_at = utcnow()
    record_audit(
        db,
        "auth.password_changed",
        actor=user,
        target_type="user",
        target_id=user.id,
        request=request,
    )
    db.commit()
    db.refresh(user)
    return PasswordChangeResponse(
        access_token=create_access_token(user),
        user=user_profile(user, db),
        message="Password updated. Other devices have been signed out.",
    )


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: DbSession,
) -> ForgotPasswordResponse:
    """Start self-service account recovery.

    Always answers with the same generic message so the endpoint cannot be used
    to discover which emails have accounts.
    """

    email = _normalise_email(str(payload.email))
    host = _client_host(request)
    if not settings.is_test and not recovery_limiter.allow(f"forgot:{host}"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many reset requests. Please wait a little before trying again.",
        )

    now = utcnow()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    dev_reset_url: str | None = None
    if user is not None and user.status not in {UserStatus.DISABLED, UserStatus.REJECTED}:
        raw_token = secrets.token_urlsafe(32)
        # Only the newest link stays valid.
        for stale in db.scalars(
            select(PasswordResetToken).where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            )
        ).all():
            stale.used_at = now
        reset = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_reset_token(raw_token),
            expires_at=now + timedelta(minutes=settings.password_reset_expire_minutes),
        )
        db.add(reset)
        db.flush()
        record_audit(
            db,
            "auth.password_reset_requested",
            tree_id=user.family_node.tree_id if user.family_node else None,
            target_type="user",
            target_id=user.id,
            detail={"email": email},
            request=request,
        )
        db.commit()
        reset_url = email_service.build_public_url(
            request, f"/reset-password?token={quote(raw_token, safe='')}"
        )
        email_service.send_password_reset_email(user.email, user.full_name, reset_url)
        if settings.is_development and not settings.smtp_configured:
            # Local convenience only: lets a developer click straight through.
            dev_reset_url = reset_url
    return ForgotPasswordResponse(message=GENERIC_RESET_MESSAGE, dev_reset_url=dev_reset_url)


@router.post("/reset-password", response_model=TokenResponse)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: DbSession,
) -> TokenResponse:
    now = utcnow()
    record = db.scalar(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == hash_reset_token(payload.token))
        .options(joinedload(PasswordResetToken.user))
        .with_for_update(of=PasswordResetToken)
    )
    if (
        record is None
        or record.used_at is not None
        or as_utc(record.expires_at) <= now
        or record.user is None
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This reset link is invalid or has expired. Please request a new one.",
        )
    user = record.user
    if user.status == UserStatus.DISABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled. Please contact the platform team.",
        )
    user.password_hash = hash_password(payload.new_password)
    user.token_version = int(user.token_version or 0) + 1
    for token in db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    ).all():
        token.used_at = now
    record.used_at = now
    record_audit(
        db,
        "auth.password_reset",
        actor=user,
        tree_id=user.family_node.tree_id if user.family_node else None,
        target_type="user",
        target_id=user.id,
        request=request,
    )
    db.commit()
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user), user=user_profile(user, db)
    )


@router.get("/lobby-status", response_model=LobbyStatusResponse)
def lobby_status(user: Viewer, db: DbSession) -> LobbyStatusResponse:
    request = db.scalar(
        select(VouchRequest)
        .where(VouchRequest.claimant_user_id == user.id)
        .options(
            selectinload(VouchRequest.approvals).selectinload(VouchApproval.voucher)
        )
        .order_by(VouchRequest.created_at.desc(), VouchRequest.id.desc())
        .limit(1)
    )
    nodes: list[FamilyNode] = []
    if request is not None:
        nodes = list(
            db.scalars(
                select(FamilyNode).where(FamilyNode.tree_id == request.tree_id)
            ).all()
        )
    return lobby_status_payload(user, request, nodes)


@router.post("/logout", response_model=MessageResponse)
def logout(user: Viewer, request: Request, db: DbSession) -> MessageResponse:
    """Stateless JWT logout: the client discards its token.

    The audit entry keeps a useful record of the session ending.
    """

    record_audit(
        db,
        "auth.logout",
        actor=user,
        tree_id=user.family_node.tree_id if user.family_node else None,
        target_type="user",
        target_id=user.id,
        request=request,
    )
    db.commit()
    return MessageResponse(message="Signed out on this device.")
