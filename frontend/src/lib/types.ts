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

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  status: Status;
  is_verified: boolean;
  is_admin: boolean;
  is_explorer: boolean;
  family_node_id: number | null;
  node: NodeBrief | null;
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
  post_count: number;
  latest_post_at: string;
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
  viewer_is_admin: boolean;
  viewer_can_manage_settings: boolean;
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
  branch_name: string | null;
  media: MediaRead[];
  created_at: string;
  reactions: number;
  comments_count: number;
  viewer_reacted: boolean;
  tree_id: number;
  tree_name: string;
  tree_slug: string;
  cover_theme: string;
  source: PostSource;
  is_mine: boolean;
  can_delete: boolean;
}

export interface HomeFeedResponse {
  items: HomePostRead[];
  next_cursor: number | null;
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
}

export interface FamilyDirectoryResponse {
  items: DirectoryFamilyCard[];
  total: number;
  sort: string;
  limit: number;
  offset: number;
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
  author_name: string;
  author_photo_url: string | null;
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

export interface LobbyStatus {
  status: "pending_vouch" | "active" | "rejected" | "none";
  request_id: number | null;
  claimed_node: NodeBrief | null;
  message: string;
  approvals_required: number;
  approvals_count: number;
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
    photo_url: string | null;
    claimed: boolean;
  };
  challenge_question: string | null;
  requires_answer: boolean;
  invitation_story: string | null;
  invited_relationship: string | null;
  prepared_by_name: string | null;
  parent_name: string | null;
  expires_at: string;
}
