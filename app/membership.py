"""House membership helpers shared by auth, routers, presenters and services."""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    FamilyMembership,
    FamilyNode,
    FamilyTree,
    User,
    UserRole,
    UserStatus,
)
from app.timeutils import utcnow

HOUSE_HEADER = "X-House"
MEMBER_ROLES = {UserRole.TREE_ADMIN, UserRole.MEMBER}


@dataclass
class HouseContext:
    """The active house selected for a request."""

    user: User
    membership: FamilyMembership
    tree: FamilyTree

    @property
    def role(self) -> UserRole:
        return self.membership.role

    @property
    def node_id(self) -> int:
        return self.membership.node_id

    @property
    def is_admin(self) -> bool:
        return self.membership.role == UserRole.TREE_ADMIN

    @property
    def access_branch_id(self) -> int | None:
        return self.membership.access_branch_id

    @property
    def has_full_house_access(self) -> bool:
        return self.is_admin or self.membership.access_branch_id is None


def load_user_memberships(
    db: Session, user: User, *, include_nodes: bool = False
) -> list[FamilyMembership]:
    options = [
        joinedload(FamilyMembership.tree),
        joinedload(FamilyMembership.access_branch),
    ]
    if include_nodes:
        options.append(joinedload(FamilyMembership.node))
    return list(
        db.scalars(
            select(FamilyMembership)
            .where(FamilyMembership.user_id == user.id)
            .options(*options)
            .order_by(FamilyMembership.joined_at, FamilyMembership.id)
        ).all()
    )


def resolve_active_membership(
    db: Session,
    user: User,
    house_slug: str | None = None,
    *,
    required: bool = True,
) -> FamilyMembership | None:
    """Resolve the member's active house from ``X-House`` or their primary one."""

    memberships = load_user_memberships(db, user)
    slug = (house_slug or "").strip().lower()
    if slug:
        for membership in memberships:
            if membership.tree is not None and membership.tree.slug.lower() == slug:
                return membership
        if required:
            raise HTTPException(
                status_code=403,
                detail="You are not a member of that family house.",
            )
        return None
    if not memberships:
        if required:
            raise HTTPException(
                status_code=403,
                detail="Your account is not linked to a family house.",
            )
        return None
    primary = next(
        (item for item in memberships if item.node_id == user.family_node_id), None
    )
    return primary or memberships[0]


def resolve_house_context(
    db: Session, user: User, house_slug: str | None = None
) -> HouseContext:
    membership = resolve_active_membership(db, user, house_slug, required=True)
    assert membership is not None
    if membership.tree is None:
        raise HTTPException(status_code=404, detail="Family tree not found.")
    return HouseContext(user=user, membership=membership, tree=membership.tree)


def membership_for_tree(user: User | None, tree_id: int) -> FamilyMembership | None:
    if user is None:
        return None
    return next((item for item in user.memberships if item.tree_id == tree_id), None)


def membership_for_node(user: User | None, node: FamilyNode) -> FamilyMembership | None:
    return membership_for_tree(user, node.tree_id)


def require_tree_membership(user: User, tree_id: int) -> FamilyMembership:
    membership = membership_for_tree(user, tree_id)
    if membership is None:
        raise HTTPException(
            status_code=404,
            detail="Family member not found.",
        )
    return membership


def user_tree_ids(user: User | None) -> set[int]:
    if user is None:
        return set()
    return {item.tree_id for item in user.memberships}


def node_for_tree(user: User | None, tree_id: int) -> FamilyNode | None:
    membership = membership_for_tree(user, tree_id)
    if membership is None:
        return None
    return membership.node


def claim_membership(node: FamilyNode) -> FamilyMembership | None:
    return node.claim_membership


def claimant_for_node(node: FamilyNode) -> User | None:
    membership = node.claim_membership
    return membership.user if membership is not None else None


def node_is_claimed(node: FamilyNode) -> bool:
    return node.claim_membership is not None


def sync_name_to_membership_nodes(db: Session, user: User, new_name: str) -> None:
    """Keep every claimed place across all houses aligned with the account name."""

    nodes = list(
        db.scalars(
            select(FamilyNode)
            .join(FamilyMembership, FamilyMembership.node_id == FamilyNode.id)
            .where(FamilyMembership.user_id == user.id)
        ).all()
    )
    for node in nodes:
        node.full_name = new_name


def add_membership(
    db: Session,
    user: User,
    node: FamilyNode,
    role: UserRole = UserRole.MEMBER,
    *,
    tree: FamilyTree | None = None,
    access_branch_id: int | None = None,
) -> FamilyMembership:
    """Create a house membership and sync legacy primary fields if needed."""

    membership = FamilyMembership(
        user=user,
        node=node,
        tree=tree or node.tree,
        tree_id=node.tree_id,
        node_id=node.id,
        role=role,
        access_branch_id=access_branch_id,
        joined_at=utcnow(),
    )
    db.add(membership)
    db.flush()
    if user.family_node_id is None:
        # First house membership: populate the legacy primary fields.
        user.family_node_id = node.id
        user.family_node = node
        user.role = role
        user.status = UserStatus.ACTIVE
        user.is_verified = True
    elif user.status == UserStatus.PENDING_VOUCH:
        # A pending applicant who was also invited directly becomes active.
        user.status = UserStatus.ACTIVE
        user.is_verified = True
        user.role = role
        user.family_node_id = node.id
        user.family_node = node
    db.flush()
    return membership
