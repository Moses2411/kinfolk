import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { categoryLabel, timeAgo } from "../lib/format";
import type { HomePostRead, StoryComment } from "../lib/types";
import { Avatar } from "./Avatar";
import { CommentIcon, HeartIcon, MoreIcon, ShareIcon } from "./icons";
import { MediaGallery } from "./MediaGallery";
import { useToast } from "./Toast";

interface PostCardProps {
  post: HomePostRead;
  initialComments?: StoryComment[];
  onDeleted?: () => void;
}

export function PostCard({ post, initialComments, onDeleted }: PostCardProps) {
  const { user } = useAuth();
  const { push } = useToast();
  const isFamily = post.source === "family";

  const [liked, setLiked] = useState(post.viewer_reacted);
  const [likeCount, setLikeCount] = useState(post.reactions);
  const [comments, setComments] = useState<StoryComment[]>(initialComments ?? []);
  const [commentsLoaded, setCommentsLoaded] = useState(initialComments !== undefined);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState("");

  const commentPath = isFamily ? "/feed" : "/discover";

  async function toggleLike() {
    if (!user) return;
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
    if (commentsLoaded) return;
    try {
      const list = await api<StoryComment[]>(`${commentPath}/posts/${post.id}/comments`);
      setComments(list);
      setCommentsLoaded(true);
    } catch {
      /* ignore */
    }
  }

  async function toggleComments() {
    if (!expanded) await loadComments();
    setExpanded((v) => !v);
  }

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!user || !draft.trim()) return;
    const body = draft.trim();
    setDraft("");
    try {
      const comment = await api<StoryComment>(`${commentPath}/posts/${post.id}/comments`, {
        method: "POST",
        body: { body },
      });
      setComments((prev) => [...prev, comment]);
      setCommentsLoaded(true);
      setExpanded(true);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not post the comment.", "error");
    }
  }

  async function submitReply(e: FormEvent) {
    e.preventDefault();
    if (!user || !replyDraft.trim() || replyTo == null) return;
    const body = replyDraft.trim();
    setReplyDraft("");
    setReplyTo(null);
    try {
      const reply = await api<StoryComment>(`${commentPath}/posts/${post.id}/comments`, {
        method: "POST",
        body: { body, parent_id: replyTo },
      });
      setComments((prev) => [...prev, reply]);
      setCommentsLoaded(true);
      setExpanded(true);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not post the reply.", "error");
    }
  }

  async function toggleCommentLike(comment: StoryComment) {
    if (!user) return;
    try {
      const res = await api<{ reacted: boolean; reactions: number }>(
        `${commentPath}/comments/${comment.id}/react`,
        { method: "POST" }
      );
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, reactions: res.reactions, viewer_reacted: res.reacted } : c
        )
      );
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not like the comment.", "error");
    }
  }

  async function handleDelete() {
    if (!window.confirm("Remove this story from the family record?")) return;
    try {
      await api(`/feed/posts/${post.id}`, { method: "DELETE" });
      push("The story was removed.");
      onDeleted?.();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not remove the story.", "error");
    }
  }

  function share() {
    const url = window.location.origin;
    navigator.clipboard?.writeText(url).then(
      () => push("Link copied to clipboard."),
      () => push("Could not copy the link.")
    );
  }

  const sourceLabel =
    post.source === "family" ? "Family" : post.source === "following" ? "Following" : "Atlas";

  const topLevel = comments.filter((c) => !c.parent_id);
  const repliesOf = (id: number) => comments.filter((c) => c.parent_id === id);

  return (
    <article className="post">
      <div className="post__head">
        <Avatar name={post.author_name} photoUrl={post.author_photo_url} />
        <div className="post__id">
          <div className="post__author">
            <span>{post.author_name}</span>
            <span className={`badge badge--${post.source}`}>{sourceLabel}</span>
          </div>
          <div className="post__context">
            {post.source !== "family" ? `${post.tree_name} · ` : ""}
            {post.branch_name ? `${post.branch_name} · ` : ""}
            {categoryLabel(post.category)} · {timeAgo(post.created_at)}
          </div>
        </div>
        {post.can_delete && (
          <button className="icon-btn" onClick={handleDelete} title="Delete" aria-label="Delete story">
            <MoreIcon />
          </button>
        )}
      </div>

      {(post.title || post.body) && (
        <div className="post__body">
          {post.title && <h3 className="post__title">{post.title}</h3>}
          {post.body && <p className="post__text">{post.body}</p>}
        </div>
      )}

      {post.media.length > 0 && (
        <div className="post__media">
          <MediaGallery media={post.media} />
        </div>
      )}

      <div className="post__actions">
        <button
          className={`post__action ${liked ? "liked" : ""}`}
          onClick={toggleLike}
          disabled={!user}
          aria-pressed={liked}
          aria-label={liked ? "Unlike" : "Like"}
        >
          <HeartIcon filled={liked} />
          {likeCount > 0 ? likeCount : ""}
        </button>
        <button className="post__action" onClick={toggleComments} aria-expanded={expanded}>
          <CommentIcon />
          {post.comments_count > 0 ? post.comments_count : ""}
        </button>
        <button className="post__action" onClick={share} aria-label="Share">
          <ShareIcon />
        </button>
      </div>

      {post.body && post.source !== "family" && (
        <p className="post__caption">
          <b>{post.author_name}</b> {post.body}
        </p>
      )}

      {expanded && (
        <div className="post__comments">
          <p className="comments-head">Comments</p>

          {topLevel.map((comment) => (
            <div key={comment.id}>
              <CommentRow
                comment={comment}
                onLike={toggleCommentLike}
                onReply={(id) => setReplyTo(id)}
              />
              {repliesOf(comment.id).map((reply) => (
                <div className="comment comment--reply" key={reply.id}>
                  <CommentRow
                    comment={reply}
                    onLike={toggleCommentLike}
                    onReply={(id) => setReplyTo(id)}
                  />
                </div>
              ))}
              {replyTo === comment.id && (
                <form className="comment-form comment--reply" onSubmit={submitReply}>
                  <input
                    className="input"
                    placeholder={`Reply to ${comment.author_name}…`}
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    autoFocus
                    maxLength={1000}
                  />
                  <button className="btn btn--primary btn--sm" type="submit" disabled={!replyDraft.trim()}>
                    Reply
                  </button>
                </form>
              )}
            </div>
          ))}

          {commentsLoaded && comments.length === 0 && (
            <p className="muted small" style={{ paddingBottom: 8 }}>
              No comments yet — be the first.
            </p>
          )}

          {user ? (
            <form className="comment-form" onSubmit={submitComment}>
              <input
                className="input"
                placeholder="Add a comment…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={1000}
              />
              <button className="btn btn--primary btn--sm" type="submit" disabled={!draft.trim()}>
                Post
              </button>
            </form>
          ) : (
            <p className="small muted">Sign in to join the conversation.</p>
          )}
        </div>
      )}
    </article>
  );
}

function CommentRow({
  comment,
  onLike,
  onReply,
}: {
  comment: StoryComment;
  onLike: (comment: StoryComment) => void;
  onReply: (id: number) => void;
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
            className={comment.viewer_reacted ? "liked" : ""}
            onClick={() => onLike(comment)}
            aria-label={comment.viewer_reacted ? "Unlike comment" : "Like comment"}
          >
            {comment.viewer_reacted ? "Liked" : "Like"}
            {comment.reactions > 0 ? ` · ${comment.reactions}` : ""}
          </button>
          <button onClick={() => onReply(comment.id)}>Reply</button>
        </div>
      </div>
    </div>
  );
}
