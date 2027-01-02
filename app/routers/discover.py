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
from app.models import CommentReport, PostReport, StoryComment
from app.schemas import (
    AtlasHighlightsResponse,
    FamilyCreateRequest,
    FamilyCreateResponse,
    FamilyDirectoryResponse,
    FamilyFollowerRead,
    FamilyFollowersResponse,
    FamilyProfileResponse,
    FollowActionResponse,
    FollowingResponse,
    MessageResponse,
    PublicTreePayload,
    ReactionActionResponse,
    ReportCreate,
    StoryCommentCreate,
    StoryCommentRead,
)

router = APIRouter(prefix="/api/discover", tags=["discover"])
DbSession = Annotated[Session, Depends(get_db)]


@router.get("/highlights", response_model=AtlasHighlightsResponse)
def atlas_highlights(db: DbSession, viewer: OptionalUser) -> AtlasHighlightsResponse:
    """Public landing-page highlights: platform totals, featured houses, fresh stories."""

    return discover_service.atlas_highlights(db, viewer)


@router.get("/following", response_model=FollowingResponse)
def my_following(db: DbSession, user: ActiveUser) -> FollowingResponse:
    """Public houses followed by the signed-in account."""

    return discover_service.following_feed(db, user)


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


@router.get("/families/{slug}/followers", response_model=FamilyFollowersResponse)
def family_followers(
    slug: str,
    db: DbSession,
    limit: int = Query(default=200, ge=1, le=500),
) -> FamilyFollowersResponse:
    tree = discover_service.get_public_tree(db, slug)
    if tree is None:
        raise HTTPException(
            status_code=404, detail="This family house is not in the public atlas."
        )
    items, total = discover_service.list_followers(db, tree, limit=limit)
    return FamilyFollowersResponse(items=[FamilyFollowerRead(**item) for item in items], total=total)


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
    # Comments live on posts: only visible comments of public stories can be reacted to.
    if (
        comment is None
        or comment.is_hidden
        or discover_service.find_public_post(db, comment.post_id) is None
    ):
        raise HTTPException(status_code=404, detail="This comment was not found.")
    reacted, reactions = discover_service.toggle_comment_reaction(db, comment, user)
    db.commit()
    return ReactionActionResponse(reacted=reacted, reactions=reactions)


@router.post(
    "/posts/{post_id}/report",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def report_public_story(
    post_id: int,
    payload: ReportCreate,
    request: Request,
    db: DbSession,
    user: ActiveUser,
) -> MessageResponse:
    """Report a public Atlas story for moderator review."""

    post = discover_service.find_public_post(db, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="This public story was not found.")
    if post.author_user_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot report your own story.")
    existing = db.scalar(
        select(PostReport.id).where(
            PostReport.post_id == post.id, PostReport.user_id == user.id
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=409, detail="You have already reported this story."
        )
    reason = payload.reason.strip()
    db.add(PostReport(post_id=post.id, user_id=user.id, reason=reason, status="open"))
    record_audit(
        db,
        "report.created",
        actor=user,
        tree_id=post.tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"kind": "post", "reason": reason[:200]},
        request=request,
    )
    db.commit()
    return MessageResponse(
        message="Thank you. Our moderators will review this story."
    )


@router.post(
    "/comments/{comment_id}/report",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def report_public_comment(
    comment_id: int,
    payload: ReportCreate,
    request: Request,
    db: DbSession,
    user: ActiveUser,
) -> MessageResponse:
    """Report a comment on a public Atlas story for moderator review."""

    comment = db.scalar(
        select(StoryComment)
        .where(StoryComment.id == comment_id)
        .options(joinedload(StoryComment.post))
    )
    if comment is None or comment.is_hidden:
        raise HTTPException(status_code=404, detail="This comment was not found.")
    post = discover_service.find_public_post(db, comment.post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="This comment was not found.")
    if comment.user_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot report your own comment.")
    existing = db.scalar(
        select(CommentReport.id).where(
            CommentReport.comment_id == comment.id, CommentReport.user_id == user.id
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=409, detail="You have already reported this comment."
        )
    reason = payload.reason.strip()
    db.add(
        CommentReport(comment_id=comment.id, user_id=user.id, reason=reason, status="open")
    )
    record_audit(
        db,
        "report.created",
        actor=user,
        tree_id=post.tree_id,
        target_type="story_comment",
        target_id=comment.id,
        detail={"kind": "comment", "reason": reason[:200]},
        request=request,
    )
    db.commit()
    return MessageResponse(
        message="Thank you. Our moderators will review this comment."
    )


@router.post(
    "/families", response_model=FamilyCreateResponse, status_code=status.HTTP_201_CREATED
)
def create_family_house(
    payload: FamilyCreateRequest,
    request: Request,
    db: DbSession,
    user: ActiveUser,
) -> FamilyCreateResponse:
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
