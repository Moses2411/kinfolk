import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { categoryLabel, timeAgo } from "../lib/format";
import type { Category, HomePostRead, PostRead, StoryComment, Visibility } from "../lib/types";
import { Avatar } from "./Avatar";
import { ConfirmDialog } from "./ConfirmDialog";
import { EditStoryModal } from "./EditStoryModal";
import {
  AtlasIcon,
  CommentIcon,
  FlagIcon,
  LinkIcon,
  LockIcon,
  MoreHorizontalIcon,
  PencilIcon,
  ShareIcon,
  TrashIcon,
} from "./icons";
import { MediaGallery } from "./MediaGallery";
import { Menu, type MenuEntry } from "./Menu";
import { ReportModal } from "./ReportModal";
import { useToast } from "./Toast";

interface PostCardProps {
  post: HomePostRead;
  initialComments?: StoryComment[];
  onDeleted?: () => void;
  onUpdated?: (post: HomePostRead) => void;
  onFollowChange?: (following: boolean) => void;
  /** True when the viewer belongs to the house that owns this post. */
  viewerInHouse?: boolean;
  /** Explicit follow state for pages that render public posts outside the home feed. */
  viewerFollows?: boolean;
  /** Overrides the default (own-house + can_delete) management permission. */
  canManage?: boolean;
  highlighted?: boolean;
}

interface ReportTarget {
  kind: "post" | "comment";
  id: number;
  label?: string;
}

interface StoryState {
  title: string;
  body: string;
  category: Category;
  visibility: Visibility;
}

export function PostCard({
  post,
  initialComments,
  onDeleted,
  onUpdated,
  onFollowChange,
  viewerInHouse,
  viewerFollows,
  canManage,
  highlighted = false,
}: PostCardProps) {
  const { user } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const isFamily = post.source === "family";
  const canInteract = user?.status === "active";
  const canReportContent = canInteract && !isFamily;
  const ownHouse = isFamily || viewerInHouse === true;
  const authorProfilePath =
    ownHouse && post.author_node_id ? `/members/${post.author_node_id}` : null;
  const manageable = canManage ?? (isFamily && post.can_delete);
  const houseIsPublic = post.tree_visibility === "public";

  const [story, setStory] = useState<StoryState>({
    title: post.title,
    body: post.body,
    category: post.category,
    visibility: post.visibility,
  });
  const [following, setFollowing] = useState(viewerFollows ?? post.viewer_follows);
  const [followBusy, setFollowBusy] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removed, setRemoved] = useState(false);

  const [liked, setLiked] = useState(post.viewer_reacted);
  const [likeCount, setLikeCount] = useState(post.reactions);
  const [commentCount, setCommentCount] = useState(post.comments_count);
  const [comments, setComments] = useState<StoryComment[]>(initialComments ?? []);
  const [commentsLoaded, setCommentsLoaded] = useState(initialComments !== undefined);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setFollowing(viewerFollows ?? post.viewer_follows);
  }, [viewerFollows, post.viewer_follows]);

  const commentPath = isFamily ? "/feed" : "/discover";

  function goToAuth() {
    const here = `${location.pathname}${location.search}`;
    navigate(`/auth?next=${encodeURIComponent(here)}`);
  }

  /** Returns true when the viewer may react or comment right now. */
  function ensureActive(): boolean {
    if (!user) {
      goToAuth();
      return false;
    }
    if (user.status === "pending_vouch") {
      push("You can react and comment once you’re vouched in.", "error");
      return false;
    }
    if (user.status !== "active") return false;
    return true;
  }

  async function toggleLike() {
    if (!ensureActive()) return;
    try {
      const res = await api<{ reacted: boolean; reactions: number }>(
        `${isFamily ? "/feed" : "/discover"}/posts/${post.id}/react`,
        { method: "POST" }
      );
      setLiked(res.reacted);
      setLikeCount(res.reactions);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update the reaction.", "error");
    }
  }

  async function loadComments() {
    if (commentsLoaded || commentsLoading) return;
    setCommentsLoading(true);
    try {
      const list = await api<StoryComment[]>(`${commentPath}/posts/${post.id}/comments`);
      setComments(list);
      setCommentsLoaded(true);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not load the comments.", "error");
    } finally {
      setCommentsLoading(false);
    }
  }

  async function toggleComments() {
    if (!expanded) await loadComments();
    setExpanded((value) => !value);
  }

  async function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || !ensureActive() || sending) return;
    const body = draft.trim();
    setSending(true);
    try {
      const comment = await api<StoryComment>(`${commentPath}/posts/${post.id}/comments`, {
        method: "POST",
        body: { body },
      });
      setComments((prev) => [...prev, comment]);
      setCommentsLoaded(true);
      setCommentCount((count) => count + 1);
      setExpanded(true);
      setDraft("");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not post the comment.", "error");
    } finally {
      setSending(false);
    }
  }

  async function submitReply(event: FormEvent) {
    event.preventDefault();
    if (!replyDraft.trim() || replyTo == null || !ensureActive() || sending) return;
    const body = replyDraft.trim();
    const parent = replyTo;
    setSending(true);
    try {
      const reply = await api<StoryComment>(`${commentPath}/posts/${post.id}/comments`, {
        method: "POST",
        body: { body, parent_id: parent },
      });
      setComments((prev) => [...prev, reply]);
      setCommentsLoaded(true);
      setCommentCount((count) => count + 1);
      setExpanded(true);
      setReplyDraft("");
      setReplyTo(null);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not post the reply.", "error");
    } finally {
      setSending(false);
    }
  }

  async function toggleCommentLike(comment: StoryComment) {
    if (!ensureActive()) return;
    try {
      const res = await api<{ reacted: boolean; reactions: number }>(
        `${commentPath}/comments/${comment.id}/react`,
        { method: "POST" }
      );
      setComments((prev) =>
        prev.map((item) =>
          item.id === comment.id ? { ...item, reactions: res.reactions, viewer_reacted: res.reacted } : item
        )
      );
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not like the comment.", "error");
    }
  }

  /** Deep link to this post when it is publicly readable; otherwise null. */
  function storyLink(): string | null {
    if (!post.tree_slug || !houseIsPublic) return null;
    if (isFamily && story.visibility !== "public") return null;
    return `${window.location.origin}/families/${post.tree_slug}?story=${post.id}`;
  }

  async function share() {
    const link = storyLink();
    const url =
      link ??
      (post.tree_slug && houseIsPublic
        ? `${window.location.origin}/families/${post.tree_slug}`
        : window.location.origin);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: story.title || `${post.tree_name} on Kinfolk`, url });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      push(link ? "Link copied." : "House link copied.");
    } catch {
      push("Couldn’t copy the link.", "error");
    }
  }

  async function copyLink() {
    const link = storyLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      push("Link copied.");
    } catch {
      push("Couldn’t copy the link.", "error");
    }
  }

  async function toggleFollow() {
    if (followBusy) return;
    if (!user) {
      goToAuth();
      return;
    }
    if (user.status === "pending_vouch") {
      push("You can follow houses once you’re vouched in.", "error");
      return;
    }
    if (user.status !== "active") return;
    setFollowBusy(true);
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${post.tree_slug}/follow`,
        { method: "POST" }
      );
      setFollowing(res.following);
      push(res.following ? `Following ${post.tree_name}.` : `Unfollowed ${post.tree_name}.`);
      onFollowChange?.(res.following);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    } finally {
      setFollowBusy(false);
    }
  }

  async function toggleVisibility() {
    if (!houseIsPublic || visibilityBusy) return;
    const next: Visibility = story.visibility === "public" ? "private" : "public";
    setVisibilityBusy(true);
    try {
      const res = await api<PostRead>(`/feed/posts/${post.id}`, {
        method: "PATCH",
        body: { visibility: next },
      });
      const updated: StoryState = { ...story, visibility: res.visibility };
      setStory(updated);
      onUpdated?.({ ...post, ...updated });
      push(res.visibility === "public" ? "Shared to the Atlas." : "Moved to family only.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update who can see this post.", "error");
    } finally {
      setVisibilityBusy(false);
    }
  }

  function handleSaved(changes: StoryState) {
    setStory(changes);
    onUpdated?.({ ...post, ...changes });
  }

  async function confirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      await api(`/feed/posts/${post.id}`, { method: "DELETE" });
      push("Post deleted.");
      setRemoved(true);
      onDeleted?.();
    } catch (err) {
      setDeleting(false);
      setConfirmingDelete(false);
      push(err instanceof Error ? err.message : "Could not remove the post.", "error");
    }
  }

  function startReply(comment: StoryComment) {
    if (!ensureActive()) return;
    setReplyTo(comment.id);
  }

  const canReportPost = canReportContent && post.author_id !== user?.id;
  const link = storyLink();

  const entries: MenuEntry[] = [];
  if (manageable) {
    entries.push({ kind: "label", label: "Manage post" });
    entries.push({
      kind: "action",
      key: "edit",
      label: "Edit post",
      icon: <PencilIcon size={17} />,
      onSelect: () => setEditing(true),
    });
    if (houseIsPublic) {
      const isPublic = story.visibility === "public";
      entries.push({
        kind: "action",
        key: "visibility",
        label: visibilityBusy ? "Updating…" : isPublic ? "Move to family only" : "Share to Atlas",
        icon: isPublic ? <LockIcon size={17} /> : <AtlasIcon size={17} />,
        disabled: visibilityBusy,
        onSelect: toggleVisibility,
      });
    }
    if (link) {
      entries.push({
        kind: "action",
        key: "copy",
        label: "Copy link to post",
        icon: <LinkIcon size={17} />,
        onSelect: copyLink,
      });
    }
    entries.push({ kind: "separator" });
    entries.push({
      kind: "action",
      key: "delete",
      label: "Delete post",
      icon: <TrashIcon size={17} />,
      tone: "danger",
      onSelect: () => setConfirmingDelete(true),
    });
  } else {
    if (!ownHouse && post.tree_slug && houseIsPublic) {
      entries.push({
        kind: "action",
        key: "follow",
        label: followBusy
          ? "Updating…"
          : !user
            ? "Sign in to follow"
            : following
              ? "Unfollow this house"
              : "Follow this house",
        icon: <span aria-hidden="true" className="emoji-sign emoji-sign--runner">🏃</span>,
        disabled: followBusy,
        onSelect: toggleFollow,
      });
    }
    if (link) {
      entries.push({
        kind: "action",
        key: "copy",
        label: "Copy link to post",
        icon: <LinkIcon size={17} />,
        onSelect: copyLink,
      });
    }
    if (houseIsPublic) {
      entries.push({
        kind: "action",
        key: "share",
        label: "Share post",
        icon: <ShareIcon size={17} />,
        onSelect: share,
      });
    }
    if (canReportPost) {
      if (entries.length > 0) entries.push({ kind: "separator" });
      entries.push({
        kind: "action",
        key: "report",
        label: "Report post",
        icon: <FlagIcon size={17} />,
        tone: "danger",
        onSelect: () =>
          setReportTarget({
            kind: "post",
            id: post.id,
            label: (story.title || story.body).slice(0, 48),
          }),
      });
    }
  }

  if (removed) return null;

  const topLevel = comments.filter((comment) => !comment.parent_id);
  const repliesOf = (id: number) => comments.filter((comment) => comment.parent_id === id);

  return (
    <article
      id={`story-${post.id}`}
      className={`post${highlighted ? " post--highlighted" : ""}`}
    >
      <div className="post__head">
        {authorProfilePath ? (
          <Link
            to={authorProfilePath}
            className="post__avatar-link"
            aria-label={`View ${post.author_name}’s profile`}
          >
            <Avatar name={post.author_name} photoUrl={post.author_photo_url} />
          </Link>
        ) : (
          <Avatar name={post.author_name} photoUrl={post.author_photo_url} />
        )}
        <div className="post__id">
          <div className="post__author">
            {authorProfilePath ? (
              <Link to={authorProfilePath} className="post__author-link">
                {post.author_name}
              </Link>
            ) : (
              <span>{post.author_name}</span>
            )}
          </div>
          <div className="post__context">
            {post.source !== "family" && post.tree_slug ? (
              <Link to={`/families/${post.tree_slug}`} className="post__tree-link">
                {post.tree_name}
              </Link>
            ) : null}
            {post.source !== "family" ? " · " : ""}
            {post.branch_name ? `${post.branch_name} · ` : ""}
            {categoryLabel(story.category)} · {timeAgo(post.created_at)}
          </div>
        </div>
        {entries.length > 0 && (
          <Menu
            label="Post options"
            icon={<MoreHorizontalIcon size={20} />}
            entries={entries}
            triggerClassName="icon-btn post__menu-btn"
            menuClassName="post__menu"
          />
        )}
      </div>

      {(story.title || story.body) && (
        <div className="post__body">
          {story.title && <h3 className="post__title">{story.title}</h3>}
          {story.body && <p className="post__text">{story.body}</p>}
        </div>
      )}

      {post.media.length > 0 && (
        <div className="post__media">
          <MediaGallery media={post.media} />
        </div>
      )}

      <div className="post__actions">
        <button
          type="button"
          className={`post__action ${liked ? "liked" : ""}`}
          onClick={toggleLike}
          aria-pressed={liked}
          aria-label={liked ? "Unlike this post" : "Like this post"}
        >
          <span aria-hidden="true" className="emoji-sign">🌳</span>
          <span>
            {liked ? "Liked" : "Like"}
            {likeCount > 0 ? ` · ${likeCount}` : ""}
          </span>
        </button>
        <button
          type="button"
          className="post__action"
          onClick={toggleComments}
          aria-expanded={expanded}
          aria-label="Comments"
        >
          <CommentIcon />
          <span>
            Comment
            {commentCount > 0 ? ` · ${commentCount}` : ""}
          </span>
        </button>
        <button type="button" className="post__action" onClick={share} aria-label="Share this post">
          <ShareIcon />
          <span>Share</span>
        </button>
      </div>

      {expanded && (
        <div className="post__comments">
          {commentsLoading && <p className="muted small">Loading comments…</p>}

          {topLevel.map((comment) => (
            <div key={comment.id}>
              <CommentRow
                comment={comment}
                onLike={toggleCommentLike}
                onReply={startReply}
                canReport={canReportContent && comment.author_id !== user?.id}
                onReport={(item) =>
                  setReportTarget({ kind: "comment", id: item.id, label: item.body.slice(0, 48) })
                }
              />
              {repliesOf(comment.id).map((reply) => (
                <div className="comment comment--reply" key={reply.id}>
                  <CommentRow
                    comment={reply}
                    onLike={toggleCommentLike}
                    onReply={startReply}
                    canReport={canReportContent && reply.author_id !== user?.id}
                    onReport={(item) =>
                      setReportTarget({ kind: "comment", id: item.id, label: item.body.slice(0, 48) })
                    }
                  />
                </div>
              ))}
              {replyTo === comment.id && (
                <form className="comment-form comment--reply" onSubmit={submitReply}>
                  <input
                    className="input"
                    placeholder={`Reply to ${comment.author_name}…`}
                    aria-label={`Reply to ${comment.author_name}`}
                    value={replyDraft}
                    onChange={(event) => setReplyDraft(event.target.value)}
                    autoFocus
                    maxLength={1000}
                  />
                  <button className="btn btn--primary btn--sm" type="submit" disabled={!replyDraft.trim() || sending}>
                    Reply
                  </button>
                </form>
              )}
            </div>
          ))}

          {commentsLoaded && comments.length === 0 && (
            <p className="muted small" style={{ paddingBottom: 8 }}>
              No comments yet.
            </p>
          )}

          {user && canInteract ? (
            <form className="comment-form" onSubmit={submitComment}>
              <input
                className="input"
                placeholder="Add a comment…"
                aria-label="Add a comment"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={1000}
              />
              <button className="btn btn--primary btn--sm" type="submit" disabled={!draft.trim() || sending}>
                Post
              </button>
            </form>
          ) : user ? (
            <p className="small muted comment-signin">
              {user.status === "pending_vouch"
                ? "You can comment once you’re vouched in."
                : "Comments are closed for this account."}
            </p>
          ) : (
            <p className="small muted comment-signin">
              <Link to={`/auth?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`} className="link">
                Sign in
              </Link>{" "}
              to comment.
            </p>
          )}
        </div>
      )}

      {editing && (
        <EditStoryModal
          post={{
            id: post.id,
            title: story.title,
            body: story.body,
            category: story.category,
            visibility: story.visibility,
          }}
          houseIsPublic={houseIsPublic}
          onClose={() => setEditing(false)}
          onSaved={handleSaved}
        />
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this post?"
          body={`“${story.title || "This post"}” will be permanently deleted with its photos and comments.`}
          confirmLabel="Delete post"
          busyLabel="Deleting…"
          busy={deleting}
          onConfirm={confirmDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      )}

      {reportTarget && <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />}
    </article>
  );
}

function CommentRow({
  comment,
  onLike,
  onReply,
  canReport,
  onReport,
}: {
  comment: StoryComment;
  onLike: (comment: StoryComment) => void;
  onReply: (comment: StoryComment) => void;
  canReport?: boolean;
  onReport?: (comment: StoryComment) => void;
}) {
  return (
    <div className="comment">
      <Avatar name={comment.author_name} photoUrl={comment.author_photo_url} size="sm" />
      <div className="comment__body">
        <div className="comment__bubble">
          <span className="comment__author">{comment.author_name}</span>
          <div className="comment__text">{comment.body}</div>
        </div>
        <div className="comment__meta">
          <span>{timeAgo(comment.created_at)}</span>
          <button
            type="button"
            className={comment.viewer_reacted ? "liked" : ""}
            onClick={() => onLike(comment)}
            aria-label={comment.viewer_reacted ? "Unlike comment" : "Like comment"}
          >
            <span aria-hidden="true" className="emoji-sign">🌳</span>{" "}
            {comment.viewer_reacted ? "Liked" : "Like"}
            {comment.reactions > 0 ? ` · ${comment.reactions}` : ""}
          </button>
          <button type="button" onClick={() => onReply(comment)}>Reply</button>
          {canReport && onReport && (
            <button type="button" className="comment__report" onClick={() => onReport(comment)}>
              <FlagIcon size={12} /> Report
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
