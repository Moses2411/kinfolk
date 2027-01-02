import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FamilyProfileEditor } from "../components/FamilyProfileEditor";
import { FamilyTree } from "../components/FamilyTree";
import { InviteModal } from "../components/InviteModal";
import { NodeDrawer } from "../components/NodeDrawer";
import { useToast } from "../components/Toast";
import { CheckIcon, LockIcon, PencilIcon, PlusIcon, SettingsIcon, ShieldIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { MediaRead, TreePayload } from "../lib/types";

interface Progress {
  invites: number;
  myPosts: number;
  pendingVouches: number;
}

export function TreePage() {
  const { user, activeHouse } = useAuth();
  const memberships = user?.memberships ?? [];
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();
  const [tree, setTree] = useState<TreePayload | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [progress, setProgress] = useState<Progress>({ invites: 0, myPosts: 0, pendingVouches: 0 });

  const load = useCallback((showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError("");
    return api<TreePayload>("/tree")
      .then(setTree)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the lineage."))
      .finally(() => {
        if (showSpinner) setLoading(false);
      });
  }, [activeHouse]);

  useEffect(() => {
    setSelected(null);
    setShowInvite(false);
    setShowEditProfile(false);
    load();
  }, [load]);

  const loadProgress = useCallback(async () => {
    const [invitesRes, postsRes, requestsRes] = await Promise.allSettled([
      api<{ id: number; used_at?: string | null }[]>("/verification/invites"),
      api<{ items: unknown[] }>("/feed/posts", { params: { mine: "true", limit: 1 } }),
      api<unknown[]>("/verification/requests", { params: { status: "pending", limit: 50 } }),
    ]);
    setProgress({
      invites: invitesRes.status === "fulfilled" ? invitesRes.value.length : 0,
      myPosts: postsRes.status === "fulfilled" ? postsRes.value.items.length : 0,
      pendingVouches: requestsRes.status === "fulfilled" ? requestsRes.value.length : 0,
    });
  }, []);

  useEffect(() => {
    if (!tree) return;
    loadProgress();
  }, [tree?.tree_id, tree?.stats.total_nodes, tree?.stats.claimed_nodes, loadProgress]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const welcome = params.get("welcome") === "1";

  if (memberships.length === 0 && !loading) {
    return (
      <div className="shell">
        <div className="state-card state-card--wide">
          <span className="state-card__icon"><LockIcon size={24} /></span>
          <h1>Family tree</h1>
          <p className="muted">
            Only members can open a family tree. Explore public houses or start your own.
          </p>
          <div className="state-card__actions">
            <Link to="/atlas" className="btn btn--primary">Explore families</Link>
            <Link to="/" className="btn btn--ghost">Home</Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="skeleton" style={{ height: 110, borderRadius: 12, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 150, borderRadius: 12, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 420, borderRadius: 12 }} />
      </div>
    );
  }

  if (error || !tree) {
    return (
      <div className="shell">
        <div className="state-card state-card--error" role="alert">
          <span className="state-card__icon"><LockIcon size={24} /></span>
          <h3>Couldn’t open the tree</h3>
          <p className="muted">{error || "Please try again."}</p>
          <button type="button" className="btn btn--primary" onClick={() => load()}>Try again</button>
        </div>
      </div>
    );
  }

  const viewerNode =
    tree.nodes.find((node) => node.is_you) ??
    tree.nodes.find((node) => node.id === tree.viewer_node_id);
  const genLabel =
    viewerNode?.generation === 0
      ? "Root"
      : viewerNode?.generation != null
        ? `Generation ${viewerNode.generation}`
        : null;

  const checklist = [
    {
      key: "story",
      title: "Add your house story",
      body: "Add a motto, hometown or origin story.",
      done: !!(tree.motto || tree.origin_story || tree.description),
      actionLabel: "Edit family profile",
      action: (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => setShowEditProfile(true)}
        >
          {tree.motto || tree.origin_story || tree.description ? "Edit" : "Add story"}
        </button>
      ),
    },
    {
      key: "invite",
      title: "Invite relatives",
      body: "Create a place on the tree and send a link.",
      done: progress.invites > 0 || tree.stats.claimed_nodes > 1,
      actionLabel: "Invite family",
      action: (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowInvite(true)}>
          Invite
        </button>
      ),
    },
    {
      key: "post",
      title: "Share a post",
      body: "Start the family archive.",
      done: progress.myPosts > 0,
      actionLabel: "Share a post",
      action: (
        <Link to="/" className="btn btn--ghost btn--sm">
          New post
        </Link>
      ),
    },
    {
      key: "atlas",
      title: "Set house visibility",
      body: "Keep it private or show it on the Atlas.",
      done: tree.visibility === "public",
      actionLabel: "House visibility",
      action: (
        <Link to="/settings?tab=house" className="btn btn--ghost btn--sm">
          {tree.visibility === "public" ? "Public settings" : "Open to Atlas"}
        </Link>
      ),
    },
  ];
  const doneCount = checklist.filter((item) => item.done).length;
  const allDone = doneCount === checklist.length;

  return (
    <div className="shell tree-page">
      {welcome && (
        <div className="notice notice--gold welcome-banner">
          <span className="notice__icon"><PlusIcon size={19} /></span>
          <div>
            <b>Welcome! Your house is ready.</b>
            <p className="small muted">Start with your story, then invite relatives.</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss welcome message"
            onClick={() => setParams({}, { replace: true })}
          >
            ×
          </button>
        </div>
      )}

      {tree.viewer_is_admin && progress.pendingVouches > 0 && (
        <div className="notice notice--green">
          <span className="notice__icon"><ShieldIcon size={20} /></span>
          <div>
            <b>
              {progress.pendingVouches} {progress.pendingVouches === 1 ? "relative is" : "relatives are"} waiting for a vouch.
            </b>
            <p className="small muted">The keeper and one other member must approve each request.</p>
          </div>
          <Link to="/lobby" className="btn btn--primary btn--sm">
            View requests
          </Link>
        </div>
      )}

      <div className="page-head tree-head">
        <div className="lineage-hero__top">
          <div style={{ position: "relative" }}>
            {tree.photo_thumb_url ? (
              <img
                src={tree.photo_thumb_url}
                alt={tree.name}
                className="tree-head__photo"
              />
            ) : (
              <span className="avatar tree-head__photo tree-head__photo--letter">
                {tree.name.replace(/^(The )/i, "").split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase()}
              </span>
            )}
            {tree.viewer_is_admin && (
              <button
                type="button"
                className="btn btn--subtle btn--sm tree-head__edit"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? "…" : "Edit photo"}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(event) => event.target.files?.[0] && changeHousePhoto(event.target.files[0])}
            />
          </div>
          <div>
            <p className="eyebrow">Family tree</p>
            <h1>{tree.name}</h1>
            {tree.motto && <p className="lineage-hero__motto">“{tree.motto}”</p>}
            {tree.description && <p className="small muted tree-head__description">{tree.description}</p>}
            {!tree.viewer_has_full_access && tree.viewer_access_branch && (
              <p className="tree-scope-label small">
                Branch access · {tree.viewer_access_branch.full_name} and descendants
              </p>
            )}
            {viewerNode && (
              <p className="small muted tree-head__you">
                You: <b>{viewerNode.full_name}</b>{genLabel ? ` · ${genLabel}` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="lineage-hero__stats">
          <span className="lineage-stat"><b>{tree.stats.generations}</b> generations</span>
          <span className="lineage-stat"><b>{tree.stats.total_nodes}</b> people</span>
          <span className="lineage-stat"><b>{tree.stats.branches}</b> branches</span>
          {tree.stats.unclaimed_nodes > 0 && (
            <span className="lineage-stat lineage-stat--accent">{tree.stats.unclaimed_nodes} open places</span>
          )}
        </div>

        <div className="tree-head__actions">
          {tree.viewer_is_admin && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setShowEditProfile(true)}
            >
              <PencilIcon size={16} /> Edit family
            </button>
          )}
          {(tree.viewer_has_full_access || tree.viewer_is_admin) && (
            <button
              type="button"
              className={`btn ${tree.viewer_is_admin ? "btn--ghost" : "btn--primary"}`}
              onClick={() => setShowInvite(true)}
            >
              <PlusIcon size={16} /> Invite family
            </button>
          )}
          <Link to="/lobby" className="btn btn--ghost">
            <ShieldIcon size={16} /> Requests
            {progress.pendingVouches > 0 && <span className="badge badge--danger">{progress.pendingVouches}</span>}
          </Link>
          {tree.viewer_is_admin && (
            <Link to="/settings?tab=house" className="btn btn--ghost">
              <SettingsIcon size={16} /> Settings
            </Link>
          )}
          {tree.visibility === "public" && (
            <Link to={`/families/${tree.slug}`} className="btn btn--ghost">
              Public page
            </Link>
          )}
        </div>
      </div>

      {tree.viewer_is_admin && (
        <section className={`card checklist ${allDone ? "checklist--complete" : ""}`}>
          <div className="checklist__head">
            <div>
              <p className="eyebrow">Keeper checklist</p>
              <h2>{allDone ? "House setup complete" : "Set up your house"}</h2>
              <p className="small muted">
                {allDone ? "Everything is set." : `${doneCount} of ${checklist.length} steps done.`}
              </p>
            </div>
            <div className="checklist__progress" aria-label={`${doneCount} of ${checklist.length} steps complete`}>
              <span><b>{doneCount}</b>/{checklist.length}</span>
              <div className="progress-bar" aria-hidden="true">
                <i style={{ width: `${(doneCount / checklist.length) * 100}%` }} />
              </div>
            </div>
          </div>
          <ol className="checklist__items">
            {checklist.map((item) => (
              <li key={item.key} className={item.done ? "done" : ""}>
                <span className="checklist__mark" aria-hidden="true">
                  {item.done ? <CheckIcon size={15} /> : null}
                </span>
                <div className="checklist__item-body">
                  <b>{item.title}</b>
                  <p className="small muted">{item.body}</p>
                </div>
                <span className="checklist__action">{item.action}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <FamilyTree
        tree={tree}
        viewerNodeId={tree.viewer_node_id}
        selectedId={selected}
        onSelect={setSelected}
      />

      {selected != null && (
        <NodeDrawer nodeId={selected} onClose={() => setSelected(null)} onChanged={() => load(false)} />
      )}

      {showInvite && (
        <InviteModal tree={tree} onClose={() => setShowInvite(false)} onChanged={() => load(false)} />
      )}

      {showEditProfile && tree.viewer_is_admin && (
        <FamilyProfileEditor
          tree={tree}
          onClose={() => setShowEditProfile(false)}
          onSaved={setTree}
        />
      )}
    </div>
  );
}
