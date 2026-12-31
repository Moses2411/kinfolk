"""Private family feed, milestone composer and admin audit retrieval."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app import home_service
from app.audit import record_audit
from app.auth import AdminUser, CurrentUser, require_verified_member
from app.database import get_db
from app.graph import branch_of, node_index
from app.media_service import delete_asset_files
from app.models import (
    AuditLog,
    FamilyNode,
    FamilyPost,
    FamilyTree,
    FamilyVisibility,
    MediaAsset,
    PostCategory,
    PostReport,
    PostVisibility,
    StoryComment,
    StoryCommentReaction,
    StoryReaction,
    User,
    UserRole,
)
from app.presenters import audit_payload, comment_payload, post_payload
from app.schemas import (
    AuditListResponse,
    HomeFeedResponse,
    MessageResponse,
    PostCreate,
    PostListResponse,
    PostRead,
    PostUpdate,
    ReactionActionResponse,
    ReportCreate,
    StoryCommentCreate,
    StoryCommentRead,
)

router = APIRouter(prefix="/api/feed", tags=["feed"])
DbSession = Annotated[Session, Depends(get_db)]
Member = Annotated[User, Depends(require_verified_member)]


@router.get("/home", response_model=HomeFeedResponse)
def home(
    user: CurrentUser,
    db: DbSession,
    before_id: int | None = None,
    limit: int = 20,
) -> HomeFeedResponse:
    """Unified home timeline: family + followed public stories + curated fallback."""
    return home_service.build_home_feed(db, user, limit=limit, before_id=before_id)


def _tree_id_for(user: User) -> int:
    if user.family_node is None:
        raise HTTPException(status_code=403, detail="Your account is not linked to a tree.")
    return user.family_node.tree_id


def _resolve_branch(db: Session, tree_id: int, node_id: int | None) -> int | None:
    if node_id is None:
        return None
    node = db.get(FamilyNode, node_id)
    if node is None or node.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Branch not found.")
    nodes = list(db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree_id)).all())
    branch = branch_of(node, node_index(nodes))
    if branch is None:
        raise HTTPException(
            status_code=422,
            detail="Choose one of the seven Generation-1 branches for this update.",
        )
    return branch.id


@router.get("/posts", response_model=PostListResponse)
def list_posts(
    user: Member,
    db: DbSession,
    branch_node_id: int | None = None,
    category: PostCategory | None = None,
    before_id: int | None = None,
    mine: bool = False,
    limit: int = 20,
) -> PostListResponse:
    tree_id = _tree_id_for(user)
    limit = max(1, min(limit, 50))
    query = (
        select(FamilyPost)
        .where(FamilyPost.tree_id == tree_id)
        .options(
            joinedload(FamilyPost.author),
            joinedload(FamilyPost.branch_node),
            selectinload(FamilyPost.media),
            selectinload(FamilyPost.reactions),
            selectinload(FamilyPost.comments).joinedload(StoryComment.user),
        )
        .order_by(FamilyPost.created_at.desc(), FamilyPost.id.desc())
        .limit(limit + 1)
    )
    if mine:
        query = query.where(FamilyPost.author_user_id == user.id)
    if branch_node_id is not None:
        query = query.where(
            FamilyPost.branch_node_id == _resolve_branch(db, tree_id, branch_node_id)
        )
    if category is not None:
        query = query.where(FamilyPost.category == category)
    if before_id is not None:
        query = query.where(FamilyPost.id < before_id)

    posts = list(db.scalars(query).all())
    next_cursor = None
    if len(posts) > limit:
        posts = posts[:limit]
        next_cursor = posts[-1].id
    return PostListResponse(
        items=[post_payload(post, user) for post in posts],
        next_cursor=next_cursor,
    )


@router.post("/posts", response_model=PostRead, status_code=status.HTTP_201_CREATED)
def create_post(
    payload: PostCreate,
    request: Request,
    user: Member,
    db: DbSession,
) -> PostRead:
    tree_id = _tree_id_for(user)
    tree = db.get(FamilyTree, tree_id)
    if tree is None:
        raise HTTPException(status_code=404, detail="Family tree not found.")
    visibility = (
        PostVisibility.PUBLIC
        if payload.visibility == PostVisibility.PUBLIC
        and tree.visibility == FamilyVisibility.PUBLIC
        else PostVisibility.PRIVATE
    )
    branch_id = _resolve_branch(db, tree_id, payload.branch_node_id)
    branch_node = db.get(FamilyNode, branch_id) if branch_id else None
    media_ids = list(dict.fromkeys(payload.media_ids))
    if len(media_ids) > 4:
        raise HTTPException(status_code=422, detail="A post can hold up to four photographs.")
    assets: list[MediaAsset] = []
    if media_ids:
        assets = list(
            db.scalars(
                select(MediaAsset).where(
                    MediaAsset.id.in_(media_ids),
                    MediaAsset.uploader_user_id == user.id,
                    MediaAsset.post_id.is_(None),
                    MediaAsset.node_id.is_(None),
                    MediaAsset.purpose == "post",
                )
            ).all()
        )
        if len(assets) != len(media_ids):
            raise HTTPException(
                status_code=422,
                detail="One of those photographs is no longer available to attach.",
            )
    post = FamilyPost(
        tree_id=tree_id,
        author_user_id=user.id,
        author=user,
        branch_node_id=branch_id,
        branch_node=branch_node,
        category=payload.category,
        visibility=visibility,
        title=payload.title,
        body=payload.body,
    )
    db.add(post)
    db.flush()
    for asset in assets:
        asset.post_id = post.id
    db.flush()
    record_audit(
        db,
        "post.created",
        actor=user,
        tree_id=tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={
            "title": post.title,
            "category": post.category.value,
            "branch": branch_node.full_name if branch_node else None,
            "visibility": visibility.value,
        },
        request=request,
    )
    db.commit()
    db.refresh(post)
    return post_payload(post, user)


@router.delete("/posts/{post_id}", response_model=MessageResponse)
def delete_post(
    post_id: int,
    request: Request,
    user: Member,
    db: DbSession,
) -> MessageResponse:
    tree_id = _tree_id_for(user)
    post = db.get(FamilyPost, post_id)
    if post is None or post.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Post not found.")
    if post.author_user_id != user.id and user.role != UserRole.TREE_ADMIN:
        raise HTTPException(
            status_code=403, detail="Only the author or a tree admin can remove this post."
        )
    assets = list(post.media)
    record_audit(
        db,
        "post.deleted",
        actor=user,
        tree_id=tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"title": post.title, "photos": len(assets)},
        request=request,
    )
    db.delete(post)
    db.commit()
    for asset in assets:
        delete_asset_files(asset)
    return MessageResponse(message="The family update was removed.")


@router.patch("/posts/{post_id}", response_model=PostRead)
def edit_post(
    post_id: int,
    payload: PostUpdate,
    request: Request,
    user: Member,
    db: DbSession,
) -> PostRead:
    tree_id = _tree_id_for(user)
    post = _post_for_member(db, tree_id, post_id)
    if post.author_user_id != user.id and user.role != UserRole.TREE_ADMIN:
        raise HTTPException(
            status_code=403, detail="Only the author or a tree admin can edit this post."
        )
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No changes were supplied.")
    if "visibility" in changes:
        changes["visibility"] = (
            PostVisibility.PUBLIC
            if changes["visibility"] == PostVisibility.PUBLIC
            and db.get(FamilyTree, tree_id).visibility == FamilyVisibility.PUBLIC
            else PostVisibility.PRIVATE
        )
    for field, value in changes.items():
        setattr(post, field, value.strip() if isinstance(value, str) else value)
    record_audit(
        db,
        "post.updated",
        actor=user,
        tree_id=tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"title": post.title, "fields": sorted(changes.keys())},
        request=request,
    )
    db.commit()
    db.refresh(post)
    return post_payload(post, user)


@router.post(
    "/posts/{post_id}/report",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def report_post(
    post_id: int,
    payload: ReportCreate,
    request: Request,
    user: Member,
    db: DbSession,
) -> MessageResponse:
    tree_id = _tree_id_for(user)
    post = _post_for_member(db, tree_id, post_id)
    if post.author_user_id == user.id:
        raise HTTPException(status_code=400, detail="You cannot report your own post.")
    existing = db.scalar(
        select(PostReport).where(
            PostReport.post_id == post.id, PostReport.user_id == user.id
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="You already reported this post.")
    db.add(PostReport(post_id=post.id, user_id=user.id, reason=payload.reason.strip()))
    record_audit(
        db,
        "post.reported",
        actor=user,
        tree_id=tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"title": post.title, "reason": payload.reason.strip()},
        request=request,
    )
    db.commit()
    return MessageResponse(message="Thanks for reporting this. A tree admin will review it.")


def _post_for_member(db: Session, tree_id: int, post_id: int) -> FamilyPost:
    post = db.get(FamilyPost, post_id)
    if post is None or post.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Family post not found.")
    return post


@router.post("/posts/{post_id}/react", response_model=ReactionActionResponse)
def react_to_family_post(
    post_id: int,
    user: Member,
    db: DbSession,
) -> ReactionActionResponse:
    tree_id = _tree_id_for(user)
    post = _post_for_member(db, tree_id, post_id)
    existing = db.scalar(
        select(StoryReaction).where(
            StoryReaction.post_id == post.id,
            StoryReaction.user_id == user.id,
        )
    )
    if existing is None:
        db.add(StoryReaction(post_id=post.id, user_id=user.id))
        reacted = True
    else:
        db.delete(existing)
        reacted = False
    db.commit()
    count = db.scalar(
        select(func.count(StoryReaction.id)).where(StoryReaction.post_id == post.id)
    )
    return ReactionActionResponse(reacted=reacted, reactions=int(count or 0))


@router.get("/posts/{post_id}/comments", response_model=list[StoryCommentRead])
def family_post_comments(
    post_id: int,
    user: Member,
    db: DbSession,
    limit: int = 100,
) -> list[StoryCommentRead]:
    tree_id = _tree_id_for(user)
    post = _post_for_member(db, tree_id, post_id)
    comments = list(
        db.scalars(
            select(StoryComment)
            .where(StoryComment.post_id == post.id)
            .options(joinedload(StoryComment.user), selectinload(StoryComment.reactions))
            .order_by(StoryComment.created_at.asc(), StoryComment.id.asc())
            .limit(max(1, min(limit, 200)))
        ).all()
    )
    return [comment_payload(comment, user) for comment in comments]


@router.post(
    "/posts/{post_id}/comments",
    response_model=StoryCommentRead,
    status_code=status.HTTP_201_CREATED,
)
def comment_on_family_post(
    post_id: int,
    payload: StoryCommentCreate,
    request: Request,
    user: Member,
    db: DbSession,
) -> StoryCommentRead:
    tree_id = _tree_id_for(user)
    post = _post_for_member(db, tree_id, post_id)
    if payload.parent_id is not None:
        parent = db.get(StoryComment, payload.parent_id)
        if parent is None or parent.post_id != post.id:
            raise HTTPException(status_code=404, detail="The comment you are replying to was not found.")
    comment = StoryComment(
        post_id=post.id,
        user_id=user.id,
        user=user,
        body=payload.body.strip(),
        parent_id=payload.parent_id,
    )
    db.add(comment)
    db.flush()
    record_audit(
        db,
        "post.commented",
        actor=user,
        tree_id=tree_id,
        target_type="family_post",
        target_id=post.id,
        detail={"title": post.title, "reply": payload.parent_id is not None},
        request=request,
    )
    db.commit()
    db.refresh(comment)
    return comment_payload(comment, user)


@router.post("/comments/{comment_id}/react", response_model=ReactionActionResponse)
def react_to_family_comment(
    comment_id: int,
    user: Member,
    db: DbSession,
) -> ReactionActionResponse:
    tree_id = _tree_id_for(user)
    comment = db.scalar(
        select(StoryComment)
        .where(StoryComment.id == comment_id)
        .options(joinedload(StoryComment.post))
    )
    if comment is None or comment.post.tree_id != tree_id:
        raise HTTPException(status_code=404, detail="Comment not found.")
    existing = db.scalar(
        select(StoryCommentReaction).where(
            StoryCommentReaction.comment_id == comment.id,
            StoryCommentReaction.user_id == user.id,
        )
    )
    if existing is None:
        db.add(StoryCommentReaction(comment_id=comment.id, user_id=user.id))
        reacted = True
    else:
        db.delete(existing)
        reacted = False
    db.commit()
    count = db.scalar(
        select(func.count(StoryCommentReaction.id)).where(
            StoryCommentReaction.comment_id == comment.id
        )
    )
    return ReactionActionResponse(reacted=reacted, reactions=int(count or 0))


@router.get("/audit", response_model=AuditListResponse)
def audit_log(
    admin: AdminUser,
    db: DbSession,
    action: Literal[
        "all",
        "auth.login",
        "auth.login_failed",
        "invite.created",
        "invite.claimed",
        "invite.revoked",
        "invite.challenge_failed",
        "lobby.requested",
        "lobby.rejected",
        "vouch.recorded",
        "membership.promoted",
        "membership.activated",
        "post.created",
        "post.deleted",
        "node.updated",
        "node.child_added",
        "node.deleted",
    ] = "all",
    limit: int = 80,
) -> AuditListResponse:
    tree_id = _tree_id_for(admin)
    query = (
        select(AuditLog)
        .where((AuditLog.tree_id == tree_id) | (AuditLog.tree_id.is_(None)))
        .options(joinedload(AuditLog.actor))
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(max(1, min(limit, 200)))
    )
    if action != "all":
        query = query.where(AuditLog.action == action)
    logs = list(db.scalars(query).all())
    return AuditListResponse(items=[audit_payload(log) for log in logs])
