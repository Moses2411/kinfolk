"""Lifecycle helpers for ephemeral 24-hour family stories."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.media_service import delete_asset_files
from app.models import FamilyStory, MediaAsset
from app.timeutils import utcnow

STORY_LIFETIME = timedelta(hours=24)


def purge_expired_stories(db: Session, *, tree_id: int | None = None) -> int:
    """Remove expired stories, their photos and abandoned story uploads.

    Visibility is always filtered by ``expires_at`` in queries as well, so an
    expired story disappears immediately even if this cleanup has not run yet.
    This function reclaims the rows and image files opportunistically whenever
    a member opens or posts stories, and once at application startup.
    """

    now = utcnow()
    story_query = (
        select(FamilyStory)
        .options(joinedload(FamilyStory.media))
        .where(FamilyStory.expires_at <= now)
    )
    if tree_id is not None:
        story_query = story_query.where(FamilyStory.tree_id == tree_id)
    expired_stories = list(db.scalars(story_query).all())

    # Uploads made through the story composer that were never attached to a
    # story are cleaned after the same 24-hour window.
    orphan_assets = list(
        db.scalars(
            select(MediaAsset).where(
                MediaAsset.purpose == "story",
                MediaAsset.tree_id.is_(None),
                MediaAsset.created_at <= now - STORY_LIFETIME,
            )
        ).all()
    )
    if not expired_stories and not orphan_assets:
        return 0

    assets: list[MediaAsset] = []
    seen_asset_ids: set[int] = set()
    for story in expired_stories:
        asset = story.media
        if asset is not None and asset.id not in seen_asset_ids:
            assets.append(asset)
            seen_asset_ids.add(asset.id)
        db.delete(story)
    for asset in orphan_assets:
        if asset.id not in seen_asset_ids:
            assets.append(asset)
            seen_asset_ids.add(asset.id)

    db.flush()
    for asset in assets:
        db.delete(asset)
    db.commit()
    for asset in assets:
        delete_asset_files(asset)
    return len(expired_stories) + len(orphan_assets)
