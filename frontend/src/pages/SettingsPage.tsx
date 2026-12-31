import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { TreePayload, UserProfile } from "../lib/types";
import { useToast } from "../components/Toast";

const THEMES = ["ochre", "olive", "terracotta", "midnight", "rose", "tide", "plum"];

type Tab = "profile" | "account" | "house";

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const { push } = useToast();
  const [tab, setTab] = useState<Tab>("profile");

  const [profile, setProfile] = useState({ full_name: user?.full_name ?? "", bio: user?.bio ?? "", hometown: user?.hometown ?? "" });
  const [saving, setSaving] = useState(false);

  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwSaving, setPwSaving] = useState(false);

  const [house, setHouse] = useState({ name: "", hometown: "", founded_year: "", motto: "", origin_story: "", visibility: "private" as "private" | "public", cover_theme: "ochre" });
  const [houseSaving, setHouseSaving] = useState(false);

  const isAdmin = !!user?.is_admin;

  useEffect(() => {
    if (!isAdmin) return;
    api<TreePayload>("/tree")
      .then((t) =>
        setHouse({
          name: t.name,
          hometown: t.hometown ?? "",
          founded_year: t.founded_year ? String(t.founded_year) : "",
          motto: t.motto ?? "",
          origin_story: t.origin_story ?? "",
          visibility: t.visibility,
          cover_theme: t.cover_theme,
        })
      )
      .catch(() => {});
  }, [isAdmin]);

  async function saveProfile() {
    setSaving(true);
    try {
      const me = await api<UserProfile>("/auth/me", {
        method: "PATCH",
        body: {
          full_name: profile.full_name,
          bio: profile.bio || null,
          hometown: profile.hometown || null,
        },
      });
      setUser(me);
      push("Profile saved.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not save your profile.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    setPwSaving(true);
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: { current_password: pw.current, new_password: pw.next },
      });
      setPw({ current: "", next: "" });
      push("Password updated.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not change the password.", "error");
    } finally {
      setPwSaving(false);
    }
  }

  async function saveHouse() {
    setHouseSaving(true);
    try {
      const t = await api<TreePayload>("/tree/settings", {
        method: "PATCH",
        body: {
          name: house.name,
          hometown: house.hometown || null,
          founded_year: house.founded_year ? Number(house.founded_year) : null,
          motto: house.motto || null,
          origin_story: house.origin_story || null,
          visibility: house.visibility,
          cover_theme: house.cover_theme,
        },
      });
      setHouse({
        name: t.name,
        hometown: t.hometown ?? "",
        founded_year: t.founded_year ? String(t.founded_year) : "",
        motto: t.motto ?? "",
        origin_story: t.origin_story ?? "",
        visibility: t.visibility,
        cover_theme: t.cover_theme,
      });
      push("House settings saved.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not save the house settings.", "error");
    } finally {
      setHouseSaving(false);
    }
  }

  return (
    <div className="shell">
      <div className="page-head">
        <h1>Settings</h1>
        <p>Manage your profile, account and family house.</p>
      </div>

      <div className="settings-grid">
        <nav className="settings-nav">
          <button className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>
            Profile
          </button>
          <button className={tab === "account" ? "active" : ""} onClick={() => setTab("account")}>
            Account
          </button>
          {isAdmin && (
            <button className={tab === "house" ? "active" : ""} onClick={() => setTab("house")}>
              Family house
            </button>
          )}
        </nav>

        <div>
          {tab === "profile" && (
            <div className="panel">
              <h3 style={{ fontSize: 18, marginBottom: 16 }}>Profile</h3>
              <div className="field">
                <label>Full name</label>
                <input className="input" value={profile.full_name} onChange={(e) => setProfile((p) => ({ ...p, full_name: e.target.value }))} />
              </div>
              <div className="field">
                <label>Hometown</label>
                <input className="input" value={profile.hometown} onChange={(e) => setProfile((p) => ({ ...p, hometown: e.target.value }))} placeholder="Where your story begins" />
              </div>
              <div className="field">
                <label>Bio</label>
                <textarea className="textarea" value={profile.bio} onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))} placeholder="A little about you" />
              </div>
              <button className="btn btn--primary" onClick={saveProfile} disabled={saving}>
                {saving ? "Saving…" : "Save profile"}
              </button>
            </div>
          )}

          {tab === "account" && (
            <div className="panel">
              <h3 style={{ fontSize: 18, marginBottom: 16 }}>Account</h3>
              <div className="stat-row">
                <span>Email</span>
                <b>{user?.email}</b>
              </div>
              <div className="stat-row">
                <span>Role</span>
                <b>{user?.is_admin ? "Tree admin" : user?.is_verified ? "Family member" : user?.is_explorer ? "Explorer" : "In review"}</b>
              </div>
              <div className="stat-row" style={{ marginBottom: 18 }}>
                <span>Member since</span>
                <b>{user?.created_at ? new Date(user.created_at).toLocaleDateString() : "—"}</b>
              </div>

              <h3 style={{ fontSize: 16, margin: "18px 0 12px" }}>Change password</h3>
              <div className="field">
                <label>Current password</label>
                <input className="input" type="password" value={pw.current} onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} />
              </div>
              <div className="field">
                <label>New password</label>
                <input className="input" type="password" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} placeholder="At least 8 characters, a letter and a number" />
              </div>
              <button className="btn btn--primary" onClick={changePassword} disabled={pwSaving || !pw.current || !pw.next}>
                {pwSaving ? "Updating…" : "Update password"}
              </button>

              <div style={{ marginTop: 28, borderTop: "1px solid var(--border)", paddingTop: 20 }}>
                <button className="btn btn--danger btn--block" onClick={logout}>
                  Log out
                </button>
              </div>
            </div>
          )}

          {tab === "house" && isAdmin && (
            <div className="panel">
              <h3 style={{ fontSize: 18, marginBottom: 16 }}>Family house</h3>
              <div className="field">
                <label>House name</label>
                <input className="input" value={house.name} onChange={(e) => setHouse((h) => ({ ...h, name: e.target.value }))} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label>Home town</label>
                  <input className="input" value={house.hometown} onChange={(e) => setHouse((h) => ({ ...h, hometown: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Founded year</label>
                  <input className="input" type="number" value={house.founded_year} onChange={(e) => setHouse((h) => ({ ...h, founded_year: e.target.value }))} />
                </div>
              </div>
              <div className="field">
                <label>Motto</label>
                <input className="input" value={house.motto} onChange={(e) => setHouse((h) => ({ ...h, motto: e.target.value }))} />
              </div>
              <div className="field">
                <label>Origin story</label>
                <textarea className="textarea" value={house.origin_story} onChange={(e) => setHouse((h) => ({ ...h, origin_story: e.target.value }))} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label>Visibility</label>
                  <select className="select" value={house.visibility} onChange={(e) => setHouse((h) => ({ ...h, visibility: e.target.value as "private" | "public" }))}>
                    <option value="private">Private</option>
                    <option value="public">Public (listed in the Atlas)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Cover mood</label>
                  <select className="select" value={house.cover_theme} onChange={(e) => setHouse((h) => ({ ...h, cover_theme: e.target.value }))}>
                    {THEMES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button className="btn btn--primary" onClick={saveHouse} disabled={houseSaving}>
                {houseSaving ? "Saving…" : "Save house settings"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
