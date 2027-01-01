import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { Category, PostRead, Visibility } from "../lib/types";
import { Modal } from "./Modal";
import { PencilIcon } from "./icons";
import { useToast } from "./Toast";

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "update", label: "Update" },
  { value: "milestone", label: "Milestone" },
  { value: "birthday", label: "Birthday" },
  { value: "memory", label: "Memory" },
];

export interface StoryChanges {
  title: string;
  body: string;
  category: Category;
  visibility: Visibility;
}

interface EditStoryModalProps {
  post: StoryChanges & { id: number };
  houseIsPublic: boolean;
  onClose: () => void;
  onSaved: (changes: StoryChanges) => void;
}

/** Edit a permanent family post's title, text, category and audience. */
export function EditStoryModal({ post, houseIsPublic, onClose, onSaved }: EditStoryModalProps) {
  const { push } = useToast();
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [category, setCategory] = useState<Category>(post.category);
  const [visibility, setVisibility] = useState<Visibility>(post.visibility);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const nextTitle = title.trim();
    const nextBody = body.trim();
    if (nextTitle.length < 3) {
      setError("Give the post a title of at least 3 characters.");
      return;
    }
    if (nextBody.length < 2) {
      setError("The post needs a little more text.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await api<PostRead>(`/feed/posts/${post.id}`, {
        method: "PATCH",
        body: {
          title: nextTitle,
          body: nextBody,
          category,
          visibility: houseIsPublic ? visibility : "private",
        },
      });
      push("Post updated.");
      onSaved({
        title: res.title,
        body: res.body,
        category: res.category,
        visibility: res.visibility,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="edit-story-title" className="modal--composer">
      <div className="modal__head" style={{ marginBottom: 16 }}>
        <div>
          <p className="eyebrow">
            <PencilIcon size={14} /> Edit post
          </p>
          <h2 id="edit-story-title" style={{ fontSize: 22 }}>
            Refine your post
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>

      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="edit-story-name">Post title</label>
          <input
            id="edit-story-name"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={160}
            required
            data-autofocus
          />
        </div>

        <div className="field">
          <label htmlFor="edit-story-text">Post</label>
          <textarea
            id="edit-story-text"
            className="textarea textarea--tall"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={5000}
            required
          />
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="edit-story-category">Category</label>
            <select
              id="edit-story-category"
              className="select"
              value={category}
              onChange={(event) => setCategory(event.target.value as Category)}
            >
              {CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
          {houseIsPublic ? (
            <div className="field">
              <label htmlFor="edit-story-visibility">Who can see this post</label>
              <select
                id="edit-story-visibility"
                className="select"
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as Visibility)}
              >
                <option value="private">Family only</option>
                <option value="public">Public archive</option>
              </select>
            </div>
          ) : (
            <div className="field">
              <label>Who can see this post</label>
              <p className="field__hint" style={{ paddingTop: 10 }}>
                This house is private, so posts stay within the family until you open the house
                to the Atlas.
              </p>
            </div>
          )}
        </div>

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>
            {error}
          </p>
        )}

        <div className="modal__actions" style={{ marginTop: 18 }}>
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
