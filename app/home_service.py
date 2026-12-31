"""Unified home timeline.

Merges three sources into one social feed:

* **family**   — the member's own tree (private and public posts),
* **following**— public stories from houses the account follows,
* **discover** — a curated fallback of public Atlas stories, used so a brand
  new account (or a sparse network) never lands on an empty screen.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.media_service import media_read
from app.presenters import user_photo_url
from app.models import (
    FamilyFollow,
    FamilyPost,
    FamilyTree,
    FamilyVisibility,
    PostVisibility,
    StoryComment,
    User,
    UserRole,
)
from app.schemas import HomeFeedResponse, HomePostRead

_POST_OPTIONS = (
    joinedload(FamilyPost.author),
    joinedload(FamilyPost.branch_node),
    selectinload(FamilyPost.media),
    selectinload(FamilyPost.reactions),
    selectinload(FamilyPost.comments).joinedload(StoryComment.user),
)

# Upper bound on the curated "discover" backfill so the home feed never
# balloons while a member still has a large private archive to page through.
DISCOVER_CAP = 120


def _load(db: Session, stmt) -> list[FamilyPost]:
    return list(db.scalars(stmt.options(*_POST_OPTIONS)).all())


def _newest(post: FamilyPost) -> tuple:
    return (post.created_at, post.id)


def _home_payload(
    post: FamilyPost,
    viewer: User,
    *,
    tree: FamilyTree | None,
    source: str,
) -> HomePostRead:
    reactions = len(post.reactions)
    viewer_reacted = any(r.user_id == viewer.id for r in post.reactions)
    is_mine = post.author_user_id == viewer.id
    author = post.author
    return HomePostRead(
        id=post.id,
        title=post.title,
        body=post.body,
        category=post.category,
        visibility=post.visibility,
        author_id=post.author_user_id,
        author_name=author.full_name if author else "KinFolk",
        author_role=author.role if author else UserRole.MEMBER,
        author_photo_url=user_photo_url(author),
        branch_name=post.branch_node.full_name if post.branch_node else None,
        media=[media_read(asset) for asset in post.media],
        created_at=post.created_at,
        reactions=reactions,
        comments_count=len(post.comments),
        viewer_reacted=viewer_reacted,
        tree_id=tree.id if tree else post.tree_id,
        tree_name=tree.name if tree else "Family",
        tree_slug=tree.slug if tree else "",
        cover_theme=tree.cover_theme if tree else "ochre",
        source=source,  # type: ignore[arg-type]
        is_mine=is_mine,
        can_delete=bool(
            is_mine or (source == "family" and viewer.role == UserRole.TREE_ADMIN)
        ),
    )


def build_home_feed(
    db: Session,
    user: User,
    *,
    limit: int = 20,
    before_id: int | None = None,
) -> HomeFeedResponse:
    limit = max(1, min(limit, 50))
    member_tree_id = (
        user.family_node.tree_id if user.family_node_id is not None else None
    )
    followed = set(
        db.scalars(select(FamilyFollow.tree_id).where(FamilyFollow.user_id == user.id)).all()
    )

    candidates: dict[int, FamilyPost] = {}

    # 1. Own family posts (members only) ------------------------------------
    if member_tree_id is not None:
        for post in _load(
            db, select(FamilyPost).where(FamilyPost.tree_id == member_tree_id)
        ):
            candidates[post.id] = post

    # 2. Public stories from followed houses ---------------------------------
    following_ids = followed - {member_tree_id}
    if following_ids:
        for post in _load(
            db,
            select(FamilyPost).where(
                FamilyPost.visibility == PostVisibility.PUBLIC,
                FamilyPost.tree_id.in_(following_ids),
            ),
        ):
            candidates.setdefault(post.id, post)

    # 3. Curated backfill: public Atlas stories the account does not follow --
    exclude = set(followed)
    if member_tree_id is not None:
        exclude.add(member_tree_id)
    stmt = (
        select(FamilyPost)
        .join(FamilyTree, FamilyTree.id == FamilyPost.tree_id)
        .where(
            FamilyTree.visibility == FamilyVisibility.PUBLIC,
            FamilyPost.visibility == PostVisibility.PUBLIC,
        )
    )
    if exclude:
        stmt = stmt.where(~FamilyPost.tree_id.in_(exclude))
    stmt = stmt.order_by(
        FamilyPost.created_at.desc(), FamilyPost.id.desc()
    ).limit(DISCOVER_CAP)
    for post in _load(db, stmt):
        candidates.setdefault(post.id, post)

    # Unified chronological timeline (newest first).
    ordered = sorted(candidates.values(), key=_newest, reverse=True)

    # Keyset pagination on (created_at, id) so an id cursor stays correct
    # even though posts from many houses interleave by date.
    if before_id is not None:
        cursor = next((post for post in ordered if post.id == before_id), None)
        if cursor is not None:
            ordered = [
                post
                for post in ordered
                if _newest(post) < _newest(cursor)
            ]

    has_more = len(ordered) > limit
    page = ordered[:limit]
    next_cursor = page[-1].id if has_more else None

    tree_ids = {post.tree_id for post in page}
    trees = (
        {
            tree.id: tree
            for tree in db.scalars(
                select(FamilyTree).where(FamilyTree.id.in_(tree_ids))
            ).all()
        }
        if tree_ids
        else {}
    )

    def source_for(post: FamilyPost) -> str:
        if member_tree_id is not None and post.tree_id == member_tree_id:
            return "family"
        if post.tree_id in followed:
            return "following"
        return "discover"

    return HomeFeedResponse(
        items=[
            _home_payload(post, user, tree=trees.get(post.tree_id), source=source_for(post))
            for post in page
        ],
        next_cursor=next_cursor,
    )
