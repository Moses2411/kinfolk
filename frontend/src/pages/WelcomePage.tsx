import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { AtlasIcon, LineageIcon } from "../components/icons";
import { useAuth } from "../lib/auth";

export function WelcomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [founding, setFounding] = useState(false);

  // Members don't need onboarding — take them to their lineage.
  useEffect(() => {
    if ((user?.memberships ?? []).length > 0) navigate("/tree", { replace: true });
  }, [user, navigate]);

  const firstName = user?.full_name.split(" ")[0] ?? "there";

  return (
    <div className="shell welcome-page">
      <header className="welcome-head">
        <h1>Welcome, {firstName}</h1>
        <p className="muted">Start a family house or explore other families first.</p>
      </header>

      <div className="welcome-paths">
        <article className="card welcome-path">
          <span className="welcome-path__icon">
            <LineageIcon size={22} />
          </span>
          <h2>Start a family house</h2>
          <p className="muted">Create a private tree, then invite your relatives.</p>
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => setFounding(true)}
          >
            Get started
          </button>
        </article>

        <article className="card welcome-path">
          <span className="welcome-path__icon">
            <AtlasIcon size={22} />
          </span>
          <h2>Explore families</h2>
          <p className="muted">Follow public family houses and their posts.</p>
          <Link to="/atlas" className="btn btn--ghost btn--lg">
            Explore
          </Link>
        </article>
      </div>

      {founding && (
        <FoundHouseModal
          onClose={() => setFounding(false)}
          onCreated={() => navigate("/tree?welcome=1")}
        />
      )}
    </div>
  );
}
