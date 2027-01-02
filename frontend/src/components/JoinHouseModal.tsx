import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { generationPosition, lifespan } from "../lib/format";
import type {
  LobbyJoinResponse,
  PublicTreeNode,
  PublicTreePayload,
} from "../lib/types";
import { Modal } from "./Modal";
import { useToast } from "./Toast";
import { ShieldIcon } from "./icons";

interface JoinHouseModalProps {
  slug: string;
  familyName: string;
  tree?: PublicTreePayload | null;
  onClose: () => void;
}

/** Mirrors the server rule: gen-2+ places scope to their gen-1 branch. */
export function scopeAnchorForNode(
  node: PublicTreeNode,
  byId: Map<number, PublicTreeNode>
): PublicTreeNode {
  let current: PublicTreeNode | undefined = node;
  const visited = new Set<number>();
  while (current && current.generation > 1 && current.parent_node_id) {
    if (visited.has(current.id)) break;
    visited.add(current.id);
    const parent = byId.get(current.parent_node_id);
    if (!parent) break;
    current = parent;
  }
  if (current && current.generation === 1) return current;
  return node;
}

export function JoinHouseModal({
  slug,
  familyName,
  tree: initialTree = null,
  onClose,
}: JoinHouseModalProps) {
  const { applyToken } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [tree, setTree] = useState<PublicTreePayload | null>(initialTree);
  const [treeLoading, setTreeLoading] = useState(!initialTree);
  const [treeError, setTreeError] = useState("");
  const [nodeId, setNodeId] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialTree) {
      setTree(initialTree);
      setTreeLoading(false);
      return;
    }
    let active = true;
    setTreeLoading(true);
    setTreeError("");
    api<PublicTreePayload>(`/discover/families/${slug}/tree`)
      .then((res) => {
        if (active) setTree(res);
      })
      .catch((err) => {
        if (active) setTreeError(err instanceof Error ? err.message : "Could not load the family tree.");
      })
      .finally(() => {
        if (active) setTreeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialTree, slug]);

  const byId = useMemo(
    () => new Map((tree?.nodes ?? []).map((node) => [node.id, node])),
    [tree]
  );
  const openPlaces = useMemo(() => {
    if (!tree) return [];
    return tree.nodes
      .filter((node) => !node.claimed)
      .sort((a, b) => a.generation - b.generation || a.birth_order - b.birth_order);
  }, [tree]);
  const selectedNode = openPlaces.find((node) => String(node.id) === nodeId) ?? null;
  const selectedAnchor = selectedNode ? scopeAnchorForNode(selectedNode, byId) : null;

  async function requestJoin(event: FormEvent) {
    event.preventDefault();
    if (!nodeId) {
      setError("Choose your place on the tree.");
      return;
    }
    if (note.trim().length < 4) {
      setError("Tell the family how you’re related.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await api<LobbyJoinResponse>("/auth/lobby-attach", {
        method: "POST",
        body: { claimed_node_id: Number(nodeId), relationship_note: note.trim() },
      });
      applyToken(res);
      push("Request sent. The house keeper and one other member will review it.");
      navigate("/lobby");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t send the request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="join-title">
      <div className="modal__head">
        <div>
          <p className="eyebrow">Request to join</p>
          <h2 id="join-title">Join {familyName}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Choose your place on the tree and tell the family how you’re related. The house keeper
        and one other family member must approve your request. Your other houses stay unchanged.
      </p>

      {treeLoading ? (
        <div className="stack">
          <div className="skeleton" style={{ height: 42, borderRadius: 8 }} />
          <div className="skeleton" style={{ height: 96, borderRadius: 8 }} />
          <div className="skeleton" style={{ height: 42, borderRadius: 8 }} />
        </div>
      ) : treeError || !tree ? (
        <div className="form-error" role="alert">
          {treeError || "This house hasn’t shared its family tree yet. Ask a keeper to invite you."}
        </div>
      ) : (
        <form onSubmit={requestJoin} className="stack">
          <div className="field">
            <label htmlFor="join-node">Your place on the tree</label>
            <select
              id="join-node"
              className="select"
              value={nodeId}
              onChange={(event) => {
                setNodeId(event.target.value);
                setError("");
              }}
              required
              data-autofocus
            >
              <option value="">Choose an open place…</option>
              {openPlaces.map((node) => {
                const anchor = scopeAnchorForNode(node, byId);
                const scope =
                  anchor.generation === 0 ? "whole house" : `${anchor.full_name} branch`;
                return (
                  <option key={node.id} value={node.id}>
                    {node.full_name}
                    {node.spouse_name ? ` & ${node.spouse_name}` : ""} —{" "}
                    {generationPosition(node.generation)}
                    {lifespan(node) ? ` (${lifespan(node)})` : ""} · {scope}
                  </option>
                );
              })}
            </select>
            <span className="field__hint">
              {openPlaces.length === 0
                ? "All places are claimed. Ask a keeper to add you."
                : `${openPlaces.length} open ${openPlaces.length === 1 ? "place" : "places"}.`}
            </span>
          </div>

          {selectedNode && selectedAnchor && (
            <div className="join-scope" role="note">
              <span className="join-scope__icon">
                <ShieldIcon size={16} />
              </span>
              <div>
                {selectedAnchor.generation === 0 ? (
                  <>
                    <b>Whole-house place</b>
                    <p className="small muted">
                      You’ll join at the root and can see the full family house after approval.
                    </p>
                  </>
                ) : (
                  <>
                    <b>{selectedAnchor.full_name} branch access</b>
                    <p className="small muted">
                      After approval, your membership is limited to {selectedAnchor.full_name}
                      {selectedAnchor.spouse_name ? ` & ${selectedAnchor.spouse_name}` : ""} and
                      their descendants. Other branches stay private.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="join-note">How are you related?</label>
            <textarea
              id="join-note"
              className="textarea"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. I’m the daughter of Samuel and granddaughter of Chukwuma…"
              maxLength={600}
              required
            />
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={submitting || openPlaces.length === 0}
            >
              {submitting ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
