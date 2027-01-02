// API response types mirroring the FastAPI schemas.

export type Role = "tree_admin" | "member" | "pending_vouch" | "explorer";
export type Status = "pending_vouch" | "active" | "rejected" | "disabled";
export type Category = "update" | "milestone" | "birthday" | "memory";
export type Visibility = "private" | "public";
export type PostSource = "family" | "following" | "discover";

export interface MediaRead {
  id: number;
  url: string;
  thumbnail_url: string;
  width: number;
  height: number;
  content_type: string;
  original_name: string;
}

export interface NodeBrief {
  id: number;
  full_name: string;
  gender: string | null;
  generation: number;
  birth_order: number;
  seniority_rank: number | null;
  spouse_name: string | null;
  birth_year: number | null;
  death_year: number | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
}

export interface MembershipRead {
  tree_id: number;
  tree_slug: string;
  tree_name: string;
  tree_visibility: Visibility;
  cover_theme: string;
  role: "tree_admin" | "member";
  node: NodeBrief | null;
  access_branch: NodeBrief | null;
  joined_at: string;
}

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  status: Status;
  is_verified: boolean;
  is_admin: boolean;
  is_explorer: boolean;
  is_platform_admin: boolean;
  family_node_id: number | null;
  node: NodeBrief | null;
  memberships: MembershipRead[];
  hometown: string | null;
  bio: string | null;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
}

export interface StoryComment {
  id: number;
  author_id: number;
  author_name: string;
  author_photo_url: string | null;
  body: string;
  created_at: string;
  parent_id: number | null;
  reactions: number;
  viewer_reacted: boolean;
}

export interface TreeNode extends NodeBrief {
  tree_id: number;
  seniority_label: string | null;
  is_twin: boolean;
  twin_group: string | null;
  spouse_node_id: number | null;
  parent_node_id: number | null;
  other_parent_node_id: number | null;
  managed_by_parent_id: number | null;
  notes: string | null;
  life_story: string | null;
  claimed: boolean;
  member_name: string | null;
  branch_id: number | null;
  relationship: string | null;
  is_you: boolean;
  can_manage: boolean;
  can_invite: boolean;
  can_add_child: boolean;
}

export interface BranchGroup {
  node: TreeNode;
  children: TreeNode[];
}

export interface TreeStats {
  total_nodes: number;
  claimed_nodes: number;
  unclaimed_nodes: number;
  generations: number;
  branches: number;
}

export interface BranchActivity {
  branch_id: number;
  post_count: number;
  latest_post_at: string | null;
}

export interface StoryNode {
  node_id: number;
  story_count: number;
  latest_story_at: string;
  expires_at: string;
}

export interface TreePayload {
  tree_id: number;
  name: string;
  slug: string;
  description: string | null;
  hometown: string | null;
  founded_year: number | null;
  motto: string | null;
  origin_story: string | null;
  visibility: Visibility;
  cover_theme: string;
  photo_url: string | null;
  photo_thumb_url: string | null;
  roots: TreeNode[];
  branches: BranchGroup[];
  nodes: TreeNode[];
  twin_groups: Record<string, number[]>;
  stats: TreeStats;
  active_branches: BranchActivity[];
  story_nodes: StoryNode[];
  viewer_node_id: number | null;
  viewer_role: "tree_admin" | "member" | null;
  viewer_is_admin: boolean;
  viewer_can_manage_settings: boolean;
  viewer_access_branch: NodeBrief | null;
  viewer_has_full_access: boolean;
}

export interface PostRead {
  id: number;
  title: string;
  body: string;
  category: Category;
  visibility: Visibility;
  author_id: number;
  author_name: string;
  author_role: Role;
  author_photo_url: string | null;
  author_node_id: number | null;
  branch_node_id: number | null;
  branch_name: string | null;
  media: MediaRead[];
  created_at: string;
  is_mine: boolean;
  can_delete: boolean;
  reactions: number;
  comments_count: number;
  viewer_reacted: boolean;
  recent_comments: StoryComment[];
}

export interface HomePostRead {
  id: number;
  title: string;
  body: string;
  category: Category;
  visibility: Visibility;
  author_id: number;
  author_name: string;
  author_role: Role;
  author_photo_url: string | null;
  author_node_id: number | null;
  branch_name: string | null;
  media: MediaRead[];
  created_at: string;
  reactions: number;
  comments_count: number;
  viewer_reacted: boolean;
  tree_id: number;
  tree_name: string;
  tree_slug: string;
  tree_visibility: Visibility;
  cover_theme: string;
  source: PostSource;
  is_mine: boolean;
  can_delete: boolean;
  viewer_follows: boolean;
}

export interface HomeFeedResponse {
  items: HomePostRead[];
  next_cursor: number | null;
}

/** A 24-hour house story. Separate from permanent feed posts. */
export interface FamilyStoryRead {
  id: number;
  tree_id: number;
  caption: string | null;
  media: MediaRead | null;
  author_id: number;
  author_name: string;
  author_photo_url: string | null;
  created_at: string;
  expires_at: string;
  is_mine: boolean;
  can_delete: boolean;
}

export interface StoryListResponse {
  items: FamilyStoryRead[];
}

export interface DirectoryFamilyCard {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  hometown: string | null;
  founded_year: number | null;
  motto: string | null;
  visibility: Visibility;
  cover_theme: string;
  is_featured: boolean;
  photo_url: string | null;
  photo_thumb_url: string | null;
  generations: number;
  lives: number;
  branches: number;
  claimed_members: number;
  stories: number;
  reactions: number;
  comments: number;
  followers: number;
  legacy_score: number;
  legacy_rank: number;
  is_following: boolean;
  viewer_is_member: boolean;
  viewer_can_join: boolean;
  viewer_request_pending: boolean;
}

export interface FamilyDirectoryResponse {
  items: DirectoryFamilyCard[];
  total: number;
  sort: string;
  limit: number;
  offset: number;
}

export interface FollowingResponse {
  items: DirectoryFamilyCard[];
}

export interface FamilyFollowerRead {
  user_id: number;
  full_name: string;
  photo_thumb_url: string | null;
  followed_at: string;
}

export interface FamilyFollowersResponse {
  items: FamilyFollowerRead[];
  total: number;
}

export interface AtlasStats {
  houses: number;
  lives: number;
  generations: number;
  stories: number;
  members: number;
  followers: number;
}

export interface AtlasStoryCard {
  id: number;
  title: string;
  body: string;
  category: Category;
  author_name: string;
  tree_id: number;
  tree_name: string;
  tree_slug: string;
  cover_theme: string;
  image_url: string | null;
  created_at: string;
  reactions: number;
  comments_count: number;
}

export interface AtlasHighlights {
  stats: AtlasStats;
  featured: DirectoryFamilyCard[];
  stories: AtlasStoryCard[];
}

export interface PasswordChangeResponse extends TokenResponse {
  message: string;
}

export interface ForgotPasswordResponse {
  message: string;
  dev_reset_url: string | null;
}

export interface PublicTreeNode {
  id: number;
  full_name: string;
  gender: string | null;
  generation: number;
  birth_order: number;
  seniority_rank: number | null;
  seniority_label: string | null;
  is_twin: boolean;
  twin_group: string | null;
  spouse_name: string | null;
  parent_node_id: number | null;
  birth_year: number | null;
  death_year: number | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  claimed: boolean;
}

export interface PublicTreePayload {
  tree_id: number;
  name: string;
  description: string | null;
  roots: PublicTreeNode[];
  branches: { node: PublicTreeNode; children: PublicTreeNode[] }[];
  nodes: PublicTreeNode[];
  twin_groups: Record<string, number[]>;
  stats: TreeStats;
}

export interface ApprovalSummary {
  id: number;
  voter_name: string;
  voter_node: string | null;
  note: string | null;
  created_at: string;
}

export interface VouchRequest {
  id: number;
  claimant_id: number;
  claimant_name: string;
  claimant_email: string;
  claimant_node: NodeBrief | null;
  claimed_node: NodeBrief;
  relationship_note: string | null;
  status: "pending" | "approved" | "rejected";
  approvals_required: number;
  approvals_count: number;
  approvals: ApprovalSummary[];
  has_anchor_vouch: boolean;
  has_keeper_vouch: boolean;
  access_branch: NodeBrief | null;
  viewer_has_vouched: boolean;
  can_vouch: boolean;
  created_at: string;
  decided_at: string | null;
}

export interface VouchActionResponse {
  request: VouchRequest;
  promoted: boolean;
  message: string;
}

export interface LobbyJoinResponse extends TokenResponse {
  request_id: number;
}

export interface ModerationReport {
  id: number;
  kind: "post" | "comment";
  target_id: number;
  reason: string;
  status: "open" | "dismissed" | "actioned";
  action_taken: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by_name: string | null;
  reporter_name: string;
  reporter_email: string;
  post_id: number | null;
  post_title: string | null;
  tree_name: string | null;
  tree_slug: string | null;
  excerpt: string | null;
  author_name: string | null;
  content_visible: boolean;
}

export interface ModerationListResponse {
  items: ModerationReport[];
  open_count: number;
}

export interface ModerationActionResponse {
  report: ModerationReport;
  message: string;
}

export interface GenerationSlice {
  generation: number;
  label: string;
  count: number;
  names: string[];
}

export interface BranchSummary {
  id: number;
  name: string;
  spouse_name: string | null;
  children_count: number;
}

export interface PublicStory {
  id: number;
  title: string;
  body: string;
  category: Category;
  author_id: number | null;
  author_name: string;
  author_photo_url: string | null;
  author_node_id?: number | null;
  branch_name: string | null;
  media: MediaRead[];
  created_at: string;
  reactions: number;
  comments_count: number;
  viewer_reacted: boolean;
  comments: StoryComment[];
}

export interface FamilyProfile {
  family: DirectoryFamilyCard;
  origin_story: string | null;
  generation_breakdown: GenerationSlice[];
  branches: BranchSummary[];
  stories: PublicStory[];
  viewer_following: boolean;
  viewer_can_join: boolean;
  viewer_is_member: boolean;
  viewer_request_pending: boolean;
  unclaimed_lives: number;
}

export interface NodeDetail {
  node: TreeNode;
  parents: { id: number | null; full_name: string; relation: string; gender: string | null }[];
  spouse: { id: number | null; full_name: string; relation: string; gender: string | null } | null;
  children: { id: number | null; full_name: string; relation: string; gender: string | null }[];
  siblings: { id: number | null; full_name: string; relation: string; gender: string | null }[];
  path: { node_id: number; full_name: string; relation: string }[];
  branch: NodeBrief | null;
  recent_posts: PostRead[];
  viewer_can_manage: boolean;
  can_add_child: boolean;
}

export interface MemberProfileStats {
  shared_posts: number;
  active_stories: number;
}

export interface MemberProfile {
  tree_id: number;
  tree_name: string;
  tree_slug: string;
  tree_visibility: Visibility;
  cover_theme: string;
  node: NodeBrief;
  branch: NodeBrief | null;
  relationship: string | null;
  life_story: string | null;
  claimed: boolean;
  member_user_id: number | null;
  role: Role | null;
  joined_at: string | null;
  hometown: string | null;
  bio: string | null;
  is_you: boolean;
  viewer_can_manage: boolean;
  stats: MemberProfileStats;
  recent_posts: PostRead[];
}

export interface LobbyStatus {
  status: "pending_vouch" | "active" | "rejected" | "none";
  request_id: number | null;
  claimed_node: NodeBrief | null;
  access_branch: NodeBrief | null;
  submitted_at: string | null;
  message: string;
  approvals_required: number;
  approvals_count: number;
  approvals: ApprovalSummary[];
}

export interface PublicInvite {
  valid: boolean;
  tree_name: string;
  family_node: {
    id: number;
    full_name: string;
    gender: string | null;
    generation: number;
    birth_order: number;
    seniority_rank: number | null;
    is_twin: boolean;
    spouse_name: string | null;
    parent_node_id: number | null;
    birth_year: number | null;
    death_year: number | null;
    photo_url: string | null;
    photo_thumb_url: string | null;
  };
  challenge_question: string | null;
  requires_answer: boolean;
  invitation_story: string | null;
  invited_relationship: string | null;
  prepared_by_name: string | null;
  parent_name: string | null;
  expires_at: string;
}
