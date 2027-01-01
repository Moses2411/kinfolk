import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { lifespan, timeAgo } from "../lib/format";
import type { NodeDetail } from "../lib/types";
import { PencilIcon, PersonIcon, PlusIcon } from "./icons";
import { useToast } from "./Toast";

function isElderly(node: { death_year?: number | null; birth_year?: number | null; generation: number }): boolean {
  if (node.death_year) return true;
  if (node.birth_year) return new Date().getFullYear() - node.birth_year >= 65;
  return node.generation === 0;
}

interface NodeDrawerProps {
  nodeId: number;
  onClose: () => void;
  onChanged?: () => void;
}

const EMPTY_RELATIVE = {
  full_name: "",
  gender: "other",
  birth_order: "",
  is_twin: false,
  notes: "",
};

export function NodeDrawer({ nodeId, onClose, onChanged }: NodeDrawerProps) {
  const { user, activeHouse, refreshUser } = useAuth();
  const { push } = useToast();
  const [detail, setDetail] = useState<NodeDetail | null>(null);
  const [error, setError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteDraft, setInviteDraft] = useState({ relationship: "", story: "", question: "", answer: "" });
  const [inviteLink, setInviteLink] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({
    full_name: "",
    gender: "other",
    birth_order: "",
    spouse_name: "",
    birth_year: "",
    death_year: "",
    life_story: "",
    notes: "",
    is_twin: false,
  });

  const [addingRelative, setAddingRelative] = useState(false);
  const [savingRelative, setSavingRelative] = useState(false);
  const [relativeError, setRelativeError] = useState("");
  const [relativeForm, setRelativeForm] = useState({ ...EMPTY_RELATIVE });

  const membership = detail
    ? (user?.memberships ?? []).find((item) => item.tree_id === detail.node.tree_id) ??
      (user?.memberships ?? []).find((item) => item.tree_slug === activeHouse) ??
      null
    : null;
  const isKeeper = membership?.role === "tree_admin";

  useEffect(() => {
    setDetail(null);
    setError("");
    setInviteLink("");
    setInviting(false);
    setEditing(false);
    setEditError("");
    setAddingRelative(false);
    setRelativeError("");
    setRelativeForm({ ...EMPTY_RELATIVE });
    api<NodeDetail>(`/tree/nodes/${nodeId}`)
      .then(setDetail)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load this member."));
  }, [nodeId]);

  async function createInvite() {
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = { family_node_id: nodeId };
      if (inviteDraft.relationship.trim()) body.invited_relationship = inviteDraft.relationship.trim();
      if (inviteDraft.story.trim()) body.invitation_story = inviteDraft.story.trim();
      if (inviteDraft.question.trim() && inviteDraft.answer.trim()) {
        body.kinship_challenge_question = inviteDraft.question.trim();
        body.kinship_challenge_answer = inviteDraft.answer.trim();
      }
      const res = await api<{ invite_url: string; token: string }>("/verification/invites", {
        method: "POST",
        body,
      });
      setInviteLink(res.invite_url);
      push("Invitation created.");
      onChanged?.();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not create the invitation.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  function beginEdit() {
    if (!detail) return;
    setAddingRelative(false);
    setRelativeError("");
    setEditError("");
    setEditForm({
      full_name: detail.node.full_name,
      gender: detail.node.gender ?? "other",
      birth_order: String(detail.node.birth_order ?? ""),
      spouse_name: detail.node.spouse_name ?? "",
      birth_year: detail.node.birth_year ? String(detail.node.birth_year) : "",
      death_year: detail.node.death_year ? String(detail.node.death_year) : "",
      life_story: detail.node.life_story ?? "",
      notes: detail.node.notes ?? "",
      is_twin: Boolean(detail.node.is_twin),
    });
    setEditing(true);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    if (!editForm.full_name.trim()) {
      setEditError("The place needs a name.");
      return;
    }
    if (isKeeper && editForm.birth_order.trim()) {
      const order = Number(editForm.birth_order);
      if (!Number.isInteger(order) || order < 1) {
        setEditError("Birth order must be a whole number of 1 or more.");
        return;
      }
    }
    setSavingEdit(true);
    setEditError("");
    try {
      const payload: Record<string, unknown> = {
        full_name: editForm.full_name.trim(),
        spouse_name: editForm.spouse_name.trim() || null,
        birth_year: editForm.birth_year ? Number(editForm.birth_year) : null,
        death_year: editForm.death_year ? Number(editForm.death_year) : null,
        life_story: editForm.life_story.trim() || null,
        notes: editForm.notes.trim() || null,
      };
      if (isKeeper) {
        payload.gender = editForm.gender;
        payload.is_twin = editForm.is_twin;
        if (editForm.birth_order.trim()) payload.birth_order = Number(editForm.birth_order);
      }
      const updated = await api<NodeDetail>(`/tree/nodes/${nodeId}`, {
        method: "PATCH",
        body: payload,
      });
      setDetail(updated);
      setEditing(false);
      await refreshUser();
      onChanged?.();
      push("Place updated.");
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not update this place.");
    } finally {
      setSavingEdit(false);
    }
  }

  function beginAddRelative() {
    setEditing(false);
    setEditError("");
    setRelativeError("");
    setRelativeForm({ ...EMPTY_RELATIVE });
    setAddingRelative(true);
  }

  async function addRelative(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    if (!relativeForm.full_name.trim()) {
      setRelativeError("Enter the relative's name.");
      return;
    }
    setSavingRelative(true);
    setRelativeError("");
    try {
      const parentName = detail.node.full_name;
      const created = await api<NodeDetail>(`/tree/nodes/${nodeId}/children`, {
        method: "POST",
        body: {
          full_name: relativeForm.full_name.trim(),
          gender: relativeForm.gender,
          birth_order: relativeForm.birth_order ? Number(relativeForm.birth_order) : undefined,
          is_twin: relativeForm.is_twin,
          notes: relativeForm.notes.trim() || undefined,
        },
      });
      setAddingRelative(false);
      setRelativeForm({ ...EMPTY_RELATIVE });
      onChanged?.();
      const refreshed = await api<NodeDetail>(`/tree/nodes/${nodeId}`).catch(() => null);
      if (refreshed) setDetail(refreshed);
      push(`${created.node.full_name} was added beneath ${parentName}.`);
    } catch (err) {
      setRelativeError(err instanceof Error ? err.message : "Could not add this relative.");
    } finally {
      setSavingRelative(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn drawer__close" onClick={onClose} aria-label="Close" style={{ position: "absolute" }}>
          ×
        </button>

        {error && <p className="form-error">{error}</p>}
        {!detail && !error && <p className="muted">Loading…</p>}

        {detail && (
          <>
            <div className="drawer__hero">
              <span className="avatar" style={{ width: 76, height: 76, fontSize: 26, background: "var(--surface-hover)", color: "var(--text-2)" }}>
                {detail.node.photo_thumb_url ? (
                  <img src={detail.node.photo_thumb_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                ) : (
                  <PersonIcon size={38} gender={detail.node.gender} elderly={isElderly(detail.node)} fill="var(--text-2)" />
                )}
              </span>
              <div className="drawer__title-row">
                <h2>
                  {detail.node.full_name}
                  {detail.node.is_twin ? " ✦" : ""}
                </h2>
                {!detail.node.claimed && <span className="badge badge--unclaimed">Unclaimed</span>}
              </div>
              <div className="drawer__relation">
                {detail.node.relationship === "you"
                  ? "This is you"
                  : detail.node.relationship
                    ? `Your ${detail.node.relationship}`
                    : detail.path.length > 1
                      ? detail.path
                          .map((step, i) => (i === 0 ? "You" : step.relation))
                          .join(" → ")
                      : ""}
              </div>
              <div className="small muted">
                {detail.node.generation === 0
                  ? "The roots"
                  : detail.node.generation === 1
                    ? "Branch"
                    : "Rising generation"}
                {lifespan(detail.node) ? ` · ${lifespan(detail.node)}` : ""}
                {detail.branch ? ` · ${detail.branch.full_name} branch` : ""}
              </div>
              {!detail.node.claimed && (
                <p className="drawer__unclaimed-note small muted">
                  This place is open — no one has claimed it yet. Invite the relative who belongs
                  here so they can make it their own.
                </p>
              )}
            </div>

            {(detail.viewer_can_manage || detail.can_add_child) && (
              <div className="drawer__actions">
                {detail.viewer_can_manage && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      if (editing) {
                        setEditing(false);
                        setEditError("");
                      } else {
                        beginEdit();
                      }
                    }}
                  >
                    <PencilIcon size={15} /> {editing ? "Close editor" : "Edit place"}
                  </button>
                )}
                {detail.can_add_child && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      if (addingRelative) {
                        setAddingRelative(false);
                        setRelativeError("");
                      } else {
                        beginAddRelative();
                      }
                    }}
                  >
                    <PlusIcon size={15} /> {addingRelative ? "Close" : "Add relative"}
                  </button>
                )}
              </div>
            )}

            {editing && (
              <section className="drawer-panel">
                <h3>Edit this place</h3>
                <form className="stack stack--tight" onSubmit={saveEdit}>
                  <div className="field">
                    <label htmlFor="node-edit-name">Full name</label>
                    <input
                      id="node-edit-name"
                      className="input"
                      value={editForm.full_name}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, full_name: event.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="node-edit-spouse">Partner or spouse</label>
                    <input
                      id="node-edit-spouse"
                      className="input"
                      value={editForm.spouse_name}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, spouse_name: event.target.value }))}
                      placeholder="Optional"
                      maxLength={120}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div className="field">
                      <label htmlFor="node-edit-birth">Birth year</label>
                      <input
                        id="node-edit-birth"
                        className="input"
                        type="number"
                        min={1000}
                        max={2200}
                        value={editForm.birth_year}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, birth_year: event.target.value }))}
                        placeholder="e.g. 1948"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="node-edit-death">Death year</label>
                      <input
                        id="node-edit-death"
                        className="input"
                        type="number"
                        min={1000}
                        max={2200}
                        value={editForm.death_year}
                        onChange={(event) => setEditForm((prev) => ({ ...prev, death_year: event.target.value }))}
                        placeholder="If remembered"
                      />
                    </div>
                  </div>
                  {isKeeper && (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        <div className="field">
                          <label htmlFor="node-edit-gender">Gender</label>
                          <select
                            id="node-edit-gender"
                            className="select"
                            value={editForm.gender}
                            onChange={(event) => setEditForm((prev) => ({ ...prev, gender: event.target.value }))}
                          >
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                            <option value="other">Other</option>
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="node-edit-order">Birth order</label>
                          <input
                            id="node-edit-order"
                            className="input"
                            type="number"
                            min={1}
                            max={999}
                            value={editForm.birth_order}
                            onChange={(event) => setEditForm((prev) => ({ ...prev, birth_order: event.target.value }))}
                          />
                        </div>
                      </div>
                      <label className="check-field">
                        <input
                          type="checkbox"
                          checked={editForm.is_twin}
                          onChange={(event) => setEditForm((prev) => ({ ...prev, is_twin: event.target.checked }))}
                        />
                        <span>
                          <b>Twin</b>
                          <small>Mark this place as part of a twin pair.</small>
                        </span>
                      </label>
                    </>
                  )}
                  <div className="field">
                    <label htmlFor="node-edit-story">Life story</label>
                    <textarea
                      id="node-edit-story"
                      className="textarea"
                      value={editForm.life_story}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, life_story: event.target.value }))}
                      placeholder="The story of this life, in their own words or yours…"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="node-edit-notes">Notes</label>
                    <textarea
                      id="node-edit-notes"
                      className="textarea"
                      value={editForm.notes}
                      onChange={(event) => setEditForm((prev) => ({ ...prev, notes: event.target.value }))}
                      placeholder="A memory, a place, a detail to keep…"
                    />
                  </div>
                  {editError && <p className="form-error" role="alert">{editError}</p>}
                  <div className="drawer__form-actions">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(false)} disabled={savingEdit}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn--primary btn--sm" disabled={savingEdit}>
                      {savingEdit ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {addingRelative && (
              <section className="drawer-panel">
                <h3>Add a relative</h3>
                <p className="small muted">
                  Add a new place directly beneath <b>{detail.node.full_name}</b>, then invite them
                  to claim it.
                </p>
                <form className="stack stack--tight" onSubmit={addRelative}>
                  <div className="field">
                    <label htmlFor="relative-name">Their full name</label>
                    <input
                      id="relative-name"
                      className="input"
                      value={relativeForm.full_name}
                      onChange={(event) => setRelativeForm((prev) => ({ ...prev, full_name: event.target.value }))}
                      placeholder="e.g. Ada Okonkwo"
                      required
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div className="field">
                      <label htmlFor="relative-gender">Gender</label>
                      <select
                        id="relative-gender"
                        className="select"
                        value={relativeForm.gender}
                        onChange={(event) => setRelativeForm((prev) => ({ ...prev, gender: event.target.value }))}
                      >
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="relative-order">Birth order</label>
                      <input
                        id="relative-order"
                        className="input"
                        type="number"
                        min={1}
                        max={99}
                        value={relativeForm.birth_order}
                        onChange={(event) => setRelativeForm((prev) => ({ ...prev, birth_order: event.target.value }))}
                        placeholder="Optional"
                      />
                    </div>
                  </div>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={relativeForm.is_twin}
                      onChange={(event) => setRelativeForm((prev) => ({ ...prev, is_twin: event.target.checked }))}
                    />
                    <span>
                      <b>Twin</b>
                      <small>Mark this place as part of a twin pair.</small>
                    </span>
                  </label>
                  <div className="field">
                    <label htmlFor="relative-notes">Notes</label>
                    <textarea
                      id="relative-notes"
                      className="textarea"
                      value={relativeForm.notes}
                      onChange={(event) => setRelativeForm((prev) => ({ ...prev, notes: event.target.value }))}
                      placeholder="Anything worth remembering about them…"
                    />
                  </div>
                  {relativeError && <p className="form-error" role="alert">{relativeError}</p>}
                  <div className="drawer__form-actions">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAddingRelative(false)} disabled={savingRelative}>
                      Cancel
                    </button>
                    <button type="submit" className="btn btn--primary btn--sm" disabled={savingRelative}>
                      {savingRelative ? "Adding…" : "Add to the tree"}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {detail.node.life_story && <p className="drawer__story">{detail.node.life_story}</p>}
            {!detail.node.life_story && detail.node.notes && <p className="drawer__story">{detail.node.notes}</p>}

            {(detail.spouse || detail.parents.length > 0) && (
              <section>
                <h3>Connections</h3>
                {detail.spouse && (
                  <div className="rel-row">
                    <span>{detail.spouse.relation}</span>
                    <b>{detail.spouse.full_name}</b>
                  </div>
                )}
                {detail.parents.map((parent) => (
                  <div className="rel-row" key={parent.full_name + parent.relation}>
                    <span>{parent.relation}</span>
                    <b>{parent.full_name}</b>
                  </div>
                ))}
              </section>
            )}

            {detail.children.length > 0 && (
              <section>
                <h3>Children</h3>
                {detail.children.map((child) => (
                  <div className="rel-row" key={child.full_name + child.relation}>
                    <span>{child.relation}</span>
                    <b>{child.full_name}</b>
                  </div>
                ))}
              </section>
            )}

            {detail.siblings.length > 0 && (
              <section>
                <h3>Siblings</h3>
                {detail.siblings.map((sibling) => (
                  <div className="rel-row" key={sibling.full_name + sibling.relation}>
                    <span>{sibling.relation}</span>
                    <b>{sibling.full_name}</b>
                  </div>
                ))}
              </section>
            )}

            {detail.recent_posts.length > 0 && (
              <section>
                <h3>Branch stories</h3>
                {detail.recent_posts.map((post) => (
                  <div className="rel-row" key={post.id}>
                    <span style={{ flex: 1, paddingRight: 8 }}>{post.title}</span>
                    <span className="muted small">{timeAgo(post.created_at)}</span>
                  </div>
                ))}
              </section>
            )}

            {detail.node.can_invite && !detail.node.claimed && (
              <section>
                <h3>Invite a family member</h3>
                {inviteLink ? (
                  <div>
                    <input className="input" readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} />
                    <button
                      className="btn btn--primary btn--sm btn--block"
                      onClick={() => navigator.clipboard.writeText(inviteLink).then(() => push("Link copied."))}
                    >
                      Copy invitation link
                    </button>
                  </div>
                ) : inviting ? (
                  <div>
                    <div className="field">
                      <label>Who are they to you?</label>
                      <input
                        className="input"
                        placeholder="e.g. My younger sister"
                        value={inviteDraft.relationship}
                        onChange={(e) => setInviteDraft((d) => ({ ...d, relationship: e.target.value }))}
                      />
                    </div>
                    <div className="field">
                      <label>Welcome story (optional)</label>
                      <textarea
                        className="textarea"
                        placeholder="A line about the place you are keeping for them…"
                        value={inviteDraft.story}
                        onChange={(e) => setInviteDraft((d) => ({ ...d, story: e.target.value }))}
                      />
                    </div>
                    <div className="field">
                      <label>Kinship question (optional)</label>
                      <input
                        className="input"
                        placeholder="e.g. What is our grandmother's name?"
                        value={inviteDraft.question}
                        onChange={(e) => setInviteDraft((d) => ({ ...d, question: e.target.value }))}
                      />
                      <input
                        className="input"
                        placeholder="Answer"
                        value={inviteDraft.answer}
                        onChange={(e) => setInviteDraft((d) => ({ ...d, answer: e.target.value }))}
                      />
                    </div>
                    <button className="btn btn--primary btn--sm btn--block" onClick={createInvite} disabled={submitting}>
                      {submitting ? "Creating…" : "Create invitation"}
                    </button>
                  </div>
                ) : (
                  <button className="btn btn--primary btn--sm btn--block" onClick={() => setInviting(true)}>
                    Invite someone to this place
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
