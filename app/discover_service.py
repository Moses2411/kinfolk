"""The Heritage Atlas: public family discovery, house profiles and social signals."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    FamilyFollow,
    FamilyNode,
    FamilyPost,
    FamilyTree,
    FamilyVisibility,
    PostCategory,
    PostVisibility,
    StoryComment,
    StoryCommentReaction,
    StoryReaction,
    User,
    UserRole,
    UserStatus,
    VouchRequest,
    VouchStatus,
)
from app.media_service import media_read, signed_media_url
from app.presenters import build_public_tree_payload, comment_payload, user_photo_url
from app.schemas import (
    BranchSummary,
    DirectoryFamilyCard,
    FamilyCreateRequest,
    FamilyDirectoryResponse,
    FamilyProfileResponse,
    GenerationSlice,
    PublicStoryRead,
    StoryCommentRead,
)
from app.timeutils import utcnow

COVER_THEMES = ("ochre", "olive", "terracotta", "midnight", "rose", "tide", "plum")
GENERATION_TITLES = ("The origin", "The first branches", "The rising generation")


@dataclass
class FamilyMetrics:
    generations: int = 0
    lives: int = 0
    branches: int = 0
    claimed_members: int = 0
    stories: int = 0
    reactions: int = 0
    comments: int = 0
    followers: int = 0

    @property
    def legacy_score(self) -> int:
        return (
            self.generations * 120
            + self.lives * 4
            + self.branches * 18
            + self.stories * 25
            + self.reactions * 3
            + self.comments * 5
            + self.followers * 8
        )

    @property
    def interaction_score(self) -> int:
        return self.stories * 25 + self.reactions * 3 + self.comments * 5 + self.followers * 8


def generation_label(generation: int) -> str:
    if 0 <= generation < len(GENERATION_TITLES):
        return GENERATION_TITLES[generation]
    return f"Generation {generation + 1}"


def _as_int(value: object) -> int:
    return int(value or 0)


def collect_metrics(db: Session, tree_ids: Iterable[int]) -> dict[int, FamilyMetrics]:
    ids = list(dict.fromkeys(int(tree_id) for tree_id in tree_ids))
    if not ids:
        return {}
    metrics = {tree_id: FamilyMetrics() for tree_id in ids}

    node_rows = db.execute(
        select(
            FamilyNode.tree_id,
            func.count(FamilyNode.id),
            func.coalesce(func.max(FamilyNode.generation), 0),
            func.coalesce(
                func.sum(case((FamilyNode.generation == 1, 1), else_=0)), 0
            ),
        )
        .where(FamilyNode.tree_id.in_(ids))
        .group_by(FamilyNode.tree_id)
    ).all()
    for tree_id, lives, max_generation, branches in node_rows:
        item = metrics[tree_id]
        item.lives = _as_int(lives)
        item.generations = _as_int(max_generation) + 1 if _as_int(lives) else 0
        item.branches = _as_int(branches)

    claimed_rows = db.execute(
        select(FamilyNode.tree_id, func.count(User.id))
        .join(User, User.family_node_id == FamilyNode.id)
        .where(FamilyNode.tree_id.in_(ids))
        .group_by(FamilyNode.tree_id)
    ).all()
    for tree_id, claimed in claimed_rows:
        metrics[tree_id].claimed_members = _as_int(claimed)

    story_rows = db.execute(
        select(FamilyPost.tree_id, func.count(FamilyPost.id))
        .where(
            FamilyPost.tree_id.in_(ids),
            FamilyPost.visibility == PostVisibility.PUBLIC,
        )
        .group_by(FamilyPost.tree_id)
    ).all()
    for tree_id, stories in story_rows:
        metrics[tree_id].stories = _as_int(stories)

    reaction_rows = db.execute(
        select(FamilyPost.tree_id, func.count(StoryReaction.id))
        .join(StoryReaction, StoryReaction.post_id == FamilyPost.id)
        .where(
            FamilyPost.tree_id.in_(ids),
            FamilyPost.visibility == PostVisibility.PUBLIC,
        )
        .group_by(FamilyPost.tree_id)
    ).all()
    for tree_id, reactions in reaction_rows:
        metrics[tree_id].reactions = _as_int(reactions)

    comment_rows = db.execute(
        select(FamilyPost.tree_id, func.count(StoryComment.id))
        .join(StoryComment, StoryComment.post_id == FamilyPost.id)
        .where(
            FamilyPost.tree_id.in_(ids),
            FamilyPost.visibility == PostVisibility.PUBLIC,
        )
        .group_by(FamilyPost.tree_id)
    ).all()
    for tree_id, comments in comment_rows:
        metrics[tree_id].comments = _as_int(comments)

    follower_rows = db.execute(
        select(FamilyFollow.tree_id, func.count(FamilyFollow.id))
        .where(FamilyFollow.tree_id.in_(ids))
        .group_by(FamilyFollow.tree_id)
    ).all()
    for tree_id, followers in follower_rows:
        metrics[tree_id].followers = _as_int(followers)

    return metrics


def _following_ids(db: Session, viewer: User | None) -> set[int]:
    if viewer is None:
        return set()
    return set(
        db.scalars(
            select(FamilyFollow.tree_id).where(FamilyFollow.user_id == viewer.id)
        ).all()
    )


def _viewer_member_tree(viewer: User | None) -> int | None:
    if viewer is None or viewer.family_node is None:
        return None
    return viewer.family_node.tree_id


def _card(
    tree: FamilyTree,
    metrics: FamilyMetrics,
    *,
    viewer: User | None,
    following: set[int],
    member_tree_id: int | None,
    legacy_rank: int,
) -> DirectoryFamilyCard:
    return DirectoryFamilyCard(
        id=tree.id,
        slug=tree.slug,
        name=tree.name,
        description=tree.description,
        hometown=tree.hometown,
        founded_year=tree.founded_year,
        motto=tree.motto,
        visibility=tree.visibility,
        cover_theme=tree.cover_theme,
        is_featured=tree.is_featured,
        photo_url=signed_media_url(tree.profile_photo, "full") if tree.profile_photo else None,
        photo_thumb_url=signed_media_url(tree.profile_photo, "thumb") if tree.profile_photo else None,
        generations=metrics.generations,
        lives=metrics.lives,
        branches=metrics.branches,
        claimed_members=metrics.claimed_members,
        stories=metrics.stories,
        reactions=metrics.reactions,
        comments=metrics.comments,
        followers=metrics.followers,
        legacy_score=metrics.legacy_score,
        legacy_rank=legacy_rank,
        is_following=tree.id in following,
        viewer_is_member=member_tree_id == tree.id,
    )


def _legacy_ranks(trees: list[FamilyTree], metrics: dict[int, FamilyMetrics]) -> dict[int, int]:
    ranked = sorted(
        trees,
        key=lambda tree: (
            -metrics[tree.id].legacy_score,
            -metrics[tree.id].generations,
            -metrics[tree.id].lives,
            tree.name.casefold(),
        ),
    )
    return {tree.id: index + 1 for index, tree in enumerate(ranked)}


def directory(
    db: Session,
    *,
    viewer: User | None,
    sort: str = "legacy",
    query: str | None = None,
    limit: int = 24,
    offset: int = 0,
) -> FamilyDirectoryResponse:
    limit = max(1, min(limit, 60))
    offset = max(0, offset)
    statement = select(FamilyTree).where(FamilyTree.visibility == FamilyVisibility.PUBLIC)
    if query:
        term = f"%{query.strip().lower()}%"
        statement = statement.where(
            or_(
                func.lower(FamilyTree.name).like(term),
                func.lower(func.coalesce(FamilyTree.hometown, "")).like(term),
                func.lower(func.coalesce(FamilyTree.motto, "")).like(term),
            )
        )
    trees = list(db.scalars(statement).all())
    metrics = collect_metrics(db, [tree.id for tree in trees])
    all_public = list(
        db.scalars(
            select(FamilyTree).where(FamilyTree.visibility == FamilyVisibility.PUBLIC)
        ).all()
    )
    all_metrics = collect_metrics(db, [tree.id for tree in all_public])
    ranks = _legacy_ranks(all_public, all_metrics)

    sorters = {
        "legacy": lambda tree: (
            -metrics[tree.id].legacy_score,
            -metrics[tree.id].generations,
            -metrics[tree.id].lives,
            tree.name.casefold(),
        ),
        "generations": lambda tree: (
            -metrics[tree.id].generations,
            -metrics[tree.id].lives,
            -metrics[tree.id].legacy_score,
            tree.name.casefold(),
        ),
        "lives": lambda tree: (
            -metrics[tree.id].lives,
            -metrics[tree.id].generations,
            tree.name.casefold(),
        ),
        "interaction": lambda tree: (
            -metrics[tree.id].interaction_score,
            -metrics[tree.id].followers,
            -metrics[tree.id].stories,
            tree.name.casefold(),
        ),
        "newest": lambda tree: (
            -tree.created_at.timestamp() if tree.created_at else 0,
            tree.name.casefold(),
        ),
    }
    if sort not in sorters:
        sort = "legacy"
    trees.sort(key=sorters[sort])
    total = len(trees)
    page = trees[offset : offset + limit]
    following = _following_ids(db, viewer)
    member_tree_id = _viewer_member_tree(viewer)
    items = [
        _card(
            tree,
            metrics[tree.id],
            viewer=viewer,
            following=following,
            member_tree_id=member_tree_id,
            legacy_rank=ranks.get(tree.id, 0),
        )
        for tree in page
    ]
    return FamilyDirectoryResponse(
        items=items, total=total, sort=sort, limit=limit, offset=offset
    )


def get_public_tree(db: Session, slug: str) -> FamilyTree | None:
    return db.scalar(
        select(FamilyTree).where(
            FamilyTree.slug == slug,
            FamilyTree.visibility == FamilyVisibility.PUBLIC,
        )
    )


def family_profile(
    db: Session, slug: str, viewer: User | None
) -> FamilyProfileResponse | None:
    tree = get_public_tree(db, slug)
    if tree is None:
        return None
    nodes = list(
        db.scalars(
            select(FamilyNode)
            .where(FamilyNode.tree_id == tree.id)
            .order_by(FamilyNode.generation, FamilyNode.birth_order)
        ).all()
    )
    metrics = collect_metrics(db, [tree.id])[tree.id]
    all_public = list(
        db.scalars(
            select(FamilyTree).where(FamilyTree.visibility == FamilyVisibility.PUBLIC)
        ).all()
    )
    ranks = _legacy_ranks(all_public, collect_metrics(db, [item.id for item in all_public]))
    following = _following_ids(db, viewer)
    member_tree_id = _viewer_member_tree(viewer)
    card = _card(
        tree,
        metrics,
        viewer=viewer,
        following=following,
        member_tree_id=member_tree_id,
        legacy_rank=ranks.get(tree.id, 0),
    )

    gen_groups: dict[int, list[FamilyNode]] = {}
    for node in nodes:
        gen_groups.setdefault(node.generation, []).append(node)
    breakdown = [
        GenerationSlice(
            generation=generation,
            label=generation_label(generation),
            count=len(items),
            names=[item.full_name for item in items[:5]],
        )
        for generation, items in sorted(gen_groups.items())
    ]

    branch_nodes = [node for node in nodes if node.generation == 1]
    children_counts: dict[int, int] = {}
    for node in nodes:
        if node.parent_node_id:
            children_counts[node.parent_node_id] = children_counts.get(node.parent_node_id, 0) + 1
    branches = [
        BranchSummary(
            id=node.id,
            name=node.full_name,
            spouse_name=node.spouse_name,
            children_count=children_counts.get(node.id, 0),
        )
        for node in branch_nodes
    ]

    stories = list(
        db.scalars(
            select(FamilyPost)
            .where(
                FamilyPost.tree_id == tree.id,
                FamilyPost.visibility == PostVisibility.PUBLIC,
            )
            .options(
                joinedload(FamilyPost.author),
                joinedload(FamilyPost.branch_node),
                selectinload(FamilyPost.media),
            )
            .order_by(FamilyPost.created_at.desc(), FamilyPost.id.desc())
            .limit(8)
        ).all()
    )
    story_ids = [story.id for story in stories]
    reaction_counts: dict[int, int] = {}
    comment_counts: dict[int, int] = {}
    viewer_reacted: set[int] = set()
    comments_by_story: dict[int, list[StoryComment]] = {}
    if story_ids:
        for post_id, count in db.execute(
            select(StoryReaction.post_id, func.count(StoryReaction.id))
            .where(StoryReaction.post_id.in_(story_ids))
            .group_by(StoryReaction.post_id)
        ).all():
            reaction_counts[post_id] = _as_int(count)
        for post_id, count in db.execute(
            select(StoryComment.post_id, func.count(StoryComment.id))
            .where(StoryComment.post_id.in_(story_ids))
            .group_by(StoryComment.post_id)
        ).all():
            comment_counts[post_id] = _as_int(count)
        if viewer is not None:
            viewer_reacted = set(
                db.scalars(
                    select(StoryReaction.post_id).where(
                        StoryReaction.post_id.in_(story_ids),
                        StoryReaction.user_id == viewer.id,
                    )
                ).all()
            )
        comments = list(
            db.scalars(
                select(StoryComment)
                .where(StoryComment.post_id.in_(story_ids))
                .options(joinedload(StoryComment.user))
                .order_by(StoryComment.created_at.desc(), StoryComment.id.desc())
            ).all()
        )
        for comment in comments:
            bucket = comments_by_story.setdefault(comment.post_id, [])
            if len(bucket) < 3:
                bucket.append(comment)

    public_stories = [
        PublicStoryRead(
            id=story.id,
            title=story.title,
            body=story.body,
            category=story.category,
            author_name=story.author.full_name,
            author_photo_url=user_photo_url(story.author),
            branch_name=story.branch_node.full_name if story.branch_node else None,
            media=[media_read(asset) for asset in story.media],
            created_at=story.created_at,
            reactions=reaction_counts.get(story.id, 0),
            comments_count=comment_counts.get(story.id, 0),
            viewer_reacted=story.id in viewer_reacted,
            comments=[
                comment_payload(comment, viewer)
                for comment in reversed(comments_by_story.get(story.id, []))
            ],
        )
        for story in stories
    ]

    claimed_node_ids = set(
        db.scalars(
            select(User.family_node_id).where(User.family_node_id.is_not(None))
        ).all()
    )
    unclaimed = sum(1 for node in nodes if node.id not in claimed_node_ids)
    # A house with no verified keepers cannot yet receive a vouch, so the join
    # door stays closed until someone actually belongs to it.
    viewer_can_join = (
        (viewer is None or viewer.role == UserRole.EXPLORER)
        and metrics.claimed_members > 0
    )

    return FamilyProfileResponse(
        family=card,
        origin_story=tree.origin_story,
        generation_breakdown=breakdown,
        branches=branches,
        stories=public_stories,
        viewer_following=tree.id in following,
        viewer_can_join=viewer_can_join,
        viewer_is_member=member_tree_id == tree.id,
        unclaimed_lives=unclaimed,
    )


def public_tree(db: Session, slug: str):
    tree = get_public_tree(db, slug)
    if tree is None:
        return None
    nodes = list(
        db.scalars(select(FamilyNode).where(FamilyNode.tree_id == tree.id)).all()
    )
    return build_public_tree_payload(tree, nodes)


def toggle_follow(db: Session, tree: FamilyTree, user: User) -> tuple[bool, int]:
    existing = db.scalar(
        select(FamilyFollow).where(
            FamilyFollow.tree_id == tree.id, FamilyFollow.user_id == user.id
        )
    )
    if existing is None:
        db.add(FamilyFollow(tree_id=tree.id, user_id=user.id))
        following = True
    else:
        db.delete(existing)
        following = False
    db.flush()
    followers = _as_int(
        db.scalar(
            select(func.count(FamilyFollow.id)).where(FamilyFollow.tree_id == tree.id)
        )
    )
    db.commit()
    return following, followers


def _public_post(db: Session, post_id: int) -> FamilyPost | None:
    return db.scalar(
        select(FamilyPost)
        .join(FamilyTree, FamilyTree.id == FamilyPost.tree_id)
        .where(
            FamilyPost.id == post_id,
            FamilyPost.visibility == PostVisibility.PUBLIC,
            FamilyTree.visibility == FamilyVisibility.PUBLIC,
        )
        .options(joinedload(FamilyPost.author))
    )


def toggle_reaction(db: Session, post: FamilyPost, user: User) -> tuple[bool, int]:
    existing = db.scalar(
        select(StoryReaction).where(
            StoryReaction.post_id == post.id, StoryReaction.user_id == user.id
        )
    )
    if existing is None:
        db.add(StoryReaction(post_id=post.id, user_id=user.id))
        reacted = True
    else:
        db.delete(existing)
        reacted = False
    db.flush()
    reactions = _as_int(
        db.scalar(
            select(func.count(StoryReaction.id)).where(StoryReaction.post_id == post.id)
        )
    )
    db.commit()
    return reacted, reactions


def add_comment(
    db: Session,
    post: FamilyPost,
    user: User,
    body: str,
    parent_id: int | None = None,
) -> StoryCommentRead:
    if parent_id is not None:
        parent = db.get(StoryComment, parent_id)
        if parent is None or parent.post_id != post.id:
            raise ValueError("The comment you are replying to was not found.")
    comment = StoryComment(
        post_id=post.id, user_id=user.id, user=user, body=body.strip(), parent_id=parent_id
    )
    db.add(comment)
    db.flush()
    return comment_payload(comment, user)


def list_comments(
    db: Session, post: FamilyPost, viewer: User | None, limit: int = 100
) -> list[StoryCommentRead]:
    comments = list(
        db.scalars(
            select(StoryComment)
            .where(StoryComment.post_id == post.id)
            .options(joinedload(StoryComment.user), selectinload(StoryComment.reactions))
            .order_by(StoryComment.created_at.asc(), StoryComment.id.asc())
            .limit(max(1, min(limit, 200)))
        ).all()
    )
    return [comment_payload(comment, viewer) for comment in comments]


def toggle_comment_reaction(
    db: Session, comment: StoryComment, user: User
) -> tuple[bool, int]:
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
    db.flush()
    count = db.scalar(
        select(func.count(StoryCommentReaction.id)).where(
            StoryCommentReaction.comment_id == comment.id
        )
    )
    return reacted, int(count or 0)


def find_public_post(db: Session, post_id: int) -> FamilyPost | None:
    return _public_post(db, post_id)


def _unique_slug(db: Session, name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "family-house"
    candidate = base
    suffix = 2
    while db.scalar(select(FamilyTree.id).where(FamilyTree.slug == candidate)) is not None:
        candidate = f"{base[:55]}-{suffix}"
        suffix += 1
    return candidate


def _ancestor_name(above: int) -> str:
    """Placeholder name for an ancestor N generations above the founder."""
    if above <= 1:
        return "Parent"
    return ("Great-" * (above - 2)) + "Grandparent"


def create_house(
    db: Session, user: User, payload: FamilyCreateRequest
) -> FamilyTree:
    if user.role != UserRole.EXPLORER or user.family_node_id is not None:
        raise ValueError("Only explorer accounts can found a new family house.")
    duplicate = db.scalar(
        select(FamilyTree.id).where(func.lower(FamilyTree.name) == payload.name.lower())
    )
    if duplicate is not None:
        raise ValueError("A family house with this name already exists.")
    theme = payload.cover_theme if payload.cover_theme in COVER_THEMES else "ochre"
    tree = FamilyTree(
        name=payload.name,
        slug=_unique_slug(db, payload.name),
        description=(
            payload.origin_story[:280] if payload.origin_story else None
        ),
        hometown=payload.hometown,
        founded_year=payload.founded_year,
        motto=payload.motto,
        origin_story=payload.origin_story,
        visibility=FamilyVisibility.PUBLIC,
        cover_theme=theme,
        is_featured=False,
    )
    db.add(tree)
    db.flush()

    generation = max(0, min(payload.generation, 8))
    birth_order = max(1, payload.birth_order)

    # Placeholder ancestors above the founder (when not starting as the root).
    parent_node: FamilyNode | None = None
    for gen in range(generation):
        name = (
            payload.parent_name
            if (gen == generation - 1 and payload.parent_name)
            else _ancestor_name(generation - gen)
        )
        ancestor = FamilyNode(
            tree_id=tree.id,
            full_name=name,
            gender="other",
            generation=gen,
            birth_order=1,
            parent_node_id=parent_node.id if parent_node else None,
            notes="Ancestor place — waiting to be claimed.",
        )
        db.add(ancestor)
        db.flush()
        parent_node = ancestor

    root = FamilyNode(
        tree_id=tree.id,
        full_name=payload.root_name or user.full_name,
        gender="other",
        generation=generation,
        birth_order=birth_order,
        parent_node_id=parent_node.id if parent_node else None,
        notes="Founder of this heritage house.",
    )
    db.add(root)
    db.flush()
    if payload.partner_name:
        partner = FamilyNode(
            tree_id=tree.id,
            full_name=payload.partner_name,
            gender="other",
            generation=generation,
            birth_order=1,
            spouse_node_id=root.id,
            notes="Co-founder of this heritage house.",
        )
        db.add(partner)
        db.flush()
        root.spouse_node_id = partner.id
        root.spouse_name = partner.full_name
        partner.spouse_name = root.full_name

    user.role = UserRole.TREE_ADMIN
    user.status = UserStatus.ACTIVE
    user.is_verified = True
    user.family_node_id = root.id

    pending = db.scalar(
        select(VouchRequest).where(
            VouchRequest.claimant_user_id == user.id,
            VouchRequest.status == VouchStatus.PENDING,
        )
    )
    if pending is not None:
        pending.status = VouchStatus.REJECTED
        pending.decided_at = utcnow()

    welcome = FamilyPost(
        tree_id=tree.id,
        author_user_id=user.id,
        author=user,
        category=PostCategory.UPDATE,
        visibility=PostVisibility.PUBLIC,
        title=f"{tree.name} enters the Heritage Atlas",
        body=(
            "A new family story begins here. This house was founded on KinFolk "
            "with a simple belief: every name deserves a keeper, every branch "
            "deserves a memory, and every generation deserves to be met."
        ),
    )
    db.add(welcome)
    db.commit()
    db.refresh(tree)
    return tree
