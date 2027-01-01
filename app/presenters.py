"""Serialization/presentation helpers shared by routers.

Keeping response shaping here prevents route handlers from drifting apart and
guarantees that permission flags and privacy filters are applied consistently.
"""

from __future__ import annotations

import json
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app import kinship
from app.graph import (
    branch_of,
    can_add_child,
    can_invite_node,
    can_manage_node,
    descendant_ids,
    is_branch_relative,
    node_index,
    ordered_nodes,
    relationship_path,
    roots,
)
from app.media_service import media_read, signed_media_url
from app.membership import (
    claimant_for_node,
    membership_for_tree,
    node_for_tree,
    node_is_claimed,
)
from app.models import (
    AuditLog,
    FamilyMembership,
    FamilyNode,
    FamilyPost,
    FamilyTree,
    FamilyVisibility,
    InviteToken,
    PostVisibility,
    User,
    UserRole,
    VouchRequest,
    VouchStatus,
)
from app.schemas import MembershipRead, StoryCommentRead
from app.schemas import (
    ApprovalSummary,
    AuditLogRead,
    BranchActivity,
    BranchGroup,
    InviteCreated,
    InviteRead,
    LobbyStatusResponse,
    NodeBrief,
    NodeDetailResponse,
    PathStep,
    PostRead,
    PublicBranchGroup,
    PublicInvite,
    PublicNode,
    PublicTreePayload,
    RelativeRef,
    StoryNode,
    TreeNode,
    TreePayload,
    TreeStats,
    UserProfile,
    VouchRequestRead,
)
from app.timeutils import as_utc, utcnow


# ---------------------------------------------------------------------------
# People
# ---------------------------------------------------------------------------
def _photo_urls(node: FamilyNode) -> tuple[str | None, str | None]:
    asset = node.profile_photo
    if asset is None:
        return None, None
    return signed_media_url(asset, "full"), signed_media_url(asset, "thumb")


def _tree_photo_urls(tree: FamilyTree) -> tuple[str | None, str | None]:
    asset = tree.profile_photo
    if asset is None:
        return None, None
    return signed_media_url(asset, "full"), signed_media_url(asset, "thumb")


def user_photo_url(user: User | None, tree_id: int | None = None) -> str | None:
    """Thumbnail profile photo for a user's place in the relevant house."""
    if user is None:
        return None
    node = (
        node_for_tree(user, tree_id)
        if tree_id is not None
        else user.family_node
    )
    if node is None:
        node = user.family_node
    if node is not None and node.profile_photo is not None:
        return signed_media_url(node.profile_photo, "thumb")
    return None


def comment_payload(
    comment: StoryComment, viewer: User | None, tree_id: int | None = None
) -> StoryCommentRead:
    """Shape one comment (with author photo + reaction state) for the API."""
    author = comment.user
    photo = user_photo_url(author, tree_id)
    reactions = len(comment.reactions)
    reacted = bool(viewer and any(r.user_id == viewer.id for r in comment.reactions))
    return StoryCommentRead(
        id=comment.id,
        author_id=comment.user_id,
        author_name=author.full_name if author else "KinFolk",
        author_photo_url=photo,
        body=comment.body,
        created_at=comment.created_at,
        parent_id=comment.parent_id,
        reactions=reactions,
        viewer_reacted=reacted,
    )


def node_brief(node: FamilyNode) -> NodeBrief:
    photo_url, photo_thumb_url = _photo_urls(node)
    return NodeBrief(
        id=node.id,
        full_name=node.full_name,
        gender=node.gender,
        generation=node.generation,
        birth_order=node.birth_order,
        seniority_rank=node.seniority_rank,
        spouse_name=node.spouse_name,
        birth_year=node.birth_year,
        death_year=node.death_year,
        photo_url=photo_url,
        photo_thumb_url=photo_thumb_url,
    )


def user_profile(user: User, db: Session | None = None) -> UserProfile:
    if db is not None:
        memberships = list(
            db.scalars(
                select(FamilyMembership)
                .where(FamilyMembership.user_id == user.id)
                .options(
                    joinedload(FamilyMembership.tree),
                    joinedload(FamilyMembership.node),
                )
                .order_by(FamilyMembership.joined_at, FamilyMembership.id)
            ).all()
        )
    else:
        memberships = list(user.memberships)
    membership_reads: list[MembershipRead] = []
    for item in memberships:
        if item.tree is None:
            continue
        membership_reads.append(
            MembershipRead(
                tree_id=item.tree_id,
                tree_slug=item.tree.slug,
                tree_name=item.tree.name,
                tree_visibility=item.tree.visibility,
                cover_theme=item.tree.cover_theme,
                role=item.role,
                node=node_brief(item.node) if item.node is not None else None,
                joined_at=item.joined_at,
            )
        )
    return UserProfile(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        status=user.status,
        is_verified=user.is_verified,
        is_admin=user.role == UserRole.TREE_ADMIN,
        is_explorer=user.role == UserRole.EXPLORER,
        is_platform_admin=bool(getattr(user, "is_platform_admin", False)),
        family_node_id=user.family_node_id,
        node=node_brief(user.family_node) if user.family_node else None,
        memberships=membership_reads,
        hometown=user.hometown,
        bio=user.bio,
        created_at=user.created_at,
    )


def _claimed_user(node: FamilyNode) -> User | None:
    return claimant_for_node(node)


def _node_payload(
    node: FamilyNode,
    membership: FamilyMembership | None,
    invitable_ids: set[int],
    index: dict[int, FamilyNode],
    relationship: str | None = None,
) -> TreeNode:
    claimant = _claimed_user(node)
    branch = branch_of(node, index)
    photo_url, photo_thumb_url = _photo_urls(node)
    return TreeNode(
        id=node.id,
        tree_id=node.tree_id,
        full_name=node.full_name,
        gender=node.gender,
        generation=node.generation,
        birth_order=node.birth_order,
        seniority_rank=node.seniority_rank,
        seniority_label=str(node.seniority_rank) if node.seniority_rank else None,
        is_twin=node.is_twin,
        twin_group=node.twin_group,
        spouse_name=node.spouse_name,
        spouse_node_id=node.spouse_node_id,
        parent_node_id=node.parent_node_id,
        other_parent_node_id=node.other_parent_node_id,
        managed_by_parent_id=node.managed_by_parent_id,
        notes=node.notes,
        birth_year=node.birth_year,
        death_year=node.death_year,
        life_story=node.life_story,
        photo_url=photo_url,
        photo_thumb_url=photo_thumb_url,
        claimed=claimant is not None,
        member_name=claimant.full_name if claimant else None,
        is_you=bool(membership is not None and membership.node_id == node.id),
        branch_id=branch.id if branch else None,
        relationship=relationship,
        can_manage=can_manage_node(membership, node),
        can_invite=claimant is None and node.id in invitable_ids,
        can_add_child=can_add_child(membership, node),
    )


def _public_node_payload(node: FamilyNode) -> PublicNode:
    photo_url, photo_thumb_url = _photo_urls(node)
    return PublicNode(
        id=node.id,
        full_name=node.full_name,
        gender=node.gender,
        generation=node.generation,
        birth_order=node.birth_order,
        seniority_rank=node.seniority_rank,
        seniority_label=str(node.seniority_rank) if node.seniority_rank else None,
        is_twin=node.is_twin,
        twin_group=node.twin_group,
        spouse_name=node.spouse_name,
        parent_node_id=node.parent_node_id,
        birth_year=node.birth_year,
        death_year=node.death_year,
        photo_url=photo_url,
        photo_thumb_url=photo_thumb_url,
        claimed=node_is_claimed(node),
    )


def _stats(nodes: list[FamilyNode]) -> TreeStats:
    claimed = sum(1 for node in nodes if node_is_claimed(node))
    generations = (max((node.generation for node in nodes), default=0) + 1) if nodes else 0
    return TreeStats(
        total_nodes=len(nodes),
        claimed_nodes=claimed,
        unclaimed_nodes=len(nodes) - claimed,
        generations=generations,
        branches=sum(1 for node in nodes if node.generation == 1),
    )


def _branch_activity(db: Session, tree_id: int, nodes: list[FamilyNode]) -> list[BranchActivity]:
    """Branches that currently carry at least one family post, oldest-first."""

    known_branches = {node.id for node in nodes if node.generation == 1}
    rows = db.execute(
        select(
            FamilyPost.branch_node_id,
            func.count(FamilyPost.id),
            func.max(FamilyPost.created_at),
        )
        .where(
            FamilyPost.tree_id == tree_id,
            FamilyPost.branch_node_id.is_not(None),
        )
        .group_by(FamilyPost.branch_node_id)
    ).all()
    activity = [
        BranchActivity(
            branch_id=int(branch_id),
            post_count=int(count),
            latest_post_at=latest,
        )
        for branch_id, count, latest in rows
        if int(branch_id) in known_branches
    ]
    activity.sort(key=lambda item: item.branch_id)
    return activity


STORY_RECENT_DAYS = 7


def _story_nodes(db: Session | None, tree_id: int) -> list[StoryNode]:
    """Nodes whose member posted recently — these light a story ring on the lineage."""
    if db is None:
        return []
    rows = db.execute(
        select(
            FamilyMembership.node_id,
            func.count(FamilyPost.id),
            func.max(FamilyPost.created_at),
        )
        .join(
            FamilyPost,
            FamilyPost.author_user_id == FamilyMembership.user_id,
        )
        .where(
            FamilyMembership.tree_id == tree_id,
            FamilyPost.tree_id == tree_id,
        )
        .group_by(FamilyMembership.node_id)
    ).all()
    cutoff = utcnow() - timedelta(days=STORY_RECENT_DAYS)
    result: list[StoryNode] = []
    for node_id, count, latest in rows:
        if latest is None or as_utc(latest) < cutoff:
            continue
        result.append(
            StoryNode(node_id=int(node_id), post_count=int(count), latest_post_at=latest)
        )
    return result


def build_tree_payload(
    tree: FamilyTree,
    nodes: list[FamilyNode],
    viewer: User,
    db: Session | None = None,
    membership: FamilyMembership | None = None,
) -> TreePayload:
    index = node_index(nodes)
    photo_url, photo_thumb_url = _tree_photo_urls(tree)
    membership = membership or membership_for_tree(viewer, tree.id)
    viewer_node = index.get(membership.node_id) if membership is not None else None
    relationships = (
        {node.id: kinship.relationship_to(viewer_node, node, nodes) for node in nodes}
        if viewer_node is not None
        else {}
    )
    invitable_ids: set[int]
    if membership is not None and membership.role == UserRole.TREE_ADMIN:
        invitable_ids = {node.id for node in nodes}
    elif membership is not None:
        invitable_ids = descendant_ids(nodes, membership.node_id)
    else:
        invitable_ids = set()

    payloads = {
        node.id: _node_payload(
            node, membership, invitable_ids, index, relationships.get(node.id)
        )
        for node in nodes
    }
    root_payloads = [payloads[node.id] for node in roots(nodes)]
    branch_groups: list[BranchGroup] = []
    for branch in sorted(
        [node for node in nodes if node.generation == 1],
        key=lambda n: (n.birth_order, n.full_name.casefold()),
    ):
        children = sorted(
            [node for node in nodes if node.parent_node_id == branch.id],
            key=lambda n: (
                n.seniority_rank if n.seniority_rank is not None else 10_000,
                n.birth_order,
            ),
        )
        branch_groups.append(
            BranchGroup(
                node=payloads[branch.id],
                children=[payloads[child.id] for child in children],
            )
        )

    twins: dict[str, list[int]] = {}
    for node in nodes:
        if node.twin_group:
            twins.setdefault(node.twin_group, []).append(node.id)
    for ids in twins.values():
        ids.sort(key=lambda node_id: index[node_id].birth_order)

    return TreePayload(
        tree_id=tree.id,
        name=tree.name,
        slug=tree.slug,
        description=tree.description,
        hometown=tree.hometown,
        founded_year=tree.founded_year,
        motto=tree.motto,
        origin_story=tree.origin_story,
        visibility=tree.visibility,
        cover_theme=tree.cover_theme,
        photo_url=photo_url,
        photo_thumb_url=photo_thumb_url,
        roots=root_payloads,
        branches=branch_groups,
        nodes=[payloads[node.id] for node in ordered_nodes(nodes)],
        twin_groups=twins,
        stats=_stats(nodes),
        active_branches=_branch_activity(db, tree.id, nodes) if db is not None else [],
        story_nodes=_story_nodes(db, tree.id),
        viewer_node_id=membership.node_id if membership is not None else None,
        viewer_role=membership.role if membership is not None else None,
        viewer_is_admin=bool(
            membership is not None and membership.role == UserRole.TREE_ADMIN
        ),
        viewer_can_manage_settings=bool(
            membership is not None and membership.role == UserRole.TREE_ADMIN
        ),
    )


def build_public_tree_payload(tree: FamilyTree, nodes: list[FamilyNode]) -> PublicTreePayload:
    payloads = {node.id: _public_node_payload(node) for node in nodes}
    root_payloads = [payloads[node.id] for node in roots(nodes)]
    branch_groups: list[PublicBranchGroup] = []
    for branch in sorted(
        [node for node in nodes if node.generation == 1],
        key=lambda n: (n.birth_order, n.full_name.casefold()),
    ):
        children = sorted(
            [node for node in nodes if node.parent_node_id == branch.id],
            key=lambda n: (
                n.seniority_rank if n.seniority_rank is not None else 10_000,
                n.birth_order,
            ),
        )
        branch_groups.append(
            PublicBranchGroup(
                node=payloads[branch.id],
                children=[payloads[child.id] for child in children],
            )
        )
    index = node_index(nodes)
    twins: dict[str, list[int]] = {}
    for node in nodes:
        if node.twin_group:
            twins.setdefault(node.twin_group, []).append(node.id)
    for ids in twins.values():
        ids.sort(key=lambda node_id: index[node_id].birth_order)

    return PublicTreePayload(
        tree_id=tree.id,
        name=tree.name,
        description=tree.description,
        roots=root_payloads,
        branches=branch_groups,
        nodes=[payloads[node.id] for node in ordered_nodes(nodes)],
        twin_groups=twins,
        stats=_stats(nodes),
    )


# ---------------------------------------------------------------------------
# Posts & audit
# ---------------------------------------------------------------------------
def post_payload(
    post: FamilyPost,
    viewer: User | None,
    membership: FamilyMembership | None = None,
) -> PostRead:
    membership = membership or membership_for_tree(viewer, post.tree_id)
    can_delete = bool(
        viewer
        and (
            post.author_user_id == viewer.id
            or (
                membership is not None
                and membership.tree_id == post.tree_id
                and membership.role == UserRole.TREE_ADMIN
            )
        )
    )
    author_membership = membership_for_tree(post.author, post.tree_id)
    author_role = (
        author_membership.role
        if author_membership is not None
        else post.author.role
    )
    visible_comments = [item for item in post.comments if not item.is_hidden]
    recent_comments = sorted(visible_comments, key=lambda item: item.created_at)[-3:]
    return PostRead(
        id=post.id,
        title=post.title,
        body=post.body,
        category=post.category,
        visibility=post.visibility,
        author_id=post.author_user_id,
        author_name=post.author.full_name,
        author_role=author_role,
        author_photo_url=user_photo_url(post.author, post.tree_id),
        branch_node_id=post.branch_node_id,
        branch_name=post.branch_node.full_name if post.branch_node else None,
        media=[media_read(asset) for asset in post.media],
        created_at=post.created_at,
        is_mine=bool(viewer and post.author_user_id == viewer.id),
        can_delete=can_delete,
        reactions=len(post.reactions),
        comments_count=len(visible_comments),
        viewer_reacted=bool(
            viewer and any(reaction.user_id == viewer.id for reaction in post.reactions)
        ),
        recent_comments=[
            comment_payload(comment, viewer, post.tree_id)
            for comment in recent_comments
        ],
    )


def audit_payload(log: AuditLog) -> AuditLogRead:
    detail: dict | None = None
    if log.detail:
        try:
            parsed = json.loads(log.detail)
            if isinstance(parsed, dict):
                detail = parsed
        except (ValueError, TypeError):
            detail = {"note": log.detail}
    return AuditLogRead(
        id=log.id,
        action=log.action,
        actor_name=log.actor.full_name if log.actor else "System",
        target_type=log.target_type,
        target_id=log.target_id,
        detail=detail,
        ip_address=log.ip_address,
        created_at=log.created_at,
    )


# ---------------------------------------------------------------------------
# Node detail (drawer)
# ---------------------------------------------------------------------------
def build_node_detail(
    db: Session,
    node: FamilyNode,
    nodes: list[FamilyNode],
    viewer: User,
    membership: FamilyMembership | None = None,
) -> NodeDetailResponse:
    index = node_index(nodes)
    membership = membership or membership_for_tree(viewer, node.tree_id)
    invitable_ids = (
        {item.id for item in nodes}
        if membership is not None and membership.role == UserRole.TREE_ADMIN
        else descendant_ids(nodes, membership.node_id) if membership is not None else set()
    )
    viewer_node = index.get(membership.node_id) if membership is not None else None
    relationships = (
        {item.id: kinship.relationship_to(viewer_node, item, nodes) for item in nodes}
        if viewer_node is not None
        else {}
    )
    payload = _node_payload(
        node, membership, invitable_ids, index, relationships.get(node.id)
    )
    branch = branch_of(node, index)

    parents: list[RelativeRef] = []
    if node.parent_node_id and node.parent_node_id in index:
        parent = index[node.parent_node_id]
        parents.append(
            RelativeRef(
                id=parent.id,
                full_name=parent.full_name,
                relation="father" if parent.gender == "male" else "mother" if parent.gender == "female" else "parent",
                gender=parent.gender,
            )
        )
    if (
        node.other_parent_node_id
        and node.other_parent_node_id in index
        and node.other_parent_node_id != node.parent_node_id
    ):
        parent = index[node.other_parent_node_id]
        parents.append(
            RelativeRef(
                id=parent.id,
                full_name=parent.full_name,
                relation="father" if parent.gender == "male" else "mother" if parent.gender == "female" else "parent",
                gender=parent.gender,
            )
        )

    spouse: RelativeRef | None = None
    if node.spouse_node_id and node.spouse_node_id in index:
        spouse_node = index[node.spouse_node_id]
        spouse = RelativeRef(
            id=spouse_node.id,
            full_name=spouse_node.full_name,
            relation="husband" if spouse_node.gender == "male" else "wife" if spouse_node.gender == "female" else "spouse",
            gender=spouse_node.gender,
        )
    elif node.spouse_name:
        spouse = RelativeRef(
            id=None,
            full_name=node.spouse_name,
            relation="spouse",
            gender=None,
        )

    children = sorted(
        [item for item in nodes if item.parent_node_id == node.id],
        key=lambda n: (
            n.seniority_rank if n.seniority_rank is not None else 10_000,
            n.birth_order,
        ),
    )
    siblings = sorted(
        [
            item
            for item in nodes
            if item.parent_node_id == node.parent_node_id
            and item.id != node.id
            and node.parent_node_id is not None
        ],
        key=lambda n: (n.birth_order, n.full_name.casefold()),
    )

    root_ids = {root.id for root in roots(nodes)}
    path = [
        PathStep(node_id=item.id, full_name=item.full_name, relation=relation)
        for item, relation in relationship_path(nodes, node, root_ids)
    ]

    recent_posts: list[FamilyPost] = []
    branch_id = branch.id if branch else None
    if branch_id:
        recent_posts = list(
            db.scalars(
                select(FamilyPost)
                .where(
                    FamilyPost.tree_id == node.tree_id,
                    FamilyPost.branch_node_id == branch_id,
                )
                .options(joinedload(FamilyPost.author))
                .order_by(FamilyPost.created_at.desc())
                .limit(3)
            ).all()
        )

    return NodeDetailResponse(
        node=payload,
        parents=parents,
        spouse=spouse,
        children=[
            RelativeRef(
                id=child.id,
                full_name=child.full_name,
                relation="son" if child.gender == "male" else "daughter" if child.gender == "female" else "child",
                gender=child.gender,
            )
            for child in children
        ],
        siblings=[
            RelativeRef(
                id=sibling.id,
                full_name=sibling.full_name,
                relation="brother" if sibling.gender == "male" else "sister" if sibling.gender == "female" else "sibling",
                gender=sibling.gender,
            )
            for sibling in siblings
        ],
        path=path,
        branch=node_brief(branch) if branch else None,
        recent_posts=[
            post_payload(post, viewer, membership) for post in recent_posts
        ],
        viewer_can_manage=can_manage_node(membership, node),
        can_add_child=can_add_child(membership, node),
    )


# ---------------------------------------------------------------------------
# Invites & vouches
# ---------------------------------------------------------------------------
def invite_status(invite: InviteToken) -> str:
    if invite.revoked_at is not None:
        return "revoked"
    if invite.used_at is not None:
        return "used"
    if as_utc(invite.expires_at) <= utcnow():
        return "expired"
    return "active"


def invite_payload(invite: InviteToken) -> InviteRead:
    return InviteRead(
        id=invite.id,
        token_prefix=invite.token_prefix,
        family_node=node_brief(invite.family_node),
        created_by_name=invite.created_by.full_name,
        challenge_question=invite.kinship_challenge_question,
        invitation_story=invite.invitation_story,
        invited_relationship=invite.invited_relationship,
        status=invite_status(invite),  # type: ignore[arg-type]
        created_at=invite.created_at,
        expires_at=invite.expires_at,
        used_at=invite.used_at,
        revoked_at=invite.revoked_at,
    )


def invite_created_payload(invite: InviteToken, raw_token: str, invite_url: str) -> InviteCreated:
    return InviteCreated(
        id=invite.id,
        token=raw_token,
        invite_url=invite_url,
        token_prefix=invite.token_prefix,
        family_node=node_brief(invite.family_node),
        expires_at=invite.expires_at,
        challenge_question=invite.kinship_challenge_question,
        invitation_story=invite.invitation_story,
        invited_relationship=invite.invited_relationship,
    )


def public_invite_payload(tree: FamilyTree, invite: InviteToken) -> PublicInvite:
    parent = invite.family_node.parent if invite.family_node else None
    return PublicInvite(
        valid=True,
        tree_name=tree.name,
        family_node=_public_node_payload(invite.family_node),
        challenge_question=invite.kinship_challenge_question,
        requires_answer=bool(invite.kinship_challenge_question),
        invitation_story=invite.invitation_story,
        invited_relationship=invite.invited_relationship,
        prepared_by_name=invite.created_by.full_name if invite.created_by else None,
        parent_name=parent.full_name if parent else None,
        expires_at=invite.expires_at,
    )


def _approval_summary(approval, tree_id: int) -> ApprovalSummary:  # type: ignore[no-untyped-def]
    voter = approval.voucher
    voter_node = node_for_tree(voter, tree_id)
    return ApprovalSummary(
        id=approval.id,
        voter_name=voter.full_name,
        voter_node=voter_node.full_name if voter_node else None,
        note=approval.note,
        created_at=approval.created_at,
    )


def vouch_request_payload(
    request: VouchRequest, viewer: User, nodes: list[FamilyNode]
) -> VouchRequestRead:
    index = node_index(nodes)
    tree_id = request.tree_id
    has_anchor = False
    for approval in request.approvals:
        voter_membership = membership_for_tree(approval.voucher, tree_id)
        voter_node = (
            index.get(voter_membership.node_id)
            if voter_membership is not None
            else None
        )
        if voter_membership is not None and (
            voter_membership.role == UserRole.TREE_ADMIN
            or is_branch_relative(voter_node, request.claimed_node, nodes)
        ):
            has_anchor = True
            break

    viewer_has_vouched = any(
        approval.voucher_user_id == viewer.id for approval in request.approvals
    )
    viewer_membership = membership_for_tree(viewer, tree_id)
    claimant_node = None
    claimant = request.claimant
    claimant_membership = membership_for_tree(claimant, tree_id)
    if (
        claimant_membership is not None
        and claimant_membership.node_id in index
    ):
        claimant_node = node_brief(index[claimant_membership.node_id])

    return VouchRequestRead(
        id=request.id,
        claimant_id=claimant.id,
        claimant_name=claimant.full_name,
        claimant_email=claimant.email,
        claimant_node=claimant_node,
        claimed_node=node_brief(request.claimed_node),
        relationship_note=request.relationship_note,
        status=request.status,
        approvals_required=2,
        approvals_count=len(request.approvals),
        approvals=[
            _approval_summary(approval, tree_id) for approval in request.approvals
        ],
        has_anchor_vouch=has_anchor,
        viewer_has_vouched=viewer_has_vouched,
        can_vouch=(
            request.status == VouchStatus.PENDING
            and claimant.id != viewer.id
            and not viewer_has_vouched
            and viewer_membership is not None
        ),
        created_at=request.created_at,
        decided_at=request.decided_at,
    )


def lobby_status_payload(
    user: User, request: VouchRequest | None
) -> LobbyStatusResponse:
    if user.status.value == "rejected":
        return LobbyStatusResponse(
            status="rejected",
            message="Your request was not approved by the family gatekeepers.",
        )
    # An active member of one house can have a pending join request for another.
    if request is None or request.status != VouchStatus.PENDING:
        if user.status.value == "active":
            return LobbyStatusResponse(
                status="active",
                message="Your place in the family is confirmed. Welcome home.",
            )
    if request is None:
        return LobbyStatusResponse(
            status="none",
            message="You are signed in, but no lobby request is attached to this account.",
        )
    approvals = request.approvals
    remaining = max(0, 2 - len(approvals))
    message = (
        "Your request has been approved. Welcome to the family."
        if request.status == VouchStatus.APPROVED
        and user.status.value == "active"
        else (
            f"Waiting for {remaining} family vouch{'es' if remaining != 1 else ''}. "
            "A relative and a gatekeeper review every applicant."
            if remaining
            else "Your approvals are recorded. A branch relative or tree admin must anchor the final vouch."
        )
    )
    return LobbyStatusResponse(
        status="pending_vouch",
        request_id=request.id,
        claimed_node=node_brief(request.claimed_node),
        submitted_at=request.created_at,
        approvals_required=2,
        approvals_count=len(approvals),
        approvals=[
            _approval_summary(approval, request.tree_id) for approval in approvals
        ],
        message=message,
    )


