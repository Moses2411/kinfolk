"""Unauthenticated, privacy-limited endpoints used by the join experience."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.auth import hash_invite_token
from app.database import get_db
from app.models import FamilyMembership, FamilyNode, FamilyTree, InviteToken
from app.presenters import build_public_tree_payload, public_invite_payload
from app.schemas import PublicInvite, PublicTreePayload
from app.timeutils import as_utc, utcnow

router = APIRouter(prefix="/api/public", tags=["public"])
DbSession = Annotated[Session, Depends(get_db)]


def _first_tree(db: Session) -> FamilyTree:
    # The primary (founder) tree is always the lowest-id tree.  Public
    # heritage houses created later also expose family-specific trees through
    # /api/discover/families/{slug}/tree.
    tree = db.scalar(select(FamilyTree).order_by(FamilyTree.id.asc()))
    if tree is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The family tree is still being prepared.",
        )
    return tree


@router.get("/tree", response_model=PublicTreePayload)
def public_tree(db: DbSession) -> PublicTreePayload:
    tree = _first_tree(db)
    nodes = list(
        db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree.id)).all()
    )
    return build_public_tree_payload(tree, nodes)


@router.get("/invites/{token}", response_model=PublicInvite)
def preview_invite(token: str, db: DbSession) -> PublicInvite:
    invite = db.scalar(
        select(InviteToken)
        .where(InviteToken.token_hash == hash_invite_token(token))
        .options(
            joinedload(InviteToken.family_node),
            joinedload(InviteToken.created_by),
        )
    )
    if invite is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This invitation link is not valid.",
        )
    if invite.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has already been used.",
        )
    if invite.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has been revoked.",
        )
    if as_utc(invite.expires_at) <= utcnow():
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This invitation has expired.",
        )
    if invite.family_node is None:
        raise HTTPException(status_code=410, detail="This family place no longer exists.")
    if db.scalar(
        select(FamilyMembership.id).where(
            FamilyMembership.node_id == invite.family_node_id
        )
    ) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This family place has already been claimed.",
        )
    tree = db.get(FamilyTree, invite.tree_id)
    if tree is None:
        raise HTTPException(status_code=404, detail="Family tree not found.")
    return public_invite_payload(tree, invite)
