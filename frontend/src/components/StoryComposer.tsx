import { useRef, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { FamilyStoryRead, MediaRead, TreePayload } from "../lib/types";
import { Avatar } from "./Avatar";
import { Modal } from "./Modal";
import { useToast } from "./Toast";
import { PlusIcon, SparkIcon } from "./icons";

interface StoryComposerProps {
  tree: TreePayload;
  onClose: () => void;
  onCreated: (story: FamilyStoryRead) => void;
}

const MAX_CAPTION = 280;

/** Compose a quick 24-hour story, visibly distinct from a permanent post. */
export function StoryComposer({ tree, onClose, onCreated }: StoryComposerProps) {
  const { user } = useAuth();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [media, setMedia] = useState<MediaRead | null>(null);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [sharing, setSharing] = useState(false);

  const busy = uploading || sharing;
  const canShare = !busy && (Boolean(media) || caption.trim().length > 0);

  function close() {
    if (!busy) onClose();
  }

  async function handleFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      push("Only photographs can be used for a story.", "error");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const form = new FormData();
    form.append("file", file);
    setUploading(true);
    try {
      const asset = await api<MediaRead>("/media/upload?purpose=story", {
        method: "POST",
        formData: form,
      });
      setMedia(asset);
    } catch (err) {
      push(
        err instanceof Error ? err.message : "Could not upload that photograph.",
        "error"
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleShare() {
    if (!canShare) return;
    setSharing(true);
    try {
      const story = await api<FamilyStoryRead>("/stories", {
        method: "POST",
        body: {
          caption: caption.trim() || null,
          media_id: media?.id ?? null,
        },
      });
      push("Story shared — it disappears in 24 hours.");
      onCreated(story);
      onClose();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not share your story.", "error");
    } finally {
      setSharing(false);
    }
  }

  if (!user) return null;

  return (
    <Modal onClose={close} labelledBy="story-composer-title" className="modal--story">
      <div className="modal__head" style={{ marginBottom: 14 }}>
        <div>
          <p className="eyebrow">
            <SparkIcon size={14} /> 24-hour story
          </p>
          <h2 id="story-composer-title">Share a moment in {tree.name}</h2>
          <p className="small muted" style={{ marginTop: 4 }}>
            A quick story for your house. It disappears after 24 hours.
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={close} aria-label="Close" disabled={busy}>
          ×
        </button>
      </div>

      <div
        className={`story-composer__preview ${media ? "story-composer__preview--photo" : ""}`}
      >
        {media ? (
          <>
            <img className="story-composer__backdrop" src={media.thumbnail_url} alt="" aria-hidden="true" />
            <img className="story-composer__image" src={media.url} alt="Story photograph preview" />
          </>
        ) : (
          <div className="story-composer__placeholder">
            <span className="story-composer__placeholder-icon">
              <SparkIcon size={24} />
            </span>
            <b>{caption.trim() ? "Text story" : "Add a photograph or a caption"}</b>
            <span className="small">
              {caption.trim()
                ? "Your words will appear on a canvas in your house colours."
                : "Photos are optional — a short text moment works too."}
            </span>
          </div>
        )}
        {media && (
          <button
            type="button"
            className="story-composer__remove"
            onClick={() => setMedia(null)}
            disabled={busy}
          >
            Remove photo
          </button>
        )}
      </div>

      <div className="story-composer__controls">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(event) => handleFile(event.target.files)}
        />
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
        >
          <PlusIcon size={15} /> {uploading ? "Uploading…" : media ? "Change photo" : "Add photo"}
        </button>
        <div className="story-composer__identity">
          <Avatar
            name={user.full_name}
            photoUrl={
              tree.nodes.find((node) => node.is_you)?.photo_thumb_url ??
              user.node?.photo_thumb_url
            }
            size="sm"
          />
          <span className="small muted">
            Visible to members of <b>{tree.name}</b>
          </span>
        </div>
      </div>

      <label htmlFor="story-caption" className="story-composer__label">
        Caption <span className="muted">(optional with a photo)</span>
      </label>
      <textarea
        id="story-caption"
        className="textarea story-composer__caption"
        value={caption}
        onChange={(event) => setCaption(event.target.value)}
        placeholder="What is happening right now?"
        maxLength={MAX_CAPTION}
        rows={3}
        data-autofocus
      />
      <div className="story-composer__count small muted">
        {caption.length}/{MAX_CAPTION}
      </div>

      <p className="story-composer__note">
        Stories are quick moments that vanish in 24 hours. For milestones and memories you want
        kept in the family archive, close this and share a post instead.
      </p>

      <button
        type="button"
        className="btn btn--primary btn--block btn--lg"
        onClick={handleShare}
        disabled={!canShare}
        style={{ marginTop: 14 }}
      >
        {sharing ? "Sharing story…" : "Share story · disappears in 24h"}
      </button>
    </Modal>
  );
}
