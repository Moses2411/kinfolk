"""Pydantic v2 request/response contracts for the KinFolk API."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    PlainSerializer,
    StringConstraints,
    model_validator,
)

from app.models import (
    FamilyVisibility,
    PostCategory,
    PostVisibility,
    UserRole,
    UserStatus,
    VouchStatus,
)
from app.timeutils import iso_utc

UtcTime = Annotated[
    datetime,
    PlainSerializer(iso_utc, return_type=str, when_used="json"),
]

DisplayName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)
]
EmailAddress = EmailStr


def validate_strong_password(value: str) -> str:
    if len(value) < 8:
        raise ValueError("Password must be at least 8 characters long")
    if len(value) > 128:
        raise ValueError("Password must be at most 128 characters long")
    if not any(char.isalpha() for char in value):
        raise ValueError("Password must contain at least one letter")
    if not any(char.isdigit() for char in value):
        raise ValueError("Password must contain at least one number")
    return value


Password = Annotated[str, AfterValidator(validate_strong_password)]


class APIModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, validate_assignment=False
    )


# ---------------------------------------------------------------------------
# Auth & profile
# ---------------------------------------------------------------------------
class LoginRequest(APIModel):
    email: EmailAddress
    password: str = Field(min_length=1, max_length=128)


class ClaimInviteRequest(APIModel):
    token: str = Field(min_length=16, max_length=128)
    # New-account claims supply these; signed-in members only need the token
    # (and the kinship answer when the invitation asks for one).
    full_name: DisplayName | None = None
    email: EmailAddress | None = None
    password: Password | None = None
    kinship_answer: str | None = Field(default=None, max_length=255)


class LobbyJoinRequest(APIModel):
    full_name: DisplayName
    email: EmailAddress
    password: Password
    claimed_node_id: int = Field(gt=0)
    relationship_note: str | None = Field(default=None, max_length=600)


class LobbyAttachRequest(APIModel):
    claimed_node_id: int = Field(gt=0)
    relationship_note: str | None = Field(default=None, max_length=600)


class NodeBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    gender: str | None = None
    generation: int
    birth_order: int
    seniority_rank: int | None = None
    spouse_name: str | None = None
    birth_year: int | None = None
    death_year: int | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None


class MembershipRead(BaseModel):
    tree_id: int
    tree_slug: str
    tree_name: str
    tree_visibility: FamilyVisibility = FamilyVisibility.PRIVATE
    cover_theme: str = "ochre"
    role: UserRole
    node: NodeBrief | None = None
    access_branch: NodeBrief | None = None
    joined_at: UtcTime


class UserProfile(BaseModel):
    id: int
    email: str
    full_name: str
    role: UserRole
    status: UserStatus
    is_verified: bool
    is_admin: bool
    is_explorer: bool = False
    is_platform_admin: bool = False
    family_node_id: int | None
    node: NodeBrief | None = None
    memberships: list[MembershipRead] = Field(default_factory=list)
    hometown: str | None = None
    bio: str | None = None
    created_at: UtcTime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfile


class LobbyJoinResponse(TokenResponse):
    request_id: int


class ApprovalSummary(BaseModel):
    id: int
    voter_name: str
    voter_node: str | None = None
    note: str | None = None
    created_at: UtcTime


class LobbyStatusResponse(BaseModel):
    status: Literal["pending_vouch", "active", "rejected", "none"]
    request_id: int | None = None
    claimed_node: NodeBrief | None = None
    access_branch: NodeBrief | None = None
    submitted_at: UtcTime | None = None
    approvals_required: int = 2
    approvals_count: int = 0
    approvals: list[ApprovalSummary] = Field(default_factory=list)
    message: str


# ---------------------------------------------------------------------------
# Tree
# ---------------------------------------------------------------------------
class TreeNode(BaseModel):
    id: int
    tree_id: int
    full_name: str
    gender: str | None = None
    generation: int
    birth_order: int
    seniority_rank: int | None = None
    seniority_label: str | None = None
    is_twin: bool = False
    twin_group: str | None = None
    spouse_name: str | None = None
    spouse_node_id: int | None = None
    parent_node_id: int | None = None
    other_parent_node_id: int | None = None
    managed_by_parent_id: int | None = None
    notes: str | None = None
    birth_year: int | None = None
    death_year: int | None = None
    life_story: str | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    claimed: bool = False
    member_name: str | None = None
    is_you: bool = False
    branch_id: int | None = None
    relationship: str | None = None
    can_manage: bool = False
    can_invite: bool = False
    can_add_child: bool = False


class PublicNode(BaseModel):
    id: int
    full_name: str
    gender: str | None = None
    generation: int
    birth_order: int
    seniority_rank: int | None = None
    seniority_label: str | None = None
    is_twin: bool = False
    twin_group: str | None = None
    spouse_name: str | None = None
    parent_node_id: int | None = None
    birth_year: int | None = None
    death_year: int | None = None
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    claimed: bool = False


class BranchGroup(BaseModel):
    node: TreeNode
    children: list[TreeNode] = Field(default_factory=list)


class PublicBranchGroup(BaseModel):
    node: PublicNode
    children: list[PublicNode] = Field(default_factory=list)


class TreeStats(BaseModel):
    total_nodes: int
    claimed_nodes: int
    unclaimed_nodes: int
    generations: int
    branches: int


class BranchActivity(BaseModel):
    branch_id: int
    post_count: int
    latest_post_at: UtcTime | None = None


class StoryNode(BaseModel):
    node_id: int
    story_count: int = 1
    latest_story_at: UtcTime
    expires_at: UtcTime


class TreePayload(BaseModel):
    tree_id: int
    name: str
    slug: str
    description: str | None
    hometown: str | None = None
    founded_year: int | None = None
    motto: str | None = None
    origin_story: str | None = None
    visibility: FamilyVisibility = FamilyVisibility.PRIVATE
    cover_theme: str = "ochre"
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    roots: list[TreeNode] = Field(default_factory=list)
    branches: list[BranchGroup] = Field(default_factory=list)
    nodes: list[TreeNode] = Field(default_factory=list)
    twin_groups: dict[str, list[int]] = Field(default_factory=dict)
    stats: TreeStats
    active_branches: list[BranchActivity] = Field(default_factory=list)
    story_nodes: list[StoryNode] = Field(default_factory=list)
    viewer_node_id: int | None = None
    viewer_role: UserRole | None = None
    viewer_is_admin: bool = False
    viewer_can_manage_settings: bool = False
    viewer_access_branch: NodeBrief | None = None
    viewer_has_full_access: bool = True


class PublicTreePayload(BaseModel):
    tree_id: int
    name: str
    description: str | None
    roots: list[PublicNode] = Field(default_factory=list)
    branches: list[PublicBranchGroup] = Field(default_factory=list)
    nodes: list[PublicNode] = Field(default_factory=list)
    twin_groups: dict[str, list[int]] = Field(default_factory=dict)
    stats: TreeStats


class RelativeRef(BaseModel):
    id: int | None = None
    full_name: str
    relation: str
    gender: str | None = None


class PathStep(BaseModel):
    node_id: int
    full_name: str
    relation: str


class NodeUpdate(APIModel):
    full_name: DisplayName | None = None
    gender: Literal["male", "female", "other"] | None = None
    spouse_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=4000)
    birth_order: int | None = Field(default=None, ge=1, le=999)
    seniority_rank: int | None = Field(default=None, ge=1, le=999)
    is_twin: bool | None = None
    twin_group: str | None = Field(default=None, max_length=48)
    managed_by_parent_id: int | None = Field(default=None, gt=0)
    birth_year: int | None = Field(default=None, ge=1000, le=2200)
    death_year: int | None = Field(default=None, ge=1000, le=2200)
    life_story: str | None = Field(default=None, max_length=6000)

    @model_validator(mode="after")
    def death_after_birth(self) -> NodeUpdate:
        if (
            self.birth_year is not None
            and self.death_year is not None
            and self.death_year < self.birth_year
        ):
            raise ValueError("The death year cannot precede the birth year.")
        return self


class NodePhotoUpdate(APIModel):
    asset_id: int = Field(gt=0)


class TreePhotoUpdate(APIModel):
    asset_id: int = Field(gt=0)


class ChildCreate(APIModel):
    full_name: DisplayName
    gender: Literal["male", "female", "other"] = "other"
    birth_order: int | None = Field(default=None, ge=1, le=999)
    is_twin: bool = False
    twin_group: str | None = Field(default=None, max_length=48)
    notes: str | None = Field(default=None, max_length=4000)


# ---------------------------------------------------------------------------
# Invitations & vouching
# ---------------------------------------------------------------------------
class InviteCreate(APIModel):
    family_node_id: int | None = Field(default=None, gt=0)
    new_place_parent_id: int | None = Field(default=None, gt=0)
    new_place_name: DisplayName | None = None
    new_place_gender: Literal["male", "female", "other"] = "other"
    new_place_birth_order: int | None = Field(default=None, ge=1, le=999)
    new_place_spouse_name: str | None = Field(default=None, max_length=120)
    new_place_is_twin: bool = False
    invitation_story: str | None = Field(default=None, max_length=4000)
    invited_relationship: str | None = Field(default=None, max_length=180)
    kinship_challenge_question: str | None = Field(default=None, max_length=255)
    kinship_challenge_answer: str | None = Field(default=None, min_length=2, max_length=255)
    expires_hours: int | None = Field(default=None, ge=1, le=720)

    @model_validator(mode="after")
    def validate_invitation(self) -> InviteCreate:
        if bool(self.kinship_challenge_question) != bool(self.kinship_challenge_answer):
            raise ValueError(
                "A kinship challenge needs both a question and an answer."
            )
        if self.new_place_parent_id is not None:
            if self.family_node_id is not None:
                raise ValueError(
                    "Choose either an existing place or a new place beneath a parent."
                )
            if not self.new_place_name:
                raise ValueError("A new family place needs a name.")
        elif self.family_node_id is None:
            raise ValueError(
                "Choose an existing unclaimed place or a parent for a new place."
            )
        return self


class InviteCreated(BaseModel):
    id: int
    token: str
    invite_url: str
    token_prefix: str
    family_node: NodeBrief
    expires_at: UtcTime
    challenge_question: str | None = None
    invitation_story: str | None = None
    invited_relationship: str | None = None


class InviteRead(BaseModel):
    id: int
    token_prefix: str
    family_node: NodeBrief
    created_by_name: str
    challenge_question: str | None = None
    invitation_story: str | None = None
    invited_relationship: str | None = None
    status: Literal["active", "used", "expired", "revoked"]
    created_at: UtcTime
    expires_at: UtcTime
    used_at: UtcTime | None = None
    revoked_at: UtcTime | None = None


class PublicInvite(BaseModel):
    valid: bool = True
    tree_name: str
    family_node: PublicNode
    challenge_question: str | None = None
    requires_answer: bool = False
    invitation_story: str | None = None
    invited_relationship: str | None = None
    prepared_by_name: str | None = None
    parent_name: str | None = None
    expires_at: UtcTime


class VouchRequestRead(BaseModel):
    id: int
    claimant_id: int
    claimant_name: str
    claimant_email: str
    claimant_node: NodeBrief | None = None
    claimed_node: NodeBrief
    relationship_note: str | None = None
    status: VouchStatus
    approvals_required: int = 2
    approvals_count: int
    approvals: list[ApprovalSummary] = Field(default_factory=list)
    has_anchor_vouch: bool = False
    has_keeper_vouch: bool = False
    access_branch: NodeBrief | None = None
    viewer_has_vouched: bool = False
    can_vouch: bool = False
    created_at: UtcTime
    decided_at: UtcTime | None = None


class VouchCreate(APIModel):
    note: str | None = Field(default=None, max_length=600)


class VouchActionResponse(BaseModel):
    request: VouchRequestRead
    promoted: bool
    message: str


# ---------------------------------------------------------------------------
# Feed & audit
# ---------------------------------------------------------------------------
class MediaRead(BaseModel):
    id: int
    url: str
    thumbnail_url: str
    width: int
    height: int
    content_type: str
    original_name: str


class StoryCommentRead(BaseModel):
    id: int
    author_id: int
    author_name: str
    author_photo_url: str | None = None
    body: str
    created_at: UtcTime
    parent_id: int | None = None
    reactions: int = 0
    viewer_reacted: bool = False


class PostCreate(APIModel):
    title: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=2, max_length=5000)
    category: PostCategory = PostCategory.UPDATE
    branch_node_id: int | None = Field(default=None, gt=0)
    visibility: PostVisibility = PostVisibility.PRIVATE
    media_ids: list[int] = Field(default_factory=list, max_length=4)


class PostUpdate(APIModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    body: str | None = Field(default=None, min_length=2, max_length=5000)
    category: PostCategory | None = None
    visibility: PostVisibility | None = None


class ReportCreate(APIModel):
    reason: str = Field(min_length=2, max_length=1000)


class PostRead(BaseModel):
    id: int
    title: str
    body: str
    category: PostCategory
    visibility: PostVisibility = PostVisibility.PRIVATE
    author_id: int
    author_name: str
    author_role: UserRole
    author_photo_url: str | None = None
    author_node_id: int | None = None
    branch_node_id: int | None = None
    branch_name: str | None = None
    media: list[MediaRead] = Field(default_factory=list)
    created_at: UtcTime
    is_mine: bool = False
    can_delete: bool = False
    reactions: int = 0
    comments_count: int = 0
    viewer_reacted: bool = False
    recent_comments: list[StoryCommentRead] = Field(default_factory=list)


class PostListResponse(BaseModel):
    items: list[PostRead]
    next_cursor: int | None = None


class HomePostRead(BaseModel):
    """A feed entry in the unified home timeline.

    Carries enough context (family identity + source) that the client can
    render a social feed mixing a member's own family, followed public houses
    and curated Atlas stories in a single scroll.
    """

    id: int
    title: str
    body: str
    category: PostCategory
    visibility: PostVisibility = PostVisibility.PRIVATE
    author_id: int
    author_name: str
    author_role: UserRole
    author_photo_url: str | None = None
    author_node_id: int | None = None
    branch_name: str | None = None
    media: list[MediaRead] = Field(default_factory=list)
    created_at: UtcTime
    reactions: int = 0
    comments_count: int = 0
    viewer_reacted: bool = False
    tree_id: int
    tree_name: str
    tree_slug: str
    tree_visibility: FamilyVisibility = FamilyVisibility.PRIVATE
    cover_theme: str = "ochre"
    source: Literal["family", "following", "discover"]
    is_mine: bool = False
    can_delete: bool = False
    viewer_follows: bool = False


class HomeFeedResponse(BaseModel):
    items: list[HomePostRead]
    next_cursor: int | None = None


# ---------------------------------------------------------------------------
# 24-hour stories (ephemeral, house-only — separate from permanent posts)
# ---------------------------------------------------------------------------
class StoryCreate(APIModel):
    caption: str | None = Field(default=None, max_length=280)
    media_id: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_story_content(self) -> "StoryCreate":
        cleaned = (self.caption or "").strip()
        self.caption = cleaned or None
        if self.caption is None and self.media_id is None:
            raise ValueError("Add a photograph or a caption before sharing your story.")
        return self


class StoryRead(BaseModel):
    id: int
    tree_id: int
    caption: str | None = None
    media: MediaRead | None = None
    author_id: int
    author_name: str
    author_photo_url: str | None = None
    created_at: UtcTime
    expires_at: UtcTime
    is_mine: bool = False
    can_delete: bool = False


class StoryListResponse(BaseModel):
    items: list[StoryRead]


class AuditLogRead(BaseModel):
    id: int
    action: str
    actor_name: str | None = None
    target_type: str | None = None
    target_id: str | None = None
    detail: dict | None = None
    ip_address: str | None = None
    created_at: UtcTime


class AuditListResponse(BaseModel):
    items: list[AuditLogRead]


class NodeDetailResponse(BaseModel):
    node: TreeNode
    parents: list[RelativeRef] = Field(default_factory=list)
    spouse: RelativeRef | None = None
    children: list[RelativeRef] = Field(default_factory=list)
    siblings: list[RelativeRef] = Field(default_factory=list)
    path: list[PathStep] = Field(default_factory=list)
    branch: NodeBrief | None = None
    recent_posts: list[PostRead] = Field(default_factory=list)
    viewer_can_manage: bool = False
    can_add_child: bool = False


class MemberProfileStats(BaseModel):
    shared_posts: int = 0
    active_stories: int = 0


class MemberProfileResponse(BaseModel):
    tree_id: int
    tree_name: str
    tree_slug: str
    tree_visibility: FamilyVisibility = FamilyVisibility.PRIVATE
    cover_theme: str = "ochre"
    node: NodeBrief
    branch: NodeBrief | None = None
    relationship: str | None = None
    life_story: str | None = None
    claimed: bool = False
    member_user_id: int | None = None
    role: UserRole | None = None
    joined_at: UtcTime | None = None
    hometown: str | None = None
    bio: str | None = None
    is_you: bool = False
    viewer_can_manage: bool = False
    stats: MemberProfileStats = Field(default_factory=MemberProfileStats)
    recent_posts: list[PostRead] = Field(default_factory=list)


class SignupRequest(APIModel):
    full_name: DisplayName
    email: EmailAddress
    password: Password
    hometown: str | None = Field(default=None, max_length=160)
    bio: str | None = Field(default=None, max_length=600)


class ProfileUpdate(APIModel):
    full_name: DisplayName | None = None
    bio: str | None = Field(default=None, max_length=600)
    hometown: str | None = Field(default=None, max_length=160)


class PasswordChange(APIModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class PasswordChangeResponse(TokenResponse):
    """Password changed: older sessions are revoked and a fresh token is issued."""

    message: str = "Password updated."


class ForgotPasswordRequest(APIModel):
    email: EmailAddress


class ForgotPasswordResponse(BaseModel):
    message: str
    # Only populated in local development with the console email backend so
    # the reset link can be tested without a mail server. Never set in production.
    dev_reset_url: str | None = None


class ResetPasswordRequest(APIModel):
    token: str = Field(min_length=16, max_length=128)
    new_password: Password


class FamilySettingsUpdate(APIModel):
    name: DisplayName | None = None
    description: str | None = Field(default=None, max_length=600)
    hometown: str | None = Field(default=None, max_length=160)
    founded_year: int | None = Field(default=None, ge=1000, le=2200)
    motto: str | None = Field(default=None, max_length=180)
    origin_story: str | None = Field(default=None, max_length=8000)
    visibility: FamilyVisibility | None = None
    cover_theme: str | None = Field(default=None, max_length=24)


# ---------------------------------------------------------------------------
# Heritage Atlas / public discovery
# ---------------------------------------------------------------------------
class DirectoryFamilyCard(BaseModel):
    id: int
    slug: str
    name: str
    description: str | None = None
    hometown: str | None = None
    founded_year: int | None = None
    motto: str | None = None
    visibility: FamilyVisibility
    cover_theme: str
    is_featured: bool = False
    photo_url: str | None = None
    photo_thumb_url: str | None = None
    generations: int = 0
    lives: int = 0
    branches: int = 0
    claimed_members: int = 0
    stories: int = 0
    reactions: int = 0
    comments: int = 0
    followers: int = 0
    legacy_score: int = 0
    legacy_rank: int = 0
    is_following: bool = False
    viewer_is_member: bool = False
    viewer_can_join: bool = False
    viewer_request_pending: bool = False


class FamilyDirectoryResponse(BaseModel):
    items: list[DirectoryFamilyCard]
    total: int
    sort: str
    limit: int
    offset: int


class FollowingResponse(BaseModel):
    items: list[DirectoryFamilyCard]


class AtlasStats(BaseModel):
    houses: int = 0
    lives: int = 0
    generations: int = 0
    stories: int = 0
    members: int = 0
    followers: int = 0


class AtlasStoryCard(BaseModel):
    id: int
    title: str
    body: str
    category: PostCategory
    author_name: str
    tree_id: int
    tree_name: str
    tree_slug: str
    cover_theme: str = "ochre"
    image_url: str | None = None
    created_at: UtcTime
    reactions: int = 0
    comments_count: int = 0


class AtlasHighlightsResponse(BaseModel):
    """Public landing-page payload: platform totals, featured houses and fresh stories."""

    stats: AtlasStats
    featured: list[DirectoryFamilyCard] = Field(default_factory=list)
    stories: list[AtlasStoryCard] = Field(default_factory=list)


class GenerationSlice(BaseModel):
    generation: int
    label: str
    count: int
    names: list[str] = Field(default_factory=list)


class BranchSummary(BaseModel):
    id: int
    name: str
    spouse_name: str | None = None
    children_count: int = 0


class PublicStoryRead(BaseModel):
    id: int
    title: str
    body: str
    category: PostCategory
    author_id: int | None = None
    author_name: str
    author_photo_url: str | None = None
    author_node_id: int | None = None
    branch_name: str | None = None
    media: list[MediaRead] = Field(default_factory=list)
    created_at: UtcTime
    reactions: int = 0
    comments_count: int = 0
    viewer_reacted: bool = False
    comments: list[StoryCommentRead] = Field(default_factory=list)


class FamilyProfileResponse(BaseModel):
    family: DirectoryFamilyCard
    origin_story: str | None = None
    generation_breakdown: list[GenerationSlice] = Field(default_factory=list)
    branches: list[BranchSummary] = Field(default_factory=list)
    stories: list[PublicStoryRead] = Field(default_factory=list)
    viewer_following: bool = False
    viewer_can_join: bool = False
    viewer_is_member: bool = False
    viewer_request_pending: bool = False
    unclaimed_lives: int = 0


class FamilyCreateRequest(APIModel):
    name: str = Field(min_length=3, max_length=160)
    hometown: str | None = Field(default=None, max_length=160)
    founded_year: int | None = Field(default=None, ge=1000, le=2200)
    motto: str | None = Field(default=None, max_length=180)
    origin_story: str | None = Field(default=None, max_length=8000)
    cover_theme: str = Field(default="ochre", max_length=24)
    root_name: str | None = Field(default=None, min_length=2, max_length=120)
    partner_name: str | None = Field(default=None, min_length=2, max_length=120)
    # Where the founder sits in the new tree: 0 = root, 1 = child, 2 = grandchild…
    generation: int = Field(default=0, ge=0, le=8)
    birth_order: int = Field(default=1, ge=1, le=99)
    parent_name: str | None = Field(default=None, min_length=2, max_length=120)


class FamilyCreateResponse(BaseModel):
    tree_id: int
    slug: str
    name: str
    message: str


class FamilyFollowerRead(BaseModel):
    user_id: int
    full_name: str
    photo_thumb_url: str | None = None
    followed_at: datetime


class FamilyFollowersResponse(BaseModel):
    items: list[FamilyFollowerRead]
    total: int


class FollowActionResponse(BaseModel):
    following: bool
    followers: int


class ReactionActionResponse(BaseModel):
    reacted: bool
    reactions: int


class StoryCommentCreate(APIModel):
    body: str = Field(min_length=2, max_length=1000)
    parent_id: int | None = Field(default=None, gt=0)


class MessageResponse(BaseModel):
    message: str


# ---------------------------------------------------------------------------
# Moderation (platform admins)
# ---------------------------------------------------------------------------
class ModerationReportRead(BaseModel):
    id: int
    kind: Literal["post", "comment"]
    target_id: int
    reason: str
    status: Literal["open", "dismissed", "actioned"]
    action_taken: str | None = None
    resolution_note: str | None = None
    created_at: UtcTime
    resolved_at: UtcTime | None = None
    resolved_by_name: str | None = None
    reporter_name: str
    reporter_email: str
    post_id: int | None = None
    post_title: str | None = None
    tree_name: str | None = None
    tree_slug: str | None = None
    excerpt: str | None = None
    author_name: str | None = None
    content_visible: bool = True


class ModerationListResponse(BaseModel):
    items: list[ModerationReportRead]
    open_count: int


class ModerationActionRequest(APIModel):
    action: Literal["dismiss", "remove"]
    note: str | None = Field(default=None, max_length=600)


class ModerationActionResponse(BaseModel):
    report: ModerationReportRead
    message: str
