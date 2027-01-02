import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PasswordField } from "../components/PasswordField";
import { useToast } from "../components/Toast";
import {
  ArrowRightIcon,
  CheckIcon,
  FlagIcon,
  LockIcon,
  ShieldIcon,
  SparkIcon,
} from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { timeAgo } from "../lib/format";
import { applyColorMode, getColorMode, type ColorMode } from "../lib/theme";
import type {
  ModerationActionResponse,
  ModerationListResponse,
  ModerationReport,
  PasswordChangeResponse,
  TreePayload,
  UserProfile,
} from "../lib/types";

const THEMES = [
  { value: "ochre", label: "Ochre" },
  { value: "olive", label: "Olive" },
  { value: "terracotta", label: "Terracotta" },
  { value: "midnight", label: "Midnight" },
  { value: "rose", label: "Rose" },
  { value: "tide", label: "Tide" },
  { value: "plum", label: "Plum" },
];

type Tab = "profile" | "appearance" | "account" | "house" | "moderation";
type ModerationFilter = "open" | "all";

export function SettingsPage() {
  const { user, setUser, refreshUser, logout, applyToken, activeHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");

  const memberships = user?.memberships ?? [];
  const activeMembership =
    memberships.find((item) => item.tree_slug === activeHouse) ?? memberships[0] ?? null;
  const isAdmin = activeMembership?.role === "tree_admin";
  const isPlatformAdmin = !!user?.is_platform_admin;
  const allowedTabs: Tab[] = [
    "profile",
    "appearance",
    "account",
    ...(isAdmin ? (["house"] as Tab[]) : []),
    ...(isPlatformAdmin ? (["moderation"] as Tab[]) : []),
  ];
  const initialTab: Tab = allowedTabs.includes(tabParam as Tab) ? (tabParam as Tab) : "profile";
  const [tab, setTab] = useState<Tab>(initialTab);
  const [colorMode, setColorMode] = useState<ColorMode>(() => getColorMode());

  const [profile, setProfile] = useState({
    full_name: user?.full_name ?? "",
    bio: user?.bio ?? "",
    hometown: user?.hometown ?? "",
  });
  const [saving, setSaving] = useState(false);

  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState("");

  const [house, setHouse] = useState({
    name: "",
    description: "",
    hometown: "",
    founded_year: "",
    motto: "",
    origin_story: "",
    visibility: "private" as "private" | "public",
    cover_theme: "ochre",
    slug: "",
  });
  const [houseSaving, setHouseSaving] = useState(false);

  const [openReports, setOpenReports] = useState<number | null>(null);

  useEffect(() => {
    if (tabParam && allowedTabs.includes(tabParam as Tab) && tabParam !== tab) {
      setTab(tabParam as Tab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);

  useEffect(() => {
    if (!isAdmin) return;
    api<TreePayload>("/tree")
      .then((tree) =>
        setHouse({
          name: tree.name,
          description: tree.description ?? "",
          hometown: tree.hometown ?? "",
          founded_year: tree.founded_year ? String(tree.founded_year) : "",
          motto: tree.motto ?? "",
          origin_story: tree.origin_story ?? "",
          visibility: tree.visibility,
          cover_theme: tree.cover_theme,
          slug: tree.slug,
        })
      )
      .catch(() => {});
  }, [isAdmin, activeHouse]);

  useEffect(() => {
    if (!isPlatformAdmin) return;
    api<ModerationListResponse>("/moderation/reports", { params: { status: "open", limit: 1 } })
      .then((res) => setOpenReports(res.open_count))
      .catch(() => {});
  }, [isPlatformAdmin]);

  function selectTab(next: Tab) {
    setTab(next);
    setParams(next === "profile" ? {} : { tab: next }, { replace: true });
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const me = await api<UserProfile>("/auth/me", {
        method: "PATCH",
        body: {
          full_name: profile.full_name.trim(),
          bio: profile.bio.trim() || null,
          hometown: profile.hometown.trim() || null,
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

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setPwError("");
    if (pw.next !== pw.confirm) {
      setPwError("The new passwords do not match.");
      return;
    }
    if (pw.next.length < 8 || !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next)) {
      setPwError("Use at least 8 characters, including a letter and a number.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await api<PasswordChangeResponse>("/auth/change-password", {
        method: "POST",
        body: { current_password: pw.current, new_password: pw.next },
      });
      // The server revokes older sessions and hands back a fresh token for this device.
      applyToken(res);
      setPw({ current: "", next: "", confirm: "" });
      push(res.message);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setPwSaving(false);
    }
  }

  function handleLogout() {
    logout();
    navigate("/", { replace: true });
    push("Signed out on this device.");
  }

  async function saveHouse(event: FormEvent) {
    event.preventDefault();
    setHouseSaving(true);
    try {
      const tree = await api<TreePayload>("/tree/settings", {
        method: "PATCH",
        body: {
          name: house.name,
          description: house.description || null,
          hometown: house.hometown || null,
          founded_year: house.founded_year ? Number(house.founded_year) : null,
          motto: house.motto || null,
          origin_story: house.origin_story || null,
          visibility: house.visibility,
          cover_theme: house.cover_theme,
        },
      });
      setHouse({
        name: tree.name,
        description: tree.description ?? "",
        hometown: tree.hometown ?? "",
        founded_year: tree.founded_year ? String(tree.founded_year) : "",
        motto: tree.motto ?? "",
        origin_story: tree.origin_story ?? "",
        visibility: tree.visibility,
        cover_theme: tree.cover_theme,
        slug: tree.slug,
      });
      await refreshUser();
      push("House settings saved.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not save the house settings.", "error");
    } finally {
      setHouseSaving(false);
    }
  }

  if (!user) return null;

  const roleLabel = activeMembership
    ? activeMembership.role === "tree_admin"
      ? "Keeper · Tree admin"
      : "Family member"
    : user.status === "pending_vouch"
      ? "Waiting for a vouch"
      : user.status === "rejected"
        ? "In review"
        : "Explorer";

  return (
    <div className="shell settings-page">
      <div className="page-head">
        <p className="eyebrow">Your account</p>
        <h1>Settings</h1>
        <p>Manage your profile, your account and the family house you keep.</p>
      </div>

      <div className="settings-grid">
        <nav className="settings-nav" aria-label="Settings sections">
          <button type="button" className={tab === "profile" ? "active" : ""} onClick={() => selectTab("profile")}>
            Profile
          </button>
          <button type="button" className={tab === "appearance" ? "active" : ""} onClick={() => selectTab("appearance")}>
            Appearance
          </button>
          <button type="button" className={tab === "account" ? "active" : ""} onClick={() => selectTab("account")}>
            Account &amp; security
          </button>
          {isAdmin && (
            <button type="button" className={tab === "house" ? "active" : ""} onClick={() => selectTab("house")}>
              Family house
            </button>
          )}
          {isPlatformAdmin && (
            <button type="button" className={tab === "moderation" ? "active" : ""} onClick={() => selectTab("moderation")}>
              <ShieldIcon size={16} /> Moderation
              {openReports != null && openReports > 0 && <span className="badge badge--danger">{openReports}</span>}
            </button>
          )}
          {user.status === "pending_vouch" && (
            <Link to="/lobby" className="settings-nav__link">
              <ArrowRightIcon size={15} /> Waiting room
            </Link>
          )}
        </nav>

        <div className="settings-panel">
          {tab === "profile" && (
            <form className="card settings-card" onSubmit={saveProfile}>
              <div className="section-head">
                <div>
                  <p className="eyebrow">Who you are</p>
                  <h2>Your profile</h2>
                </div>
              </div>
              <p className="muted small settings-card__lede">
                This is how your family sees you on posts, stories, comments and vouches.
              </p>
              <div className="field">
                <label htmlFor="settings-name">Full name</label>
                <input
                  id="settings-name"
                  className="input"
                  value={profile.full_name}
                  onChange={(event) => setProfile((prev) => ({ ...prev, full_name: event.target.value }))}
                  autoComplete="name"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="settings-hometown">Hometown</label>
                <input
                  id="settings-hometown"
                  className="input"
                  value={profile.hometown}
                  onChange={(event) => setProfile((prev) => ({ ...prev, hometown: event.target.value }))}
                  placeholder="A short bio"
                  autoComplete="address-level2"
                />
              </div>
              <div className="field">
                <label htmlFor="settings-bio">A little about you</label>
                <textarea
                  id="settings-bio"
                  className="textarea"
                  value={profile.bio}
                  onChange={(event) => setProfile((prev) => ({ ...prev, bio: event.target.value }))}
                  placeholder="A sentence or two that tells your family who you are."
                  maxLength={600}
                />
                <span className="field__hint">{profile.bio.length}/600 characters</span>
              </div>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? "Saving…" : "Save profile"}
              </button>
            </form>
          )}

          {tab === "appearance" && (
            <section className="card settings-card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Display</p>
                  <h2>Appearance</h2>
                </div>
              </div>
              <p className="muted small settings-card__lede">
                Choose how Kinfolk looks on this device. Your choice stays saved here.
              </p>
              <fieldset className="fieldset">
                <legend>Color mode</legend>
                <div className="color-mode-picker">
                  {([
                    { value: "light", label: "Light", note: "Bright surfaces, dark text", icon: "☀️" },
                    { value: "dark", label: "Dark", note: "Dark surfaces, light text", icon: "🌙" },
                  ] as const).map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      className={`color-mode-option ${colorMode === option.value ? "active" : ""}`}
                      onClick={() => {
                        setColorMode(option.value);
                        applyColorMode(option.value);
                        push(`${option.label} mode enabled.`);
                      }}
                      aria-pressed={colorMode === option.value}
                    >
                      <span className="color-mode-option__icon" aria-hidden="true">{option.icon}</span>
                      <span className="color-mode-option__copy">
                        <b>{option.label}</b>
                        <small>{option.note}</small>
                      </span>
                      {colorMode === option.value && <CheckIcon size={16} />}
                    </button>
                  ))}
                </div>
              </fieldset>
            </section>
          )}

          {tab === "account" && (
            <div className="stack">
              <section className="card settings-card">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Your account</p>
                    <h2>Account &amp; security</h2>
                  </div>
                </div>
                {user.status === "pending_vouch" && (
                  <div className="notice notice--gold" style={{ marginBottom: 16 }}>
                    <span className="notice__icon"><ShieldIcon size={18} /></span>
                    <div>
                      <b>Your account is waiting for a family vouch.</b>
                      <p className="small muted">You can update your details and password while you wait.</p>
                    </div>
                    <Link to="/lobby" className="btn btn--primary btn--sm">Waiting room</Link>
                  </div>
                )}
                <div className="detail-list">
                  <div className="stat-row">
                    <span>Email</span>
                    <b>{user.email}</b>
                  </div>
                  <div className="stat-row">
                    <span>Role</span>
                    <b>{roleLabel}</b>
                  </div>
                  {user.is_platform_admin && (
                    <div className="stat-row">
                      <span>Platform access</span>
                      <b><ShieldIcon size={14} /> Platform moderator</b>
                    </div>
                  )}
                  <div className="stat-row">
                    <span>Member since</span>
                    <b>{user.created_at ? new Date(user.created_at).toLocaleDateString() : "—"}</b>
                  </div>
                </div>
                <p className="small muted detail-list__note">
                  <LockIcon size={13} /> Need to change your email address? Ask a platform
                  moderator for help.
                </p>
                {isPlatformAdmin && (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => selectTab("moderation")}>
                    <ShieldIcon size={15} /> Open the moderation desk
                    {openReports != null && openReports > 0 ? ` (${openReports} open)` : ""}
                  </button>
                )}
              </section>

              <form className="card settings-card" onSubmit={changePassword}>
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Security</p>
                    <h2>Change password</h2>
                  </div>
                </div>
                <p className="muted small settings-card__lede">
                  Changing your password signs out every other device. You will stay signed in here.
                </p>
                {pwError && <div className="form-error" role="alert" style={{ marginBottom: 14 }}>{pwError}</div>}
                <PasswordField
                  label="Current password"
                  value={pw.current}
                  onChange={(value) => setPw((prev) => ({ ...prev, current: value }))}
                  autoComplete="current-password"
                  required
                />
                <div className="form-grid">
                  <PasswordField
                    label="New password"
                    value={pw.next}
                    onChange={(value) => setPw((prev) => ({ ...prev, next: value }))}
                    autoComplete="new-password"
                    hint="At least 8 characters, with a letter and a number."
                    minLength={8}
                    required
                  />
                  <PasswordField
                    label="Confirm new password"
                    value={pw.confirm}
                    onChange={(value) => setPw((prev) => ({ ...prev, confirm: value }))}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <button type="submit" className="btn btn--primary" disabled={pwSaving || !pw.current || !pw.next || !pw.confirm}>
                  {pwSaving ? "Updating…" : "Update password"}
                </button>
              </form>

              <section className="card settings-card settings-card--session">
                <div>
                  <h3>Sign out on this device</h3>
                  <p className="small muted">Your family’s posts and stories stay safe. You can sign back in anytime.</p>
                </div>
                <button type="button" className="btn btn--danger" onClick={handleLogout}>
                  Log out
                </button>
              </section>
            </div>
          )}

          {tab === "house" && isAdmin && activeMembership && (
            <form className="card settings-card" onSubmit={saveHouse}>
              <div className="section-head">
                <div>
                  <p className="eyebrow">Keeper settings</p>
                  <h2>Family house</h2>
                </div>
                <span className="badge badge--family">Keeper only</span>
              </div>

              {house.visibility === "public" && house.slug && (
                <div className="notice notice--green" style={{ marginBottom: 16 }}>
                  <span className="notice__icon"><SparkIcon size={18} /></span>
                  <div>
                    <b>Your house is open in the Heritage Atlas.</b>
                    <p className="small muted">Anyone can find its public profile, lineage and public posts.</p>
                  </div>
                  <Link to={`/families/${house.slug}`} className="btn btn--ghost btn--sm">
                    View public page
                  </Link>
                </div>
              )}

              <div className="field">
                <label htmlFor="house-name">House name</label>
                <input
                  id="house-name"
                  className="input"
                  value={house.name}
                  onChange={(event) => setHouse((prev) => ({ ...prev, name: event.target.value }))}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="house-description">Short description</label>
                <textarea
                  id="house-description"
                  className="textarea"
                  value={house.description}
                  onChange={(event) => setHouse((prev) => ({ ...prev, description: event.target.value }))}
                  placeholder="A short description of your family"
                  maxLength={600}
                />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="house-hometown">Hometown</label>
                  <input
                    id="house-hometown"
                    className="input"
                    value={house.hometown}
                    onChange={(event) => setHouse((prev) => ({ ...prev, hometown: event.target.value }))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="house-founded">Founded year</label>
                  <input
                    id="house-founded"
                    className="input"
                    type="number"
                    value={house.founded_year}
                    onChange={(event) => setHouse((prev) => ({ ...prev, founded_year: event.target.value }))}
                    placeholder="e.g. 1892"
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="house-motto">Motto</label>
                <input
                  id="house-motto"
                  className="input"
                  value={house.motto}
                  onChange={(event) => setHouse((prev) => ({ ...prev, motto: event.target.value }))}
                  placeholder="A line your family lives by"
                  maxLength={180}
                />
              </div>
              <div className="field">
                <label htmlFor="house-origin">Family history</label>
                <textarea
                  id="house-origin"
                  className="textarea textarea--tall"
                  value={house.origin_story}
                  onChange={(event) => setHouse((prev) => ({ ...prev, origin_story: event.target.value }))}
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
                      className={`theme-option ${house.cover_theme === theme.value ? "active" : ""}`}
                      onClick={() => setHouse((prev) => ({ ...prev, cover_theme: theme.value }))}
                      aria-pressed={house.cover_theme === theme.value}
                    >
                      <span className={`theme-swatch cover-${theme.value}`} />
                      {theme.label}
                      {house.cover_theme === theme.value && <CheckIcon size={14} />}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="fieldset">
                <legend>Who can see this house?</legend>
                <div className="visibility-options">
                  <label className={`visibility-option ${house.visibility === "private" ? "active" : ""}`}>
                    <input
                      type="radio"
                      name="visibility"
                      value="private"
                      checked={house.visibility === "private"}
                      onChange={() => setHouse((prev) => ({ ...prev, visibility: "private" }))}
                    />
                    <span className="visibility-option__icon"><LockIcon size={18} /></span>
                    <span>
                      <b>Private — family only</b>
                      <small>Only members you have vouched in can see the tree, posts and 24-hour stories. Nothing appears in the Atlas.</small>
                    </span>
                  </label>
                  <label className={`visibility-option ${house.visibility === "public" ? "active" : ""}`}>
                    <input
                      type="radio"
                      name="visibility"
                      value="public"
                      checked={house.visibility === "public"}
                      onChange={() => setHouse((prev) => ({ ...prev, visibility: "public" }))}
                    />
                    <span className="visibility-option__icon"><SparkIcon size={18} /></span>
                    <span>
                      <b>Public — open in the Heritage Atlas</b>
                      <small>Anyone can find your house profile, public lineage and the posts you mark public. Private posts and all 24-hour stories stay inside the house.</small>
                    </span>
                  </label>
                </div>
              </fieldset>

              <button type="submit" className="btn btn--primary" disabled={houseSaving}>
                {houseSaving ? "Saving…" : "Save house settings"}
              </button>
            </form>
          )}

          {tab === "moderation" && isPlatformAdmin && (
            <ModerationPanel
              onOpenCount={(count) => setOpenReports(count)}
              onToast={(message, tone) => push(message, tone)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Moderation desk (platform moderators only)                          */
/* ------------------------------------------------------------------ */

function ModerationPanel({
  onOpenCount,
  onToast,
}: {
  onOpenCount: (count: number) => void;
  onToast: (message: string, tone?: "info" | "error") => void;
}) {
  const [filter, setFilter] = useState<ModerationFilter>("open");
  const [items, setItems] = useState<ModerationReport[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [confirming, setConfirming] = useState<{ id: number; action: "dismiss" | "remove" } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const onOpenCountRef = useRef(onOpenCount);
  onOpenCountRef.current = onOpenCount;

  const load = useCallback(async (nextFilter: ModerationFilter) => {
    setLoading(true);
    setError("");
    try {
      const res = await api<ModerationListResponse>("/moderation/reports", {
        params: { status: nextFilter, limit: 50 },
      });
      setItems(res.items);
      setOpenCount(res.open_count);
      onOpenCountRef.current(res.open_count);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the moderation queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filter);
  }, [load, filter]);
  useEffect(() => {
    setConfirming(null);
  }, [filter]);

  async function resolve(report: ModerationReport, action: "dismiss" | "remove") {
    const key = `${report.kind}-${report.id}`;
    setBusyKey(key);
    try {
      const res = await api<ModerationActionResponse>(
        `/moderation/reports/${report.kind}/${report.id}/resolve`,
        {
          method: "POST",
          body: { action, note: notes[report.id]?.trim() || undefined },
        }
      );
      onToast(res.message);
      setConfirming(null);
      setNotes((prev) => ({ ...prev, [report.id]: "" }));
      if (report.status === "open") {
        const nextOpen = Math.max(0, openCount - 1);
        setOpenCount(nextOpen);
        onOpenCount(nextOpen);
      }
      setItems((prev) => {
        const updated = prev.map((item) => (item.id === report.id && item.kind === report.kind ? res.report : item));
        return filter === "open" ? updated.filter((item) => item.status === "open") : updated;
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not resolve the report.", "error");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="card settings-card moderation">
      <div className="section-head">
        <div>
          <p className="eyebrow"><ShieldIcon size={14} /> Platform moderation</p>
          <h2>Community reports</h2>
        </div>
        <div className="tabs tabs--compact" role="tablist" aria-label="Report filter">
          <button
            type="button"
            role="tab"
            aria-selected={filter === "open"}
            className={`tabs__tab ${filter === "open" ? "active" : ""}`}
            onClick={() => setFilter("open")}
          >
            Open ({openCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "all"}
            className={`tabs__tab ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All reports
          </button>
        </div>
      </div>
      <p className="muted small settings-card__lede">
        Reports about public posts and comments. Dismissing keeps the content as it is. Removing
        takes a post out of public view — or hides a comment — and closes every open report on it.
      </p>

      {loading ? (
        <div className="stack">
          <div className="skeleton" style={{ height: 150, borderRadius: 14 }} />
          <div className="skeleton" style={{ height: 150, borderRadius: 14 }} />
        </div>
      ) : error ? (
        <div className="state-card state-card--error" role="alert">
          <h3>We couldn’t load the reports.</h3>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn--primary" onClick={() => load(filter)}>Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="inline-empty">
          <span className="inline-empty__icon"><CheckIcon size={20} /></span>
          <div>
            <b>{filter === "open" ? "The queue is clear." : "No reports have been filed yet."}</b>
            <p className="small muted">
              {filter === "open"
                ? "Every report has been reviewed. Thank you for keeping KinFolk kind."
                : "When someone reports a public post or comment, it will appear here."}
            </p>
          </div>
        </div>
      ) : (
        <div className="stack">
          {items.map((report) => {
            const key = `${report.kind}-${report.id}`;
            const busy = busyKey === key;
            const isConfirming = confirming?.id === report.id && confirming.action !== undefined;
            const noteValue = notes[report.id] ?? "";
            return (
              <article className={`report-card ${report.status !== "open" ? "report-card--resolved" : ""}`} key={key}>
                <div className="report-card__head">
                  <div className="report-card__tags">
                    <span className={`badge ${report.kind === "post" ? "badge--discover" : "badge--neutral"}`}>
                      {report.kind === "post" ? "Post" : "Comment"}
                    </span>
                    <span className="badge badge--neutral"><FlagIcon size={12} /> {report.reason}</span>
                    {report.status === "open" ? (
                      <span className="badge badge--danger">Open</span>
                    ) : report.status === "actioned" ? (
                      <span className="badge badge--family">Action taken</span>
                    ) : (
                      <span className="badge badge--neutral">Dismissed</span>
                    )}
                    {report.status !== "open" && !report.content_visible && (
                      <span className="badge badge--neutral">Not public</span>
                    )}
                  </div>
                  <span className="small muted">
                    Reported by {report.reporter_name} ({report.reporter_email}) · {timeAgo(report.created_at)} ago
                  </span>
                </div>

                <div className="report-card__content">
                  <div className="report-card__meta">
                    <b>{report.author_name ?? "Unknown author"}</b>
                    {report.tree_slug && report.tree_name ? (
                      <>
                        {" "}in{" "}
                        <Link to={`/families/${report.tree_slug}`} className="link">
                          {report.tree_name}
                        </Link>
                      </>
                    ) : null}
                    {report.post_title && report.kind === "comment" ? (
                      <span className="muted"> · on “{report.post_title}”</span>
                    ) : null}
                  </div>
                  {report.kind === "post" && report.post_title && (
                    <h4 className="report-card__title">{report.post_title}</h4>
                  )}
                  {report.excerpt ? (
                    <blockquote className="report-card__excerpt">{report.excerpt}</blockquote>
                  ) : (
                    <p className="small muted">The content is no longer available.</p>
                  )}
                </div>

                {report.status !== "open" && (
                  <div className="report-card__resolution small muted">
                    <b>
                      {report.status === "actioned"
                        ? report.action_taken === "post_made_private"
                          ? "Post removed from public view"
                          : "Comment hidden"
                        : "Dismissed"}
                    </b>
                    {report.resolved_by_name ? ` by ${report.resolved_by_name}` : ""}
                    {report.resolved_at ? ` · ${timeAgo(report.resolved_at)} ago` : ""}
                    {report.resolution_note ? (
                      <p className="report-card__note">“{report.resolution_note}”</p>
                    ) : null}
                  </div>
                )}

                {report.status === "open" && (
                  <div className="report-card__actions">
                    {isConfirming ? (
                      <div className="report-card__confirm">
                        <label htmlFor={`note-${key}`} className="small">
                          {confirming?.action === "remove"
                            ? "Remove this content from public view?"
                            : "Dismiss this report?"}{" "}
                          Add a note for the record (optional).
                        </label>
                        <input
                          id={`note-${key}`}
                          className="input"
                          value={noteValue}
                          onChange={(event) => setNotes((prev) => ({ ...prev, [report.id]: event.target.value }))}
                          placeholder="Resolution note…"
                          maxLength={600}
                          data-autofocus
                        />
                        <div className="report-card__buttons">
                          <button
                            type="button"
                            className={`btn btn--sm ${confirming?.action === "remove" ? "btn--danger" : "btn--primary"}`}
                            onClick={() => resolve(report, confirming?.action ?? "dismiss")}
                            disabled={busy}
                          >
                            {busy
                              ? "Saving…"
                              : confirming?.action === "remove"
                                ? "Yes, remove"
                                : "Yes, dismiss"}
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => setConfirming(null)}
                            disabled={busy}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setConfirming({ id: report.id, action: "dismiss" })}
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          onClick={() => setConfirming({ id: report.id, action: "remove" })}
                        >
                          {report.kind === "post" ? "Remove from public view" : "Hide comment"}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
