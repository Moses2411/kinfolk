"""Public Heritage Atlas APIs: directory, house profiles and social signals."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app import discover_service
from app.audit import record_audit
from app.auth import ActiveUser, OptionalUser
from app.database import get_db
from app.models import PostReport, StoryComment
from app.schemas import (
    FamilyCreateRequest,
    FamilyCreateResponse,
    FamilyDirectoryResponse,
    FamilyProfileResponse,
    FollowActionResponse,
    MessageResponse,
    PublicTreePayload,
    ReactionActionResponse,
    ReportCreate,
    StoryCommentCreate,
    StoryCommentRead,
)

router = APIRouter(prefix="/api/discover", tags=["discover"])
DbSession = Annotated[Session, Depends(get_db)]


@router.get("/families", response_model=FamilyDirectoryResponse)
def family_directory(
    db: DbSession,
    viewer: OptionalUser,
    sort: Literal["legacy", "generations", "lives", "interaction", "newest"] = "legacy",
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=24, ge=1, le=60),
    offset: int = Query(default=0, ge=0),
) -> FamilyDirectoryResponse:
    return discover_service.directory(
        db, viewer=viewer, sort=sort, query=q, limit=limit, offset=offset
    )


@router.get("/families/{slug}", response_model=FamilyProfileResponse)
def family_house(
    slug: str, db: DbSession, viewer: OptionalUser
) -> FamilyProfileResponse:
    profile = discover_service.family_profile(db, slug, viewer)
    if profile is None:
        raise HTTPException(
            status_code=404, detail="This family house is not in the public atlas."
        )
    return profile


@router.get("/families/{slug}/tree", response_model=PublicTreePayload)
def family_public_tree(slug: str, db: DbSession) -> PublicTreePayload:
    tree = discover_service.public_tree(db, slug)
    if tree is None:
        raise HTTPException(
            status_code=404, detail="This family house is not in the public atlas."
        )
    return tree


@router.post("/families/{slug}/follow", response_model=FollowActionResponse)
def follow_family(
    slug: str,
    request: Request,
    db: DbSession,
    user: ActiveUser,
) -> FollowActionResponse:
    tree = discover_service.get_public_tree(db, slug)
    if tree is None:
        raise HTTPException(
            status_code=404, detail="This family house is not in the public atlas."
        )
    following, followers = discover_service.toggle_follow(db, tree, user)
    record_audit(
        db,
        "family.followed" if following else "family.unfollowed",
        actor=user,
        tree_id=tree.id,
        target_type="family_tree",
        target_id=tree.id,
        detail={"family": tree.name},
        request=request,
    )
    db.commit()
    return FollowActionResponse(following=following, followers=followers)


@router.post("/posts/{post_id}/react", response_model=ReactionActionResponse)
def react_to_story(
    post_id: int,
    db: DbSession,
    user: ActiveUser,
) -> ReactionActionResponse:
    post = discover_service.find_public_post(db, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="This public story was not found.")
    reacted, reactions = discover_service.toggle_reaction(db, post, user)
    return ReactionActionResponse(reacted=reacted, reactions=reactions)


@router.get("/posts/{post_id}/comments", response_model=list[StoryCommentRead])
def story_comments(
    post_id: int,
    db: DbSession,
    viewer: OptionalUser,
    limit: int = Query(default=100, ge=1, le=200),
) -> list[StoryCommentRead]:
    post = discover_service.find_public_post(db, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="This public story was not found.")
    return discover_service.list_comments(db, post, viewer, limit)


@router.post(
    "/posts/{post_id}/comments",
    response_model=StoryCommentRead,
    status_code=status.HTTP_201_CREATED,
)
def add_story_comment(
    post_id: int,
    payload: StoryCommentCreate,
    db: DbSession,
    user: ActiveUser,
    request: Request,
) -> StoryCommentRead:
    post = discover_service.find_public_post(db, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="This public story was not found.")
    try:
        comment = discover_service.add_comment(db, post, user, payload.body, payload.parent_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    record_audit(
        db,
        "story.commented",
        actor=user,
        tree_id=post.tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"story": post.title, "reply": payload.parent_id is not None},
        request=request,
    )
    db.commit()
    return comment


@router.post("/comments/{comment_id}/react", response_model=ReactionActionResponse)
def react_to_comment(
    comment_id: int,
    db: DbSession,
    user: ActiveUser,
) -> ReactionActionResponse:
    comment = db.scalar(
        select(StoryComment).where(StoryComment.id == comment_id).options(joinedload(StoryComment.post))
    )
    if comment is None:
        raise HTTPException(status_code=404, detail="This comment was not found.")
    reacted, reactions = discover_service.toggle_comment_reaction(db, comment, user)
    db.commit()
    return ReactionActionResponse(reacted=reacted, reactions=reactions)


@router.post(
    "/families", response_model=FamilyCreateResponse, status_code=status.HTTP_201_CREATED
)
def create_family_house(
    payload: FamilyCreateRequest,
    request: Request,
    db: DbSession,
    user: ActiveUser,
) -> FamilyCreateResponse:
    if user.role.value != "explorer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only explorer accounts can found a new family house.",
        )
    try:
        tree = discover_service.create_house(db, user, payload)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    record_audit(
        db,
        "family.founded",
        actor=user,
        tree_id=tree.id,
        target_type="family_tree",
        target_id=tree.id,
        detail={"name": tree.name, "hometown": tree.hometown},
        request=request,
    )
    db.commit()
    return FamilyCreateResponse(
        tree_id=tree.id,
        slug=tree.slug,
        name=tree.name,
        message=f"{tree.name} is now part of the Heritage Atlas.",
    )
