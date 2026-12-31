import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FamilyTree } from "../components/FamilyTree";
import { InviteModal } from "../components/InviteModal";
import { NodeDrawer } from "../components/NodeDrawer";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { MediaRead, TreePayload } from "../lib/types";

export function TreePage() {
  const { user } = useAuth();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tree, setTree] = useState<TreePayload | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [showInvite, setShowInvite] = useState(false);

  const load = () => {
    setLoading(true);
    api<TreePayload>("/tree")
      .then(setTree)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the lineage."))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  async function changeHousePhoto(file: File) {
    if (!tree) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const asset = await api<MediaRead>("/media/upload?purpose=tree", {
        method: "POST",
        formData: form,
      });
      await api("/tree/photo", { method: "POST", body: { asset_id: asset.id } });
      push("House picture updated.");
      load();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update the house picture.", "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  if (!user?.family_node_id && !loading) {
    return (
      <div className="shell">
        <div className="empty">
          <h3>The lineage is for family</h3>
          <p>Only verified members of a tree can open its living constellation.</p>
          <Link to="/atlas" className="btn btn--primary">
            Explore the public Atlas
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="skeleton" style={{ height: 90, marginBottom: 20 }} />
        <div className="skeleton" style={{ height: 420 }} />
      </div>
    );
  }

  if (error || !tree) {
    return (
      <div className="shell">
        <div className="empty">
          <h3>Couldn't open the tree</h3>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  const longest = tree.branches.reduce(
    (best, branch) => (branch.children.length > best.children.length ? branch : best),
    tree.branches[0]
  );
  const twinPairs = Object.entries(tree.twin_groups).filter(([, ids]) => ids.length > 1);
  const viewerNode = tree.nodes.find((n) => n.id === user?.family_node_id);
  const genLabel =
    viewerNode?.generation === 0
      ? "the root of it all"
      : viewerNode?.generation === 1
        ? "a first branch, one step from the roots"
        : viewerNode?.generation === 2
          ? "the rising generation, two steps from the roots"
          : "";

  return (
    <div className="shell">
      <div className="page-head">
        <div className="lineage-hero__top">
          <div style={{ position: "relative" }}>
            {tree.photo_thumb_url ? (
              <img
                src={tree.photo_thumb_url}
                alt={tree.name}
                style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover", border: "3px solid var(--accent-soft)" }}
              />
            ) : (
              <span className="avatar" style={{ width: 64, height: 64, fontSize: 22, background: `var(--surface-hover)` }}>
                {tree.name.replace(/^(The )/i, "").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
              </span>
            )}
            {tree.viewer_is_admin && (
              <button
                className="btn btn--subtle btn--sm"
                style={{ position: "absolute", bottom: -8, left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap" }}
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? "…" : "Edit"}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => e.target.files?.[0] && changeHousePhoto(e.target.files[0])}
            />
          </div>
          <div>
            <p className="eyebrow">
              <span className="dot" /> The constellation of your family
            </p>
            <h1>{tree.name}</h1>
            {tree.motto && <p className="lineage-hero__motto">“{tree.motto}”</p>}
          </div>
        </div>

        <p className="lineage-hero__lede">
          {tree.stats.generations} generations, {tree.stats.total_nodes} lives, {tree.stats.branches} branches — and every one of them is part of your story.
        </p>

        {viewerNode && (
          <div className="lineage-hero__you">
            ✦ You are <b>{viewerNode.full_name}</b> — {genLabel}.
          </div>
        )}

        <div className="lineage-hero__stats">
          <span className="lineage-stat"><b>{tree.stats.generations}</b> generations</span>
          <span className="lineage-stat"><b>{tree.stats.total_nodes}</b> lives</span>
          <span className="lineage-stat"><b>{tree.stats.branches}</b> branches</span>
          {twinPairs.length > 0 && <span className="lineage-stat">✦ a twin bond</span>}
          {longest && <span className="lineage-stat">{longest.node.full_name}'s branch runs deepest</span>}
          {tree.stats.unclaimed_nodes > 0 && (
            <span className="lineage-stat lineage-stat--accent">{tree.stats.unclaimed_nodes} places waiting for a keeper</span>
          )}
        </div>

        <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn--primary" onClick={() => setShowInvite(true)}>
            + Invite family members
          </button>
          {tree.stats.unclaimed_nodes > 0 && (
            <span className="muted small">
              {tree.stats.unclaimed_nodes} place{tree.stats.unclaimed_nodes === 1 ? "" : "s"} still waiting to be claimed — bring someone home.
            </span>
          )}
        </div>
      </div>

      <FamilyTree
        tree={tree}
        viewerNodeId={user?.family_node_id ?? null}
        selectedId={selected}
        onSelect={setSelected}
      />

      {selected != null && (
        <NodeDrawer nodeId={selected} onClose={() => setSelected(null)} onChanged={load} />
      )}

      {showInvite && <InviteModal tree={tree} onClose={() => setShowInvite(false)} onChanged={load} />}
    </div>
  );
}
