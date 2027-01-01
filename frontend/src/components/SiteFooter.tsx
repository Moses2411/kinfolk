import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { BrandLink } from "./Brand";

/** Footer used inside the signed-in app shell. The landing page has its own richer footer. */
export function SiteFooter() {
  const { user } = useAuth();
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <BrandLink />
          <span className="small muted">Every name kept, every story told.</span>
        </div>
        <nav className="site-footer__links" aria-label="Footer">
          <Link to="/atlas">Heritage Atlas</Link>
          {user ? (
            <>
              {user.status === "active" && <Link to="/">Home</Link>}
              <Link to="/lobby">Lobby</Link>
              <Link to="/settings">Settings</Link>
            </>
          ) : (
            <>
              <Link to="/auth">Sign in</Link>
              <Link to="/auth?mode=signup">Create account</Link>
            </>
          )}
        </nav>
        <span className="small muted">© {new Date().getFullYear()} KinFolk</span>
      </div>
    </footer>
  );
}
