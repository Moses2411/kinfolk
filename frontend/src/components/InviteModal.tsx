import { useMemo, useState } from "react";
import { api } from "../lib/api";
import type { TreePayload } from "../lib/types";
import { ShieldIcon } from "./icons";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

interface InviteModalProps {
  tree: TreePayload;
  onClose: () => void;
  onChanged?: () => void;
}

interface Created {
  nodeName: string;
  url: string;
}

const GENDERS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

export function InviteModal({ tree, onClose, onChanged }: InviteModalProps) {
  const { push } = useToast();
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const [newForm, setNewForm] = useState({
    parent_id: "",
    name: "",
    gender: "other",
    birth_order: "",
    spouse_name: "",
    is_twin: false,
    relationship: "",
    story: "",
  });

  const invitable = tree.nodes.filter((n) => n.can_invite && !n.claimed);

  // Nodes under which the viewer is allowed to add a new person.
  const allowedParents = useMemo(() => {
    const viewerNodeId = tree.viewer_node_id;
    const all = new Set(tree.nodes.map((n) => n.id));
    if (tree.viewer_is_admin) return all;
    if (!viewerNodeId) return new Set<number>();
    const set = new Set<number>([viewerNodeId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of tree.nodes) {
        if (n.parent_node_id && set.has(n.parent_node_id) && !set.has(n.id)) {
          set.add(n.id);
          changed = true;
        }
      }
    }
    return set;
  }, [tree]);

  const parentOptions = useMemo(
    () => tree.nodes.filter((n) => allowedParents.has(n.id)).sort((a, b) => a.generation - b.generation || a.birth_order - b.birth_order),
    [tree, allowedParents]
  );

  const genLabel = (g: number) => (g === 0 ? "The roots" : g === 1 ? "The first branches" : `Generation ${g + 1}`);

  async function createExisting(nodeId: number, nodeName: string) {
    setCreating(true);
    try {
      const res = await api<{ invite_url: string }>("/verification/invites", {
        method: "POST",
        body: { family_node_id: nodeId },
      });
      setCreated({ nodeName, url: res.invite_url });
      onChanged?.();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not create the invitation.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function createNew() {
    if (!newForm.parent_id || !newForm.name.trim()) return;
    setCreating(true);
    try {
      const res = await api<{ invite_url: string; family_node: { full_name: string } }>("/verification/invites", {
        method: "POST",
        body: {
          new_place_parent_id: Number(newForm.parent_id),
          new_place_name: newForm.name.trim(),
          new_place_gender: newForm.gender,
          new_place_birth_order: newForm.birth_order ? Number(newForm.birth_order) : undefined,
          new_place_spouse_name: newForm.spouse_name.trim() || undefined,
          new_place_is_twin: newForm.is_twin,
          invited_relationship: newForm.relationship.trim() || undefined,
          invitation_story: newForm.story.trim() || undefined,
        },
      });
      setCreated({ nodeName: res.family_node?.full_name ?? newForm.name.trim(), url: res.invite_url });
      onChanged?.();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not create the invitation.", "error");
    } finally {
      setCreating(false);
    }
  }

  const message = created
    ? `You're invited to join the ${tree.name} family tree on KinFolk. Claim your place here: ${created.url}`
    : "";
  const encMessage = encodeURIComponent(message);
  const encSubject = encodeURIComponent(`You're invited to the ${tree.name} family tree`);

  return (
    <Modal onClose={onClose} labelledBy="invite-title">
        <div className="modal__head">
          <div>
            <p className="eyebrow"><ShieldIcon size={14} /> Family only</p>
            <h2 id="invite-title">Invite your family</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <p className="muted small" style={{ marginBottom: 14 }}>
          Place them exactly where they belong on the tree, then send the link. Only the person who
          claims it can see inside your house.
        </p>

        {created ? (
          <div>
            <div className="panel" style={{ marginBottom: 16, background: "var(--primary-soft)" }}>
              <p className="small muted">Invitation created for</p>
              <p style={{ fontWeight: 700, fontSize: 17 }}>{created.nodeName}</p>
              <input className="input" readOnly value={created.url} onFocus={(e) => e.currentTarget.select()} style={{ margin: "10px 0" }} />
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              <button className="btn btn--primary btn--block" onClick={() => navigator.clipboard.writeText(created.url).then(() => push("Link copied."))}>
                Copy link
              </button>
              <button className="btn btn--ghost btn--block" onClick={() => window.open(`https://wa.me/?text=${encMessage}`, "_blank")}>
                Share on WhatsApp
              </button>
              <button className="btn btn--ghost btn--block" onClick={() => window.open(`sms:?body=${encMessage}`, "_self")}>
                Send by text (SMS)
              </button>
              <button className="btn btn--ghost btn--block" onClick={() => window.open(`mailto:?subject=${encSubject}&body=${encMessage}`, "_self")}>
                Send by email
              </button>
              <button className="btn btn--subtle btn--block" onClick={() => setCreated(null)}>
                Invite someone else
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="segmented" style={{ width: "100%", marginBottom: 16 }}>
              <button className={mode === "existing" ? "active" : ""} style={{ flex: 1 }} onClick={() => setMode("existing")}>
                Existing place
              </button>
              <button className={mode === "new" ? "active" : ""} style={{ flex: 1 }} onClick={() => setMode("new")}>
                New person
              </button>
            </div>

            {mode === "existing" ? (
              invitable.length === 0 ? (
                <div className="empty" style={{ border: "none", padding: 20 }}>
                  <h3 style={{ fontSize: 17 }}>Every place is already claimed</h3>
                  <p>Add a new person beneath your branch, then invite them.</p>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "55vh", overflowY: "auto" }}>
                  {[0, 1, 2, 3].map((gen) => {
                    const nodes = invitable.filter((n) => n.generation === gen);
                    if (!nodes.length) return null;
                    return (
                      <div key={gen}>
                        <p className="small muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em", margin: "8px 0 4px" }}>
                          {genLabel(gen)}
                        </p>
                        {nodes.map((node) => (
                          <div className="rel-row" key={node.id} style={{ alignItems: "center" }}>
                            <span>
                              {node.full_name}
                              {node.spouse_name ? ` · with ${node.spouse_name}` : ""}
                            </span>
                            <button className="btn btn--primary btn--sm" onClick={() => createExisting(node.id, node.full_name)} disabled={creating}>
                              {creating ? "…" : "Invite"}
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Their parent (where they sit)</label>
                  <select className="select" value={newForm.parent_id} onChange={(e) => setNewForm((f) => ({ ...f, parent_id: e.target.value }))}>
                    <option value="">Choose a parent…</option>
                    {parentOptions.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.full_name} — {genLabel(n.generation)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Their name</label>
                  <input className="input" value={newForm.name} onChange={(e) => setNewForm((f) => ({ ...f, name: e.target.value }))} placeholder="Full name" />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Partner or spouse (optional)</label>
                  <input
                    className="input"
                    value={newForm.spouse_name}
                    onChange={(e) => setNewForm((f) => ({ ...f, spouse_name: e.target.value }))}
                    placeholder="e.g. Adaeze Okonkwo"
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Gender</label>
                    <select className="select" value={newForm.gender} onChange={(e) => setNewForm((f) => ({ ...f, gender: e.target.value }))}>
                      {GENDERS.map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Birth order (optional)</label>
                    <input className="input" type="number" min={1} max={99} value={newForm.birth_order} onChange={(e) => setNewForm((f) => ({ ...f, birth_order: e.target.value }))} />
                  </div>
                </div>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={newForm.is_twin}
                    onChange={(e) => setNewForm((f) => ({ ...f, is_twin: e.target.checked }))}
                  />
                  <span>
                    <b>Twin</b>
                    <small>Mark this place as part of a twin pair.</small>
                  </span>
                </label>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Who are they to the family? (optional)</label>
                  <input className="input" value={newForm.relationship} onChange={(e) => setNewForm((f) => ({ ...f, relationship: e.target.value }))} placeholder="e.g. My younger brother" />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Welcome story (optional)</label>
                  <textarea className="textarea" value={newForm.story} onChange={(e) => setNewForm((f) => ({ ...f, story: e.target.value }))} placeholder="A line about the place you're keeping for them…" />
                </div>
                <button className="btn btn--primary btn--block" onClick={createNew} disabled={creating || !newForm.parent_id || !newForm.name.trim()}>
                  {creating ? "Creating…" : "Create invitation"}
                </button>
              </div>
            )}
          </>
        )}
    </Modal>
  );
}
