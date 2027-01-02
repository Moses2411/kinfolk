"""SQLAlchemy ORM models for the family graph, membership and audit trail."""

from __future__ import annotations

import enum
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.timeutils import utcnow


class UserRole(str, enum.Enum):
    TREE_ADMIN = "tree_admin"
    MEMBER = "member"
    PENDING_VOUCH = "pending_vouch"
    EXPLORER = "explorer"


class UserStatus(str, enum.Enum):
    PENDING_VOUCH = "pending_vouch"
    ACTIVE = "active"
    REJECTED = "rejected"
    DISABLED = "disabled"


class VouchStatus(str, enum.Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class PostCategory(str, enum.Enum):
    UPDATE = "update"
    MILESTONE = "milestone"
    BIRTHDAY = "birthday"
    MEMORY = "memory"


class FamilyVisibility(str, enum.Enum):
    PRIVATE = "private"
    PUBLIC = "public"


class PostVisibility(str, enum.Enum):
    PRIVATE = "private"
    PUBLIC = "public"


def enum_type(enum_cls: type[enum.Enum], length: int = 32) -> SAEnum:
    """Store enum *values* (not Python member names) in a portable VARCHAR."""

    return SAEnum(
        enum_cls,
        values_callable=lambda members: [member.value for member in members],
        native_enum=False,
        length=length,
        validate_strings=True,
    )


class FamilyTree(Base):
    __tablename__ = "family_trees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Public heritage-house identity -----------------------------------
    hometown: Mapped[str | None] = mapped_column(String(160), nullable=True)
    founded_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    motto: Mapped[str | None] = mapped_column(String(180), nullable=True)
    origin_story: Mapped[str | None] = mapped_column(Text, nullable=True)
    visibility: Mapped[FamilyVisibility] = mapped_column(
        enum_type(FamilyVisibility), default=FamilyVisibility.PRIVATE, nullable=False
    )
    cover_theme: Mapped[str] = mapped_column(String(24), default="ochre", nullable=False)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    nodes: Mapped[list[FamilyNode]] = relationship(
        back_populates="tree", cascade="all, delete-orphan"
    )
    posts: Mapped[list[FamilyPost]] = relationship(
        back_populates="tree", cascade="all, delete-orphan"
    )
    stories: Mapped[list[FamilyStory]] = relationship(
        back_populates="tree", cascade="all, delete-orphan"
    )
    followers: Mapped[list[FamilyFollow]] = relationship(
        back_populates="tree", cascade="all, delete-orphan"
    )
    profile_photo: Mapped[MediaAsset | None] = relationship(
        "MediaAsset",
        primaryjoin="and_(MediaAsset.tree_id == FamilyTree.id, MediaAsset.purpose == 'tree')",
        foreign_keys="MediaAsset.tree_id",
        uselist=False,
        lazy="joined",
        passive_deletes=True,
    )


class FamilyNode(Base):
    __tablename__ = "family_nodes"
    __table_args__ = (
        CheckConstraint("generation >= 0", name="ck_family_nodes_generation"),
        CheckConstraint("birth_order >= 1", name="ck_family_nodes_birth_order"),
        Index("ix_family_nodes_tree_generation", "tree_id", "generation"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    gender: Mapped[str | None] = mapped_column(String(16), nullable=True)

    # Generation 0 = Joseph & Veronica, 1 = their children, 2 = grandchildren.
    generation: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    birth_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    # Global grandchild seniority: #1 … #9. Twins intentionally share a rank.
    seniority_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_twin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    twin_group: Mapped[str | None] = mapped_column(String(48), nullable=True)

    # Spouses are either another node (Joseph ↔ Veronica) or a label
    # (Emmanuel, James, Davies, Femi) when they married into the family.
    spouse_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True
    )
    spouse_name: Mapped[str | None] = mapped_column(String(120), nullable=True)

    # The bloodline parent (and optional second parent node).
    parent_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    other_parent_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True
    )
    # Household management link used for minor children.
    managed_by_parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    birth_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    death_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    life_story: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    tree: Mapped[FamilyTree] = relationship(back_populates="nodes")
    parent: Mapped[FamilyNode | None] = relationship(
        remote_side="FamilyNode.id",
        foreign_keys=[parent_node_id],
        back_populates="children",
    )
    children: Mapped[list[FamilyNode]] = relationship(
        foreign_keys=[parent_node_id],
        back_populates="parent",
        order_by="FamilyNode.birth_order",
    )
    other_parent: Mapped[FamilyNode | None] = relationship(
        remote_side="FamilyNode.id", foreign_keys=[other_parent_node_id]
    )
    spouse: Mapped[FamilyNode | None] = relationship(
        remote_side="FamilyNode.id", foreign_keys=[spouse_node_id]
    )
    managed_by: Mapped[FamilyNode | None] = relationship(
        remote_side="FamilyNode.id", foreign_keys=[managed_by_parent_id]
    )
    claimed_by_user: Mapped[User | None] = relationship(
        back_populates="family_node",
        foreign_keys="User.family_node_id",
        uselist=False,
        lazy="selectin",
    )
    # Multi-house membership is the source of truth for who owns this place.
    claim_membership: Mapped[FamilyMembership | None] = relationship(
        back_populates="node",
        foreign_keys="FamilyMembership.node_id",
        uselist=False,
        lazy="selectin",
        cascade="all, delete",
    )
    profile_photo: Mapped[MediaAsset | None] = relationship(
        "MediaAsset",
        primaryjoin="and_(MediaAsset.node_id == FamilyNode.id, MediaAsset.purpose == 'profile')",
        foreign_keys="MediaAsset.node_id",
        uselist=False,
        lazy="joined",
        passive_deletes=True,
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(
        enum_type(UserRole), default=UserRole.PENDING_VOUCH, nullable=False
    )
    status: Mapped[UserStatus] = mapped_column(
        enum_type(UserStatus), default=UserStatus.PENDING_VOUCH, nullable=False
    )
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Platform-level moderator (reviews public content reports). Independent of
    # tree_admin, which is scoped to a single family house.
    is_platform_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Incremented whenever credentials change; embedded in JWTs as "ver" and
    # compared on every request so old sessions are revoked immediately.
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    hometown: Mapped[str | None] = mapped_column(String(160), nullable=True)
    bio: Mapped[str | None] = mapped_column(Text, nullable=True)
    family_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), unique=True, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    family_node: Mapped[FamilyNode | None] = relationship(
        back_populates="claimed_by_user", foreign_keys=[family_node_id], lazy="joined"
    )
    memberships: Mapped[list[FamilyMembership]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
        order_by="FamilyMembership.joined_at",
        lazy="selectin",
    )
    posts: Mapped[list[FamilyPost]] = relationship(back_populates="author")
    vouch_requests: Mapped[list[VouchRequest]] = relationship(
        back_populates="claimant",
        foreign_keys="VouchRequest.claimant_user_id",
        cascade="all, delete-orphan",
    )
    vouch_approvals: Mapped[list[VouchApproval]] = relationship(back_populates="voucher")
    follows: Mapped[list[FamilyFollow]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    story_reactions: Mapped[list[StoryReaction]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    story_comments: Mapped[list[StoryComment]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    comment_reactions: Mapped[list[StoryCommentReaction]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    media_assets: Mapped[list[MediaAsset]] = relationship(
        back_populates="uploader", cascade="all, delete-orphan"
    )


class FamilyMembership(Base):
    """One account's place inside one family house.

    A person may belong to several houses (for example their father's and
    mother's bloodlines), each with its own house-scoped role and claimed node.
    The legacy ``User.family_node_id`` / ``User.role`` columns remain synced to
    the member's primary house for backward compatibility.
    """

    __tablename__ = "family_memberships"
    __table_args__ = (
        UniqueConstraint("user_id", "tree_id", name="uq_family_memberships_user_tree"),
        Index("ix_family_memberships_tree", "tree_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False
    )
    node_id: Mapped[int] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    role: Mapped[UserRole] = mapped_column(
        enum_type(UserRole), default=UserRole.MEMBER, nullable=False
    )
    # Branch-scoped memberships (for example public Explore join requests) see
    # only this anchor node and its descendants. None means full-house access.
    access_branch_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    user: Mapped[User] = relationship(back_populates="memberships", lazy="joined")
    tree: Mapped[FamilyTree] = relationship(lazy="joined")
    node: Mapped[FamilyNode] = relationship(
        back_populates="claim_membership", foreign_keys=[node_id]
    )
    access_branch: Mapped[FamilyNode | None] = relationship(
        foreign_keys=[access_branch_id], lazy="joined"
    )


class InviteToken(Base):
    """A single-use, node-bound invitation.

    Only a SHA-256 digest of the bearer token is persisted; the raw token is
    shown once when it is created.
    """

    __tablename__ = "invite_tokens"
    __table_args__ = (Index("ix_invite_tokens_tree_node", "tree_id", "family_node_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False
    )
    family_node_id: Mapped[int] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="RESTRICT"), nullable=False
    )
    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    token_prefix: Mapped[str] = mapped_column(String(12), nullable=False)

    kinship_challenge_question: Mapped[str | None] = mapped_column(String(255), nullable=True)
    kinship_challenge_answer_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    invitation_story: Mapped[str | None] = mapped_column(Text, nullable=True)
    invited_relationship: Mapped[str | None] = mapped_column(String(180), nullable=True)

    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    family_node: Mapped[FamilyNode] = relationship(foreign_keys=[family_node_id], lazy="joined")
    created_by: Mapped[User] = relationship(foreign_keys=[created_by_user_id], lazy="joined")
    used_by: Mapped[User | None] = relationship(foreign_keys=[used_by_user_id])


class PasswordResetToken(Base):
    """A single-use, expiring password reset token (only its digest is stored)."""

    __tablename__ = "password_reset_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship(lazy="joined")


class VouchRequest(Base):
    __tablename__ = "vouch_requests"
    __table_args__ = (
        UniqueConstraint(
            "tree_id", "claimant_user_id", name="uq_vouch_requests_tree_claimant"
        ),
        Index("ix_vouch_requests_status", "tree_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False
    )
    claimant_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    claimed_node_id: Mapped[int] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="RESTRICT"), nullable=False
    )
    relationship_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[VouchStatus] = mapped_column(
        enum_type(VouchStatus), default=VouchStatus.PENDING, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decided_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    claimant: Mapped[User] = relationship(
        back_populates="vouch_requests", foreign_keys=[claimant_user_id], lazy="joined"
    )
    claimed_node: Mapped[FamilyNode] = relationship(foreign_keys=[claimed_node_id], lazy="joined")
    decided_by: Mapped[User | None] = relationship(foreign_keys=[decided_by_user_id])
    approvals: Mapped[list[VouchApproval]] = relationship(
        back_populates="request",
        cascade="all, delete-orphan",
        order_by="VouchApproval.created_at",
    )


class VouchApproval(Base):
    __tablename__ = "vouch_approvals"
    __table_args__ = (
        UniqueConstraint("request_id", "voucher_user_id", name="uq_vouch_approvals_request_voucher"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    request_id: Mapped[int] = mapped_column(
        ForeignKey("vouch_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    voucher_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    request: Mapped[VouchRequest] = relationship(back_populates="approvals")
    voucher: Mapped[User] = relationship(back_populates="vouch_approvals", lazy="joined")


class FamilyPost(Base):
    __tablename__ = "family_posts"
    __table_args__ = (Index("ix_family_posts_tree_created", "tree_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False
    )
    author_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="SET NULL"), nullable=True, index=True
    )
    category: Mapped[PostCategory] = mapped_column(
        enum_type(PostCategory), default=PostCategory.UPDATE, nullable=False
    )
    visibility: Mapped[PostVisibility] = mapped_column(
        enum_type(PostVisibility), default=PostVisibility.PRIVATE, nullable=False
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    tree: Mapped[FamilyTree] = relationship(back_populates="posts")
    author: Mapped[User] = relationship(back_populates="posts", lazy="joined")
    branch_node: Mapped[FamilyNode | None] = relationship(foreign_keys=[branch_node_id], lazy="joined")
    reactions: Mapped[list[StoryReaction]] = relationship(
        back_populates="post", cascade="all, delete-orphan"
    )
    comments: Mapped[list[StoryComment]] = relationship(
        back_populates="post", cascade="all, delete-orphan"
    )
    media: Mapped[list[MediaAsset]] = relationship(
        back_populates="post",
        cascade="all, delete-orphan",
        order_by="MediaAsset.id",
    )


class FamilyFollow(Base):
    __tablename__ = "family_follows"
    __table_args__ = (UniqueConstraint("tree_id", "user_id", name="uq_family_follows_tree_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    tree: Mapped[FamilyTree] = relationship(back_populates="followers")
    user: Mapped[User] = relationship(back_populates="follows")


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    uploader_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    post_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_posts.id", ondelete="CASCADE"), nullable=True, index=True
    )
    node_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_nodes.id", ondelete="CASCADE"), nullable=True, index=True
    )
    tree_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=True, index=True
    )
    purpose: Mapped[str] = mapped_column(String(16), default="post", nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    thumbnail_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(80), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    uploader: Mapped[User] = relationship(back_populates="media_assets")
    post: Mapped[FamilyPost | None] = relationship(back_populates="media")
    blob: Mapped[MediaBlob | None] = relationship(
        back_populates="asset",
        cascade="all, delete-orphan",
        passive_deletes=True,
        uselist=False,
    )


class MediaBlob(Base):
    """Processed WebP bytes for ``MEDIA_STORAGE=database`` deployments.

    Stored in a separate table so normal metadata queries never pull image
    pixels unless a signed photo URL is actually being served.
    """

    __tablename__ = "media_blobs"

    asset_id: Mapped[int] = mapped_column(
        ForeignKey("media_assets.id", ondelete="CASCADE"), primary_key=True
    )
    full_data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    thumb_data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)

    asset: Mapped[MediaAsset] = relationship(back_populates="blob")


class FamilyStory(Base):
    """A short-lived family story that disappears 24 hours after posting.

    Stories are deliberately separate from :class:`FamilyPost`: posts are the
    permanent family archive with comments and reactions, while stories are
    quick photo/caption moments shared with one house for a single day.
    """

    __tablename__ = "family_stories"
    __table_args__ = (
        Index("ix_family_stories_tree_expires", "tree_id", "expires_at"),
        Index("ix_family_stories_tree_author", "tree_id", "author_user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(
        ForeignKey("family_trees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    author_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    media_id: Mapped[int | None] = mapped_column(
        ForeignKey("media_assets.id", ondelete="SET NULL"), nullable=True, unique=True
    )
    caption: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    tree: Mapped[FamilyTree] = relationship(back_populates="stories")
    author: Mapped[User] = relationship(lazy="joined")
    media: Mapped[MediaAsset | None] = relationship(foreign_keys=[media_id], lazy="joined")


class StoryReaction(Base):
    __tablename__ = "story_reactions"
    __table_args__ = (UniqueConstraint("post_id", "user_id", name="uq_story_reactions_post_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(
        ForeignKey("family_posts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(24), default="heart", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped[FamilyPost] = relationship(back_populates="reactions")
    user: Mapped[User] = relationship(back_populates="story_reactions")


class StoryComment(Base):
    __tablename__ = "story_comments"
    __table_args__ = (
        Index("ix_story_comments_post_created", "post_id", "created_at"),
        Index("ix_story_comments_parent", "parent_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(
        ForeignKey("family_posts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("story_comments.id", ondelete="CASCADE"), nullable=True
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped[FamilyPost] = relationship(back_populates="comments")
    user: Mapped[User] = relationship(back_populates="story_comments")
    parent: Mapped[StoryComment | None] = relationship(
        remote_side="StoryComment.id", back_populates="replies"
    )
    replies: Mapped[list[StoryComment]] = relationship(
        back_populates="parent",
        cascade="all, delete-orphan",
        order_by="StoryComment.created_at",
    )
    reactions: Mapped[list[StoryCommentReaction]] = relationship(
        back_populates="comment", cascade="all, delete-orphan"
    )


class StoryCommentReaction(Base):
    __tablename__ = "story_comment_reactions"
    __table_args__ = (
        UniqueConstraint("comment_id", "user_id", name="uq_story_comment_reactions"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    comment_id: Mapped[int] = mapped_column(
        ForeignKey("story_comments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(24), default="heart", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    comment: Mapped[StoryComment] = relationship(back_populates="reactions")
    user: Mapped[User] = relationship(back_populates="comment_reactions")


class PostReport(Base):
    __tablename__ = "post_reports"
    __table_args__ = (
        UniqueConstraint("post_id", "user_id", name="uq_post_reports_post_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(
        ForeignKey("family_posts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    # open -> dismissed | actioned
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False, index=True)
    action_taken: Mapped[str | None] = mapped_column(String(32), nullable=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped[FamilyPost] = relationship(lazy="joined")
    reporter: Mapped[User] = relationship(foreign_keys=[user_id], lazy="joined")
    resolved_by: Mapped[User | None] = relationship(
        foreign_keys=[resolved_by_user_id], lazy="joined"
    )


class CommentReport(Base):
    __tablename__ = "comment_reports"
    __table_args__ = (
        UniqueConstraint("comment_id", "user_id", name="uq_comment_reports_comment_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    comment_id: Mapped[int] = mapped_column(
        ForeignKey("story_comments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False, index=True)
    action_taken: Mapped[str | None] = mapped_column(String(32), nullable=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    comment: Mapped[StoryComment] = relationship(lazy="joined")
    reporter: Mapped[User] = relationship(foreign_keys=[user_id], lazy="joined")
    resolved_by: Mapped[User | None] = relationship(
        foreign_keys=[resolved_by_user_id], lazy="joined"
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_logs_created", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_trees.id", ondelete="SET NULL"), nullable=True
    )
    actor_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    target_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    target_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    actor: Mapped[User | None] = relationship(foreign_keys=[actor_user_id], lazy="joined")
