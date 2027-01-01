import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { BrandLink } from "./Brand";
import {
  AtlasIcon,
  ChevronDownIcon,
  HomeIcon,
  LineageIcon,
  LogoutIcon,
  SettingsIcon,
  ShieldIcon,
  UserIcon,
} from "./icons";

export function NavBar() {
  const { user, activeHouse, switchHouse, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const memberships = user?.memberships ?? [];
  const isMember = memberships.length > 0;
  const isPending = user?.status === "pending_vouch";
  const isActive = user?.status === "active";
  const selectedHouse =
    memberships.find((item) => item.tree_slug === activeHouse) ?? memberships[0] ?? null;

  function handleHouseChange(slug: string) {
    switchHouse(slug);
    if (location.pathname !== "/tree") navigate("/tree");
  }

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    document.body.classList.toggle("has-bottombar", Boolean(user));
    return () => document.body.classList.remove("has-bottombar");
  }, [user]);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function handleLogout() {
    setMenuOpen(false);
    logout();
    navigate("/", { replace: true });
  }

  const navClass = ({ isActive: active }: { isActive: boolean }) => `nav-link ${active ? "active" : ""}`;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar__inner">
          <div className="topbar__left">
            <BrandLink to="/" />

            {user && isActive && isMember && selectedHouse && (
              <label className="house-switch" title="Active family house">
                <LineageIcon size={16} />
                <span className="sr-only">Active family house</span>
                <select
                  className="house-switch__select"
                  aria-label="Active family house"
                  value={selectedHouse.tree_slug}
                  onChange={(event) => handleHouseChange(event.target.value)}
                >
                  {memberships.map((membership) => (
                    <option key={membership.tree_id} value={membership.tree_slug}>
                      {membership.tree_name}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon size={13} className="house-switch__chevron" />
              </label>
            )}
          </div>

          <nav className="topnav" aria-label="Primary">
            {!user && (
              <NavLink to="/atlas" className={navClass}>
                Explore
              </NavLink>
            )}
            {user && isPending && (
              <>
                <NavLink to="/lobby" className={navClass}>
                  <ShieldIcon size={20} />
                  <span>Requests</span>
                </NavLink>
                <NavLink to="/atlas" className={navClass}>
                  <AtlasIcon size={20} />
                  <span>Explore</span>
                </NavLink>
              </>
            )}
            {user && isActive && (
              <>
                <NavLink to="/" end className={navClass}>
                  <HomeIcon size={20} />
                  <span>Home</span>
                </NavLink>
                {isMember && (
                  <NavLink to="/tree" className={navClass}>
                    <LineageIcon size={20} />
                    <span>Tree</span>
                  </NavLink>
                )}
                {isMember && (
                  <NavLink to="/lobby" className={navClass}>
                    <ShieldIcon size={20} />
                    <span>Requests</span>
                  </NavLink>
                )}
                <NavLink to="/atlas" className={navClass}>
                  <AtlasIcon size={20} />
                  <span>Explore</span>
                </NavLink>
              </>
            )}
          </nav>

          <div className="topbar__right">
            {user ? (
              <div className="account" ref={menuRef}>
                <button
                  type="button"
                  className="account__trigger"
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  ref={triggerRef}
                >
                  <Avatar
                    name={user.full_name}
                    photoUrl={selectedHouse?.node?.photo_thumb_url}
                    size="sm"
                  />
                  <span className="topbar__name">{user.full_name.split(" ")[0]}</span>
                  <ChevronDownIcon size={15} className="account__chevron" />
                </button>
                {menuOpen && (
                  <div className="account__menu" role="menu" aria-label="Account">
                    <div className="account__identity">
                      <b>{user.full_name}</b>
                      <span className="small muted">{user.email}</span>
                      {selectedHouse && (
                        <span className="small muted">
                          {selectedHouse.tree_name}
                          {memberships.length > 1 ? ` · ${memberships.length} houses` : ""}
                        </span>
                      )}
                      {isPending && <span className="badge badge--pending">Waiting for a vouch</span>}
                      {user.is_platform_admin && <span className="badge badge--moderator">Platform moderator</span>}
                    </div>
                    <Link to="/profile" role="menuitem" className="account__item">
                      <UserIcon size={17} /> Profile
                    </Link>
                    <Link to="/settings" role="menuitem" className="account__item">
                      <SettingsIcon size={17} /> Settings
                    </Link>
                    {isMember && (
                      <Link to="/lobby" role="menuitem" className="account__item">
                        <ShieldIcon size={17} /> Requests
                      </Link>
                    )}
                    {user.is_platform_admin && (
                      <Link to="/settings?tab=moderation" role="menuitem" className="account__item">
                        <ShieldIcon size={17} /> Moderation
                      </Link>
                    )}
                    <div className="account__divider" />
                    <button type="button" role="menuitem" className="account__item account__item--danger" onClick={handleLogout}>
                      <LogoutIcon size={17} /> Log out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="topbar__guest">
                <Link to="/auth" className="btn btn--ghost btn--sm">
                  Sign in
                </Link>
                <Link to="/auth?mode=signup" className="btn btn--primary btn--sm">
                  Create account
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {user && (
        <nav className="bottombar" aria-label="Primary mobile">
          {isActive && (
            <NavLink to="/" end>
              <HomeIcon />
              <span>Home</span>
            </NavLink>
          )}
          {isActive && isMember && (
            <NavLink to="/tree">
              <LineageIcon />
              <span>Tree</span>
            </NavLink>
          )}
          {(isPending || (isActive && isMember)) && (
            <NavLink to="/lobby">
              <ShieldIcon />
              <span>Requests</span>
            </NavLink>
          )}
          <NavLink to="/atlas">
            <AtlasIcon />
            <span>Explore</span>
          </NavLink>
          <NavLink to="/profile">
            <UserIcon />
            <span>Profile</span>
          </NavLink>
        </nav>
      )}
    </>
  );
}
