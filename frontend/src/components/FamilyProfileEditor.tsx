import { useRef, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { MediaRead, TreePayload, Visibility } from "../lib/types";
import { Modal } from "./Modal";
import { useToast } from "./Toast";
import { CheckIcon, LockIcon, SparkIcon } from "./icons";

const THEMES = [
  { value: "ochre", label: "Ochre" },
  { value: "olive", label: "Olive" },
  { value: "terracotta", label: "Terracotta" },
  { value: "midnight", label: "Midnight" },
  { value: "rose", label: "Rose" },
  { value: "tide", label: "Tide" },
  { value: "plum", label: "Plum" },
];

interface FamilyProfileEditorProps {
  tree: TreePayload;
  onClose: () => void;
  onSaved: (tree: TreePayload) => void;
}

/** Quick keeper editor for the family house's public and in-house profile. */
export function FamilyProfileEditor({ tree, onClose, onSaved }: FamilyProfileEditorProps) {
  const { refreshUser } = useAuth();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    name: tree.name,
    description: tree.description ?? "",
    motto: tree.motto ?? "",
    hometown: tree.hometown ?? "",
    founded_year: tree.founded_year != null ? String(tree.founded_year) : "",
    origin_story: tree.origin_story ?? "",
    visibility: tree.visibility as Visibility,
    cover_theme: tree.cover_theme,
  });
  const [photoThumbUrl, setPhotoThumbUrl] = useState(tree.photo_thumb_url);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const crest = tree.name
    .replace(/^(The )/i, "")
    .split(/[\s–—-]+/)
    .filter(Boolean)
    .map((word) => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  async function changePhoto(file: File) {
    setUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const asset = await api<MediaRead>("/media/upload?purpose=tree", {
        method: "POST",
        formData,
      });
      const updated = await api<TreePayload>("/tree/photo", {
        method: "POST",
        body: { asset_id: asset.id },
      });
      setPhotoThumbUrl(updated.photo_thumb_url);
      onSaved(updated);
      await refreshUser();
      push("Family photo updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the family photo.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) {
      setError("Give the family house a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        motto: form.motto.trim() || null,
        hometown: form.hometown.trim() || null,
        founded_year: form.founded_year.trim() ? Number(form.founded_year) : null,
        origin_story: form.origin_story.trim() || null,
        visibility: form.visibility,
        cover_theme: form.cover_theme,
      };
      const updated = await api<TreePayload>("/tree/settings", { method: "PATCH", body });
      onSaved(updated);
      await refreshUser();
      push("Family profile updated.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the family profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="family-profile-editor-title" className="modal--family">
      <div className="modal__head">
        <div>
          <p className="eyebrow">Family profile</p>
          <h2 id="family-profile-editor-title">Edit {tree.name}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted small" style={{ marginBottom: 14 }}>
        Keep the essentials current — this is what family members see on Home and visitors see
        on your public house page.
      </p>

      <form className="stack stack--tight" onSubmit={save}>
        <div className="family-editor__photo-row">
          <span className={`family-editor__photo cover-${form.cover_theme}`}>
            {photoThumbUrl ? <img src={photoThumbUrl} alt="" /> : <b>{crest || "K"}</b>}
          </span>
          <div className="family-editor__photo-copy">
            <b>Family picture</b>
            <p className="small muted">Square photo, shown on the house card and family profile.</p>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? "Uploading…" : "Change photo"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => event.target.files?.[0] && changePhoto(event.target.files[0])}
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="family-editor-name">Family name</label>
            <input
              id="family-editor-name"
              className="input"
              value={form.name}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              maxLength={120}
              required
              data-autofocus
            />
          </div>
          <div className="field">
            <label htmlFor="family-editor-hometown">Hometown</label>
            <input
              id="family-editor-hometown"
              className="input"
              value={form.hometown}
              onChange={(event) => setForm((prev) => ({ ...prev, hometown: event.target.value }))}
              placeholder="Where the family is rooted"
              maxLength={160}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="family-editor-description">Short description</label>
          <textarea
            id="family-editor-description"
            className="textarea"
            value={form.description}
            onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
            placeholder="A short description of your family"
            maxLength={600}
          />
          <span className="field__hint">{form.description.length}/600 characters</span>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="family-editor-motto">Motto</label>
            <input
              id="family-editor-motto"
              className="input"
              value={form.motto}
              onChange={(event) => setForm((prev) => ({ ...prev, motto: event.target.value }))}
              placeholder="A line your family lives by"
              maxLength={180}
            />
          </div>
          <div className="field">
            <label htmlFor="family-editor-founded">Founded year</label>
            <input
              id="family-editor-founded"
              className="input"
              type="number"
              min={1000}
              max={2200}
              value={form.founded_year}
              onChange={(event) => setForm((prev) => ({ ...prev, founded_year: event.target.value }))}
              placeholder="e.g. 1892"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="family-editor-origin">Family history</label>
          <textarea
            id="family-editor-origin"
            className="textarea textarea--tall"
            value={form.origin_story}
            onChange={(event) => setForm((prev) => ({ ...prev, origin_story: event.target.value }))}
            placeholder="Where did this family begin? What should the next generation know?"
          />
        </div>

        <fieldset className="fieldset">
          <legend>Cover mood</legend>
          <div className="theme-picker">
            {THEMES.map((theme) => (
              <button
                type="button"
                key={theme.value}
                className={`theme-option ${form.cover_theme === theme.value ? "active" : ""}`}
                onClick={() => setForm((prev) => ({ ...prev, cover_theme: theme.value }))}
                aria-pressed={form.cover_theme === theme.value}
              >
                <span className={`theme-swatch cover-${theme.value}`} />
                {theme.label}
                {form.cover_theme === theme.value && <CheckIcon size={14} />}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <legend>Who can see this house?</legend>
          <div className="visibility-options">
            <label className={`visibility-option ${form.visibility === "private" ? "active" : ""}`}>
              <input
                type="radio"
                name="family-editor-visibility"
                value="private"
                checked={form.visibility === "private"}
                onChange={() => setForm((prev) => ({ ...prev, visibility: "private" }))}
              />
              <span className="visibility-option__icon"><LockIcon size={18} /></span>
              <span>
                <b>Private — family only</b>
                <small>Only approved members can see the tree, posts and 24-hour stories.</small>
              </span>
            </label>
            <label className={`visibility-option ${form.visibility === "public" ? "active" : ""}`}>
              <input
                type="radio"
                name="family-editor-visibility"
                value="public"
                checked={form.visibility === "public"}
                onChange={() => setForm((prev) => ({ ...prev, visibility: "public" }))}
              />
              <span className="visibility-option__icon"><SparkIcon size={18} /></span>
              <span>
                <b>Public — open in the Heritage Atlas</b>
                <small>Anyone can find your house profile and public posts. Private posts and stories stay inside.</small>
              </span>
            </label>
          </div>
        </fieldset>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving || uploading}>
            {saving ? "Saving…" : "Save family profile"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
