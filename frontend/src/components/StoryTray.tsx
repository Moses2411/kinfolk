import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { groupStories } from "../lib/stories";
import type { FamilyStoryRead, StoryListResponse, TreePayload } from "../lib/types";
import { Avatar } from "./Avatar";
import { ConfirmDialog } from "./ConfirmDialog";
import { StoryComposer } from "./StoryComposer";
import { StoryViewer } from "./StoryViewer";
import { useToast } from "./Toast";
import { PlusIcon, SparkIcon } from "./icons";

interface StoryTrayProps {
  tree: TreePayload;
}

/** House-scoped tray of active 24-hour stories, with composer and viewer. */
export function StoryTray({ tree }: StoryTrayProps) {
  const { user } = useAuth();
  const { push } = useToast();
  const [stories, setStories] = useState<FamilyStoryRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [composing, setComposing] = useState(false);
  const [viewerAuthorId, setViewerAuthorId] = useState<number | null>(null);
  const [viewerStoryId, setViewerStoryId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FamilyStoryRead | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setStories([]);
    api<StoryListResponse>("/stories")
      .then((res) => {
        if (!cancelled) setStories(res.items);
      })
      .catch((err) => {
        if (!cancelled) {
          setStories([]);
          setLoadError(err instanceof Error ? err.message : "Could not load stories.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tree.slug, reloadKey]);

  // Refresh countdowns and let expired stories disappear without a reload.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const groups = useMemo(
    () => groupStories(stories, user?.id ?? null, now),
    [stories, user?.id, now]
  );

  useEffect(() => {
    if (viewerAuthorId !== null && groups.length === 0) {
      setViewerAuthorId(null);
      setViewerStoryId(null);
    }
  }, [viewerAuthorId, groups.length]);

  const ownPhoto =
    tree.nodes.find((node) => node.is_you)?.photo_thumb_url ?? user?.node?.photo_thumb_url ?? null;

  function handleCreated(story: FamilyStoryRead) {
    setStories((previous) => [story, ...previous.filter((item) => item.id !== story.id)]);
    setViewerAuthorId(story.author_id);
    setViewerStoryId(story.id);
  }

  function closeViewer() {
    setViewerAuthorId(null);
    setViewerStoryId(null);
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/stories/${deleteTarget.id}`, { method: "DELETE" });
      setStories((previous) => previous.filter((item) => item.id !== deleteTarget.id));
      push("Story deleted.");
      setDeleteTarget(null);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not delete that story.", "error");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="story-tray" aria-label={`24-hour stories in ${tree.name}`}>
      <div className="story-tray__head">
        <div>
          <p className="eyebrow">
            <SparkIcon size={13} /> 24-hour stories · {tree.name}
          </p>
          <h2>Quick moments that vanish</h2>
        </div>
        <span className="story-tray__pill">24h only</span>
      </div>

      {loading ? (
        <div className="story-tray__rail" aria-label="Loading stories" role="status">
          {[0, 1, 2].map((item) => (
            <div className="story-bubble story-bubble--skeleton" key={item} aria-hidden="true">
              <span className="skeleton story-bubble__skeleton-ring" />
              <span className="skeleton story-bubble__skeleton-name" />
            </div>
          ))}
        </div>
      ) : (
        <div className="story-tray__rail">
          <button
            type="button"
            className="story-bubble story-bubble--add"
            onClick={() => setComposing(true)}
          >
            <span className="story-bubble__ring story-bubble__ring--add">
              <Avatar name={user?.full_name ?? "You"} photoUrl={ownPhoto} />
              <span className="story-bubble__plus" aria-hidden="true">
                <PlusIcon size={12} />
              </span>
            </span>
            <span className="story-bubble__name">Add story</span>
          </button>

          {groups.map((group) => (
            <button
              type="button"
              className="story-bubble"
              key={group.authorId}
              onClick={() => {
                setViewerStoryId(null);
                setViewerAuthorId(group.authorId);
              }}
              title={group.isMine ? "Watch your story" : `Watch ${group.authorName}’s story`}
            >
              <span className="story-bubble__ring">
                <Avatar name={group.authorName} photoUrl={group.authorPhotoUrl} />
                {group.stories.length > 1 && (
                  <span className="story-bubble__count" aria-label={`${group.stories.length} stories`}>
                    {group.stories.length}
                  </span>
                )}
              </span>
              <span className="story-bubble__name">
                {group.isMine ? "Your story" : group.authorName.split(" ")[0]}
              </span>
            </button>
          ))}
        </div>
      )}

      {loadError && !loading && (
        <p className="story-tray__error" role="alert">
          Couldn’t load stories right now.{" "}
          <button type="button" className="link" onClick={() => setReloadKey((key) => key + 1)}>
            Try again
          </button>
        </p>
      )}

      {!loading && !loadError && groups.length === 0 && (
        <p className="story-tray__empty">
          No active stories right now. Share a quick moment — it disappears after 24 hours.
        </p>
      )}

      <p className="story-tray__note">
        Stories are visible only to members of this house and vanish 24 hours after posting.{" "}
        <b>Posts</b> stay in your family archive until removed.
      </p>

      {composing && (
        <StoryComposer
          tree={tree}
          onClose={() => setComposing(false)}
          onCreated={handleCreated}
        />
      )}

      {viewerAuthorId !== null && groups.length > 0 && (
        <StoryViewer
          groups={groups}
          initialAuthorId={viewerAuthorId}
          initialStoryId={viewerStoryId}
          onClose={closeViewer}
          onRequestDelete={setDeleteTarget}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this story?"
          body={
            <>
              This story will disappear immediately for everyone in <b>{tree.name}</b>.{" "}
              {deleteTarget.media
                ? "The photo attached to it is removed too and cannot be restored."
                : "This can’t be undone."}
            </>
          }
          confirmLabel="Delete story"
          busyLabel="Deleting…"
          busy={deleting}
          onConfirm={() => {
            void confirmDelete();
          }}
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        />
      )}
    </section>
  );
}
