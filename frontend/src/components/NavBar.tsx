import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { AtlasIcon, HomeIcon, LineageIcon, UserIcon } from "./icons";

export function NavBar() {
  const { user } = useAuth();
  const isMember = user?.family_node_id != null;

  return (
    <>
      <header className="topbar">
        <div className="topbar__inner">
          <Link to="/" className="brand">
            <span className="brand__mark">K</span>
            <span className="brand__name">
              Kin<span>folk</span>
            </span>
          </Link>

          <nav className="topnav">
            <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              Home
            </NavLink>
            {isMember && (
              <NavLink to="/tree" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                Lineage
              </NavLink>
            )}
            <NavLink to="/atlas" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              Atlas
            </NavLink>
          </nav>

          <div className="topbar__spacer" />

          {user ? (
            <div className="topbar__user">
              <Link to="/profile" className="brand" style={{ gap: 8 }}>
                <Avatar name={user.full_name} photoUrl={user.node?.photo_thumb_url} size="sm" />
                <span className="topbar__name">{user.full_name}</span>
              </Link>
            </div>
          ) : (
            <Link to="/auth" className="btn btn--ghost btn--sm">
              Sign in
            </Link>
          )}
        </div>
      </header>

      {user && (
        <nav className="bottombar" aria-label="Primary">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "active" : "")}>
            <HomeIcon />
            <span>Home</span>
          </NavLink>
          {isMember && (
            <NavLink to="/tree" className={({ isActive }) => (isActive ? "active" : "")}>
              <LineageIcon />
              <span>Lineage</span>
            </NavLink>
          )}
          <NavLink to="/atlas" className={({ isActive }) => (isActive ? "active" : "")}>
            <AtlasIcon />
            <span>Atlas</span>
          </NavLink>
          <NavLink to="/profile" className={({ isActive }) => (isActive ? "active" : "")}>
            <UserIcon />
            <span>Profile</span>
          </NavLink>
        </nav>
      )}
    </>
  );
}
