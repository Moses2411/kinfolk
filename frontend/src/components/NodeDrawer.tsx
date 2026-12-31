import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { lifespan, timeAgo } from "../lib/format";
import type { NodeDetail } from "../lib/types";
import { PersonIcon } from "./icons";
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

export function NodeDrawer({ nodeId, onClose, onChanged }: NodeDrawerProps) {
  const { push } = useToast();
  const [detail, setDetail] = useState<NodeDetail | null>(null);
  const [error, setError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteDraft, setInviteDraft] = useState({ relationship: "", story: "", question: "", answer: "" });
  const [inviteLink, setInviteLink] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDetail(null);
    setError("");
    setInviteLink("");
    setInviting(false);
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
              <h2>
                {detail.node.full_name}
                {detail.node.is_twin ? " ✦" : ""}
              </h2>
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
            </div>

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
