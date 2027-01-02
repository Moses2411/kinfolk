import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { UserProfile } from "../lib/types";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

const THEMES = ["ochre", "olive", "terracotta", "midnight", "rose", "tide", "plum"];

const PLACES = [
  { value: 0, label: "I am the root (founding ancestor)" },
  { value: 1, label: "I am a child of the root" },
  { value: 2, label: "I am a grandchild" },
  { value: 3, label: "I am a great-grandchild" },
];

interface FoundHouseModalProps {
  onClose: () => void;
  onCreated: (slug: string) => void;
}

export function FoundHouseModal({ onClose, onCreated }: FoundHouseModalProps) {
  const { user, setUser, switchHouse } = useAuth();
  const isAdditional = (user?.memberships ?? []).length > 0;
  const { push } = useToast();
  const [form, setForm] = useState({
    name: "",
    hometown: "",
    founded_year: "",
    motto: "",
    origin_story: "",
    cover_theme: "ochre",
    root_name: "",
    partner_name: "",
    generation: 0,
    birth_order: "1",
    parent_name: "",
  });
  const [busy, setBusy] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ slug: string }>("/discover/families", {
        method: "POST",
        body: {
          name: form.name,
          hometown: form.hometown || undefined,
          founded_year: form.founded_year ? Number(form.founded_year) : undefined,
          motto: form.motto || undefined,
          origin_story: form.origin_story || undefined,
          cover_theme: form.cover_theme,
          root_name: form.root_name || undefined,
          partner_name: form.partner_name || undefined,
          generation: form.generation,
          birth_order: Number(form.birth_order) || 1,
          parent_name: form.parent_name || undefined,
        },
      });
      const me = await api<UserProfile>("/auth/me");
      setUser(me);
      switchHouse(res.slug);
      push(`Welcome, keeper — ${form.name} is now your family house.`);
      onCreated(res.slug);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not found the house.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="found-house-title">
      <div className="modal__head">
        <div>
          <p className="eyebrow">{isAdditional ? "Another branch" : "A new house"}</p>
          <h2 id="found-house-title">{isAdditional ? "Found another family house" : "Found a family house"}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button>
      </div>
      <p className="muted small" style={{ marginBottom: 18 }}>
        You'll become this house's keeper and can grow its tree — then invite your family in.
      </p>
      <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="found-name">Family name</label>
            <input id="found-name" className="input" value={form.name} onChange={(e) => update("name", e.target.value)} required minLength={3} placeholder="e.g. The Adeyemi Family" data-autofocus />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div className="field">
              <label>Home town</label>
              <input className="input" value={form.hometown} onChange={(e) => update("hometown", e.target.value)} placeholder="e.g. Lagos, Nigeria" />
            </div>
            <div className="field">
              <label>Founded year</label>
              <input className="input" type="number" value={form.founded_year} onChange={(e) => update("founded_year", e.target.value)} placeholder="e.g. 1962" />
            </div>
          </div>

          <div className="field">
            <label>Your place in the family</label>
            <select
              className="select"
              value={form.generation}
              onChange={(e) => setForm((f) => ({ ...f, generation: Number(e.target.value) }))}
            >
              {PLACES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {form.generation > 0 && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label>Your birth order</label>
                  <input className="input" type="number" min={1} max={99} value={form.birth_order} onChange={(e) => update("birth_order", e.target.value)} />
                </div>
                <div className="field">
                  <label>Your parent's name (optional)</label>
                  <input className="input" value={form.parent_name} onChange={(e) => update("parent_name", e.target.value)} placeholder="e.g. Father / Mother" />
                </div>
              </div>
              <p className="small muted" style={{ margin: "-4px 0 12px" }}>
                Placeholder ancestors are created above you — rename them anytime from their record.
              </p>
            </>
          )}

          <div className="field">
            <label>Motto (optional)</label>
            <input className="input" value={form.motto} onChange={(e) => update("motto", e.target.value)} placeholder="A short line the family lives by" />
          </div>
          <div className="field">
            <label>Origin story (optional)</label>
            <textarea className="textarea" value={form.origin_story} onChange={(e) => update("origin_story", e.target.value)} placeholder="A short note about your family" />
          </div>
          <div className="field">
            <label>Cover mood</label>
            <select className="select" value={form.cover_theme} onChange={(e) => update("cover_theme", e.target.value)}>
              {THEMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div className="field">
              <label>Your name on the tree</label>
              <input className="input" value={form.root_name} onChange={(e) => update("root_name", e.target.value)} placeholder={user?.full_name} />
            </div>
            <div className="field">
              <label>Partner (optional)</label>
              <input className="input" value={form.partner_name} onChange={(e) => update("partner_name", e.target.value)} />
            </div>
          </div>
          <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
            {busy ? "Founding…" : isAdditional ? "Found another house" : "Found the house"}
          </button>
        </form>
    </Modal>
  );
}
