"""Authentication, invite claiming and the lobby intake endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.audit import record_audit
from app.auth import (
    create_access_token,
    get_current_user,
    hash_invite_token,
    hash_kinship_answer,
    hash_password,
    verify_kinship_answer,
    verify_password,
)
from app.database import get_db
from app.models import (
    FamilyNode,
    FamilyTree,
    FamilyVisibility,
    InviteToken,
    User,
    UserRole,
    UserStatus,
    VouchApproval,
    VouchRequest,
    VouchStatus,
)
from app.presenters import lobby_status_payload, user_profile
from app.ratelimit import credential_limiter
from app.schemas import (
    ClaimInviteRequest,
    LobbyAttachRequest,
    LobbyJoinRequest,
    LobbyJoinResponse,
    LobbyStatusResponse,
    LoginRequest,
    MessageResponse,
    PasswordChange,
    ProfileUpdate,
    SignupRequest,
    TokenResponse,
    UserProfile,
)
from app.timeutils import as_utc, utcnow

router = APIRouter(prefix="/api/auth", tags=["auth"])
DbSession = Annotated[Session, Depends(get_db)]
Viewer = Annotated[User, Depends(get_current_user)]


def _normalise_email(email: str) -> str:
    return email.strip().lower()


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
    return TokenResponse(access_token=create_access_token(user), user=user_profile(user))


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
    return TokenResponse(access_token=create_access_token(user), user=user_profile(user))


@router.post("/claim", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def claim_invite(
    payload: ClaimInviteRequest, request: Request, db: DbSession
) -> TokenResponse:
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

    already_claimed = db.scalar(
        select(User.id).where(User.family_node_id == invite.family_node_id)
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
    if db.scalar(select(User.id).where(func.lower(User.email) == email)) is not None:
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
        user = User(
            email=email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=UserRole.MEMBER,
            status=UserStatus.ACTIVE,
            is_verified=True,
            family_node_id=invite.family_node_id,
        )
        db.add(user)
        db.flush()
        invite.used_at = utcnow()
        invite.used_by_user_id = user.id
        record_audit(
            db,
            "invite.claimed",
            actor=user,
            tree_id=invite.tree_id,
            target_type="family_node",
            target_id=invite.family_node_id,
            detail={"invite_id": invite.id, "email": email},
            request=request,
        )
        record_audit(
            db,
            "membership.activated",
            actor=user,
            tree_id=invite.tree_id,
            target_type="user",
            target_id=user.id,
            detail={"path": "single_use_invite", "node": invite.family_node.full_name},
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
    return TokenResponse(access_token=create_access_token(user), user=user_profile(user))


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
        select(func.count(User.id))
        .join(FamilyNode, User.family_node_id == FamilyNode.id)
        .where(
            FamilyNode.tree_id == node.tree_id,
            User.role.in_([UserRole.TREE_ADMIN, UserRole.MEMBER]),
            User.status == UserStatus.ACTIVE,
            User.is_verified.is_(True),
        )
    )
    if not keepers:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This archive has no verified keepers yet, so there is no one to vouch.",
        )
    if db.scalar(select(User.id).where(User.family_node_id == node.id)) is not None:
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
        user=user_profile(user),
        request_id=vouch_request.id,
    )


@router.post(
    "/lobby-attach", response_model=LobbyJoinResponse, status_code=status.HTTP_201_CREATED
)
def attach_explorer_to_lobby(
    payload: LobbyAttachRequest, request: Request, user: Viewer, db: DbSession
) -> LobbyJoinResponse:
    """Let a signed-in explorer ask to join a public house without a new account."""

    if user.role != UserRole.EXPLORER or user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an active explorer account can ask to join a house.",
        )
    if user.family_node_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already belong to a family house.",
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
    keepers = db.scalar(
        select(func.count(User.id))
        .join(FamilyNode, User.family_node_id == FamilyNode.id)
        .where(
            FamilyNode.tree_id == tree.id,
            User.role.in_([UserRole.TREE_ADMIN, UserRole.MEMBER]),
            User.status == UserStatus.ACTIVE,
            User.is_verified.is_(True),
        )
    )
    if not keepers:
        raise HTTPException(
            status_code=409,
            detail="This archive has no verified keepers yet, so there is no one to vouch.",
        )
    if db.scalar(select(User.id).where(User.family_node_id == node.id)) is not None:
        raise HTTPException(status_code=409, detail="This family place is already claimed.")
    if db.scalar(
        select(VouchRequest.id).where(
            VouchRequest.claimant_user_id == user.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    ) is not None:
        raise HTTPException(status_code=409, detail="You already have a request in review.")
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

    vouch_request = VouchRequest(
        tree_id=node.tree_id,
        claimant_user_id=user.id,
        claimed_node_id=node.id,
        relationship_note=payload.relationship_note,
        status=VouchStatus.PENDING,
    )
    db.add(vouch_request)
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
        detail={"node": node.full_name, "path": "explorer_attach"},
        request=request,
    )
    db.commit()
    db.refresh(user)
    return LobbyJoinResponse(
        access_token=create_access_token(user),
        user=user_profile(user),
        request_id=vouch_request.id,
    )


@router.get("/me", response_model=UserProfile)
def me(user: Viewer) -> UserProfile:
    return user_profile(user)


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
    for field, value in changes.items():
        setattr(user, field, value.strip() if isinstance(value, str) else value)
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
    return user_profile(user)


@router.post("/change-password", response_model=MessageResponse)
def change_password(
    payload: PasswordChange,
    request: Request,
    user: Viewer,
    db: DbSession,
) -> MessageResponse:
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="The current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    record_audit(
        db,
        "auth.password_changed",
        actor=user,
        target_type="user",
        target_id=user.id,
        request=request,
    )
    db.commit()
    return MessageResponse(message="Password updated.")


@router.get("/lobby-status", response_model=LobbyStatusResponse)
def lobby_status(user: Viewer, db: DbSession) -> LobbyStatusResponse:
    request = db.scalar(
        select(VouchRequest)
        .where(VouchRequest.claimant_user_id == user.id)
        .options(
            selectinload(VouchRequest.approvals).selectinload(VouchApproval.voucher)
        )
        .order_by(VouchRequest.created_at.desc())
    )
    return lobby_status_payload(user, request)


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
    return MessageResponse(message="Signed out. Your token can be discarded safely.")
