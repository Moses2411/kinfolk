"""Ephemeral 24-hour family stories.

Stories are house-scoped, visible only to members of the active house, and
expire 24 hours after creation. They are intentionally separate from the
permanent ``FamilyPost`` archive: no comments, reactions or public Atlas
distribution. The client labels permanent items as *posts* so the two concepts
are unambiguous.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, object_session

from app.audit import record_audit
from app.auth import HouseMember
from app.database import get_db
from app.graph import visible_node_ids
from app.media_service import delete_asset_files, media_read
from app.membership import HouseContext, membership_for_tree
from app.models import FamilyNode, FamilyStory, MediaAsset
from app.presenters import user_photo_url
from app.relationship_labels import display_author_name
from app.schemas import (
    MessageResponse,
    StoryCreate,
    StoryListResponse,
    StoryRead,
)
from app.story_service import STORY_LIFETIME, purge_expired_stories
from app.timeutils import utcnow

router = APIRouter(prefix="/api/stories", tags=["stories"])
DbSession = Annotated[Session, Depends(get_db)]


def _story_payload(story: FamilyStory, house: HouseContext) -> StoryRead:
    return StoryRead(
        id=story.id,
        tree_id=story.tree_id,
        caption=story.caption,
        media=media_read(story.media) if story.media is not None else None,
        author_id=story.author_user_id,
        author_name=display_author_name(
            house.user,
            story.author,
            story.tree_id,
            object_session(story),
            story.author.full_name if story.author else "KinFolk member",
        ),
        author_photo_url=user_photo_url(story.author, story.tree_id),
        created_at=story.created_at,
        expires_at=story.expires_at,
        is_mine=story.author_user_id == house.user.id,
        can_delete=story.author_user_id == house.user.id or house.is_admin,
    )


@router.get("", response_model=StoryListResponse)
def list_stories(house: HouseMember, db: DbSession) -> StoryListResponse:
    """Return active stories for the member's active house only."""

    tree_id = house.tree.id
    purge_expired_stories(db, tree_id=tree_id)
    now = utcnow()
    stories = list(
        db.scalars(
            select(FamilyStory)
            .where(
                FamilyStory.tree_id == tree_id,
                FamilyStory.expires_at > now,
            )
            .options(joinedload(FamilyStory.author), joinedload(FamilyStory.media))
            .order_by(FamilyStory.created_at.desc(), FamilyStory.id.desc())
        ).all()
    )
    if not house.has_full_house_access:
        nodes = list(
            db.scalars(
                select(FamilyNode).where(FamilyNode.tree_id == tree_id)
            ).all()
        )
        visible = visible_node_ids(nodes, house.membership)
        stories = [
            story
            for story in stories
            if (
                (author_membership := membership_for_tree(story.author, tree_id))
                is not None
                and author_membership.node_id in visible
            )
        ]
    return StoryListResponse(items=[_story_payload(story, house) for story in stories])


@router.post("", response_model=StoryRead, status_code=status.HTTP_201_CREATED)
def create_story(
    payload: StoryCreate,
    request: Request,
    house: HouseMember,
    db: DbSession,
) -> StoryRead:
    """Publish a story that becomes invisible exactly 24 hours later."""

    tree_id = house.tree.id
    purge_expired_stories(db, tree_id=tree_id)
    user = house.user
    asset: MediaAsset | None = None
    if payload.media_id is not None:
        asset = db.scalar(
            select(MediaAsset).where(
                MediaAsset.id == payload.media_id,
                MediaAsset.uploader_user_id == user.id,
                MediaAsset.purpose == "story",
                MediaAsset.tree_id.is_(None),
                MediaAsset.post_id.is_(None),
                MediaAsset.node_id.is_(None),
            )
        )
        already_used = (
            db.scalar(select(FamilyStory.id).where(FamilyStory.media_id == asset.id))
            if asset is not None
            else None
        )
        if asset is None or already_used is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="That photograph is no longer available for a story.",
            )

    now = utcnow()
    story = FamilyStory(
        tree_id=tree_id,
        tree=house.tree,
        author_user_id=user.id,
        author=user,
        media_id=asset.id if asset is not None else None,
        media=asset,
        caption=payload.caption,
        created_at=now,
        expires_at=now + STORY_LIFETIME,
    )
    db.add(story)
    if asset is not None:
        # Mark the upload as attached to this house so it is cleaned up with
        # the story/tree rather than treated as an abandoned upload.
        asset.tree_id = tree_id
    db.flush()
    record_audit(
        db,
        "story.created",
        actor=user,
        tree_id=tree_id,
        target_type="family_story",
        target_id=story.id,
        detail={
            "has_photo": asset is not None,
            "caption_length": len(payload.caption or ""),
            "expires_at": story.expires_at.isoformat(),
        },
        request=request,
    )
    db.commit()
    db.refresh(story)
    return _story_payload(story, house)


@router.delete("/{story_id}", response_model=MessageResponse)
def delete_story(
    story_id: int,
    request: Request,
    house: HouseMember,
    db: DbSession,
) -> MessageResponse:
    """Delete a story early (author or house keeper only)."""

    tree_id = house.tree.id
    purge_expired_stories(db, tree_id=tree_id)
    story = db.scalar(
        select(FamilyStory)
        .where(FamilyStory.id == story_id, FamilyStory.tree_id == tree_id)
        .options(joinedload(FamilyStory.media), joinedload(FamilyStory.author))
    )
    if story is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Story not found or already expired.",
        )
    if not house.has_full_house_access:
        nodes = list(
            db.scalars(
                select(FamilyNode).where(FamilyNode.tree_id == tree_id)
            ).all()
        )
        visible = visible_node_ids(nodes, house.membership)
        author_membership = membership_for_tree(story.author, tree_id)
        if author_membership is None or author_membership.node_id not in visible:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Story not found or already expired.",
            )
    if story.author_user_id != house.user.id and not house.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the author or a house keeper can remove this story.",
        )
    asset = story.media
    record_audit(
        db,
        "story.deleted",
        actor=house.user,
        tree_id=tree_id,
        target_type="family_story",
        target_id=story.id,
        detail={"had_photo": asset is not None},
        request=request,
    )
    db.delete(story)
    db.flush()
    if asset is not None:
        db.delete(asset)
    db.commit()
    if asset is not None:
        delete_asset_files(asset)
    return MessageResponse(message="Story deleted.")
