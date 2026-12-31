import { useRef, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { MediaRead, PostRead, TreePayload } from "../lib/types";
import { Avatar } from "./Avatar";
import { useToast } from "./Toast";

interface ComposerProps {
  tree: TreePayload;
  onClose: () => void;
  onPosted: (post: PostRead) => void;
}

const CATEGORIES = [
  { value: "update", label: "Update" },
  { value: "milestone", label: "Milestone" },
  { value: "birthday", label: "Birthday" },
  { value: "memory", label: "Memory" },
];

export function Composer({ tree, onClose, onPosted }: ComposerProps) {
  const { user } = useAuth();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("memory");
  const [branchId, setBranchId] = useState<number | "">("");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [media, setMedia] = useState<MediaRead[]>([]);
  const [uploading, setUploading] = useState(false);
  const [posting, setPosting] = useState(false);

  const canPost = body.trim().length >= 2 || media.length > 0;

  async function handleFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const remaining = 4 - media.length;
    const selected = Array.from(files).slice(0, remaining);
    setUploading(true);
    for (const file of selected) {
      if (!file.type.startsWith("image/")) {
        push("Only photographs can be attached.", "error");
        continue;
      }
      const form = new FormData();
      form.append("file", file);
      try {
        const asset = await api<MediaRead>("/media/upload?purpose=post", {
          method: "POST",
          formData: form,
        });
        setMedia((prev) => (prev.length < 4 ? [...prev, asset] : prev));
      } catch (err) {
        push(err instanceof Error ? err.message : "Could not upload that photograph.", "error");
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function handlePost() {
    if (!canPost) return;
    setPosting(true);
    const finalTitle =
      title.trim() ||
      `A ${CATEGORIES.find((c) => c.value === category)?.label.toLowerCase() ?? "memory"} from the family`;
    const finalBody = body.trim() || "A photograph worth keeping.";
    try {
      const post = await api<PostRead>("/feed/posts", {
        method: "POST",
        body: {
          title: finalTitle,
          body: finalBody,
          category,
          branch_node_id: branchId === "" ? null : branchId,
          visibility,
          media_ids: media.map((m) => m.id),
        },
      });
      push("Shared with the family.");
      onPosted(post);
      onClose();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not share the story.", "error");
    } finally {
      setPosting(false);
    }
  }

  if (!user) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h2 style={{ fontSize: 20 }}>Create a post</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="composer__top" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12, marginBottom: 12 }}>
          <Avatar name={user.full_name} photoUrl={user.node?.photo_thumb_url} />
          <div className="composer__box">
            <div style={{ fontWeight: 600 }}>{user.full_name}</div>
            <div className="small muted">
              {category} · {branchId === "" ? "whole family" : "a branch"} · {visibility === "public" ? "public" : "family only"}
            </div>
          </div>
        </div>

        <input
          className="input composer__title-input"
          placeholder="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={160}
          style={{ border: "none", background: "transparent", fontSize: 17, paddingLeft: 0 }}
        />
        <textarea
          className="textarea"
          placeholder="What's happening in your family?"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={5000}
          autoFocus
          style={{ border: "none", background: "transparent", boxShadow: "none", paddingLeft: 0 }}
        />

        {media.length > 0 && (
          <div className="composer__previews">
            {media.map((asset) => (
              <div className="composer__thumb" key={asset.id}>
                <img src={asset.thumbnail_url} alt="" />
                <button onClick={() => setMedia((prev) => prev.filter((m) => m.id !== asset.id))} aria-label="Remove photo">
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="composer__bar" style={{ justifyContent: "space-between", borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div className="composer__selects">
            <button
              className="btn btn--subtle btn--sm"
              onClick={() => fileRef.current?.click()}
              disabled={uploading || media.length >= 4}
            >
              {uploading ? "Uploading…" : media.length >= 4 ? "Photo limit" : "📷 Add photos"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => handleFiles(e.target.files)}
            />
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value === "" ? "" : Number(e.target.value))}
            >
              <option value="">Whole family</option>
              {tree.branches.map((branch) => (
                <option key={branch.node.id} value={branch.node.id}>
                  {branch.node.full_name}
                </option>
              ))}
            </select>
            {tree.visibility === "public" && (
              <select
                className="select"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as "private" | "public")}
              >
                <option value="private">Family only</option>
                <option value="public">Public archive</option>
              </select>
            )}
          </div>
        </div>

        <button className="btn btn--primary btn--block" onClick={handlePost} disabled={!canPost || posting} style={{ marginTop: 16 }}>
          {posting ? "Posting…" : "Post"}
        </button>
      </div>
    </div>
  );
}
