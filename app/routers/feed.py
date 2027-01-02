"""Private family feed, milestone composer and admin audit retrieval."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app import home_service
from app.audit import record_audit
from app.auth import (
    ActiveUser,
    HouseAdmin,
    HouseMember,
    require_verified_member,
)
from app.database import get_db
from app.graph import (
    branch_of,
    node_index,
    post_branch_scope_ids,
    post_visible_to_membership,
)
from app.membership import membership_for_tree
from app.media_service import delete_asset_files
from app.models import (
    AuditLog,
    FamilyMembership,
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
    user: ActiveUser,
    db: DbSession,
    before_id: int | None = None,
    limit: int = 20,
) -> HomeFeedResponse:
    """Unified home timeline: family + followed public stories + curated fallback.

    Accounts still waiting in the vouch lobby are intentionally limited to the
    lobby endpoints until two members approve them.
    """
    return home_service.build_home_feed(db, user, limit=limit, before_id=before_id)


def _tree_nodes(db: Session, tree_id: int) -> list[FamilyNode]:
    return list(
        db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree_id)).all()
    )


def _post_and_membership(
    db: Session, user: User, post_id: int
) -> tuple[FamilyPost, FamilyMembership, FamilyTree]:
    post = db.get(FamilyPost, post_id)
    if post is None:
        raise HTTPException(status_code=404, detail="Family post not found.")
    membership = membership_for_tree(user, post.tree_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Family post not found.")
    nodes = _tree_nodes(db, post.tree_id)
    if not post_visible_to_membership(post.branch_node_id, nodes, membership):
        raise HTTPException(status_code=404, detail="Family post not found.")
    tree = db.get(FamilyTree, post.tree_id)
    if tree is None:
        raise HTTPException(status_code=404, detail="Family post not found.")
    return post, membership, tree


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
    house: HouseMember,
    db: DbSession,
    branch_node_id: int | None = None,
    category: PostCategory | None = None,
    before_id: int | None = None,
    mine: bool = False,
    limit: int = 20,
) -> PostListResponse:
    user = house.user
    tree_id = house.tree.id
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
    scope_ids = post_branch_scope_ids(_tree_nodes(db, tree_id), house.membership)
    if scope_ids is not None:
        query = query.where(FamilyPost.branch_node_id.in_(scope_ids))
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
        items=[post_payload(post, user, house.membership) for post in posts],
        next_cursor=next_cursor,
    )


@router.post("/posts", response_model=PostRead, status_code=status.HTTP_201_CREATED)
def create_post(
    payload: PostCreate,
    request: Request,
    house: HouseMember,
    db: DbSession,
) -> PostRead:
    user = house.user
    tree = house.tree
    tree_id = tree.id
    visibility = (
        PostVisibility.PUBLIC
        if payload.visibility == PostVisibility.PUBLIC
        and tree.visibility == FamilyVisibility.PUBLIC
        else PostVisibility.PRIVATE
    )
    branch_id = _resolve_branch(db, tree_id, payload.branch_node_id)
    nodes = _tree_nodes(db, tree_id)
    scope_ids = post_branch_scope_ids(nodes, house.membership)
    if scope_ids is not None:
        if branch_id is not None and branch_id not in scope_ids:
            raise HTTPException(
                status_code=403,
                detail=(
                    "Your membership only covers one branch of this family. "
                    "Choose that branch for your update."
                ),
            )
        if branch_id is None:
            anchor = next(
                (
                    node
                    for node in nodes
                    if node.id == house.access_branch_id
                ),
                None,
            )
            if anchor is not None and anchor.generation == 1:
                branch_id = anchor.id
            else:
                candidates = sorted(
                    [
                        node
                        for node in nodes
                        if node.id in scope_ids and node.generation == 1
                    ],
                    key=lambda node: (
                        node.birth_order,
                        node.full_name.casefold(),
                    ),
                )
                branch_id = candidates[0].id if candidates else None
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
    return post_payload(post, user, house.membership)


@router.delete("/posts/{post_id}", response_model=MessageResponse)
def delete_post(
    post_id: int,
    request: Request,
    user: Member,
    db: DbSession,
) -> MessageResponse:
    post, membership, tree = _post_and_membership(db, user, post_id)
    tree_id = tree.id
    if (
        post.author_user_id != user.id
        and membership.role != UserRole.TREE_ADMIN
    ):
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
    post, membership, tree = _post_and_membership(db, user, post_id)
    tree_id = tree.id
    if (
        post.author_user_id != user.id
        and membership.role != UserRole.TREE_ADMIN
    ):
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
            and tree.visibility == FamilyVisibility.PUBLIC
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
    return post_payload(post, user, membership)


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
    post, membership, tree = _post_and_membership(db, user, post_id)
    tree_id = tree.id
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


@router.post("/posts/{post_id}/react", response_model=ReactionActionResponse)
def react_to_family_post(
    post_id: int,
    user: Member,
    db: DbSession,
) -> ReactionActionResponse:
    post, membership, tree = _post_and_membership(db, user, post_id)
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
    post, membership, tree = _post_and_membership(db, user, post_id)
    comments = list(
        db.scalars(
            select(StoryComment)
            .where(
                StoryComment.post_id == post.id,
                StoryComment.is_hidden.is_(False),
            )
            .options(joinedload(StoryComment.user), selectinload(StoryComment.reactions))
            .order_by(StoryComment.created_at.asc(), StoryComment.id.asc())
            .limit(max(1, min(limit, 200)))
        ).all()
    )
    return [
        comment_payload(comment, user, post.tree_id) for comment in comments
    ]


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
    post, membership, tree = _post_and_membership(db, user, post_id)
    tree_id = tree.id
    if payload.parent_id is not None:
        parent = db.get(StoryComment, payload.parent_id)
        if parent is None or parent.post_id != post.id or parent.is_hidden:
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
    return comment_payload(comment, user, post.tree_id)


@router.post("/comments/{comment_id}/react", response_model=ReactionActionResponse)
def react_to_family_comment(
    comment_id: int,
    user: Member,
    db: DbSession,
) -> ReactionActionResponse:
    comment = db.scalar(
        select(StoryComment)
        .where(StoryComment.id == comment_id)
        .options(joinedload(StoryComment.post))
    )
    if comment is None or comment.is_hidden:
        raise HTTPException(status_code=404, detail="Comment not found.")
    _post_and_membership(db, user, comment.post_id)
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
    house: HouseAdmin,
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
    tree_id = house.tree.id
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
