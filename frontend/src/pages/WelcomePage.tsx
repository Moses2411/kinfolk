import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ConstellationBackdrop } from "../components/Brand";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { ArrowRightIcon, AtlasIcon, CheckIcon, HeartIcon, LineageIcon, ShieldIcon } from "../components/icons";
import { useAuth } from "../lib/auth";

export function WelcomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [founding, setFounding] = useState(false);

  // Members don't need onboarding — take them to their lineage.
  useEffect(() => {
    if ((user?.memberships ?? []).length > 0) navigate("/tree", { replace: true });
  }, [user, navigate]);

  const firstName = user?.full_name.split(" ")[0] ?? "friend";

  return (
    <div className="shell welcome-page">
      <section className="welcome-hero">
        <ConstellationBackdrop className="welcome-hero__constellation" />
        <div className="welcome-hero__copy">
          <p className="eyebrow eyebrow--light">Welcome to KinFolk</p>
          <h1>Your story starts with a single name, {firstName}.</h1>
          <p className="lede">
            You’re in. KinFolk is made of family houses — each one a private home for a tree,
            its photographs and its stories. Here is how you can begin.
          </p>
        </div>
      </section>

      <div className="welcome-paths">
        <article className="card welcome-path welcome-path--primary">
          <span className="welcome-path__icon"><LineageIcon size={24} /></span>
          <p className="eyebrow">Your own family</p>
          <h2>Found your family house</h2>
          <p>
            Start with yourself. You become the keeper of a brand-new tree, and we shape the first
            generations around you. Then invite the relatives who hold the rest of the story.
          </p>
          <ul className="feature-list">
            <li><CheckIcon size={17} /> Free and yours to keep private</li>
            <li><CheckIcon size={17} /> Invite relatives with personal links</li>
            <li><CheckIcon size={17} /> Open it to the Atlas only when you’re ready</li>
          </ul>
          <button type="button" className="btn btn--primary btn--lg" onClick={() => setFounding(true)}>
            Found my house <ArrowRightIcon size={17} />
          </button>
        </article>

        <article className="card welcome-path">
          <span className="welcome-path__icon welcome-path__icon--gold"><AtlasIcon size={24} /></span>
          <p className="eyebrow">Look around first</p>
          <h2>Explore the Heritage Atlas</h2>
          <p>
            Follow family houses whose stories move you. Their public posts will gather in your
            home feed, and you can found your own house whenever you feel ready — there’s no rush.
          </p>
          <ul className="feature-list">
            <li><HeartIcon size={17} /> Follow houses and cheer their milestones</li>
            <li><HeartIcon size={17} /> Read, react to and comment on public posts</li>
            <li><HeartIcon size={17} /> Switch to founding a house at any time</li>
          </ul>
          <Link to="/atlas" className="btn btn--ghost btn--lg">
            Wander the Atlas <ArrowRightIcon size={17} />
          </Link>
        </article>
      </div>

      <section className="welcome-how">
        <h2>A quick look at how a house works</h2>
        <div className="welcome-how__grid">
          <div>
            <span className="num">1</span>
            <h3>Found &amp; shape</h3>
            <p className="small muted">Add the generations you know. The tree grows as relatives claim their places.</p>
          </div>
          <div>
            <span className="num">2</span>
            <h3>Invite &amp; vouch</h3>
            <p className="small muted">
              <ShieldIcon size={14} /> Two members welcome each newcomer, so every branch stays family-only.
            </p>
          </div>
          <div>
            <span className="num">3</span>
            <h3>Remember together</h3>
            <p className="small muted">Keep milestones and memories as permanent posts, and share quick 24-hour stories with your house.</p>
          </div>
        </div>
      </section>

      {founding && (
        <FoundHouseModal
          onClose={() => setFounding(false)}
          onCreated={() => navigate("/tree?welcome=1")}
        />
      )}
    </div>
  );
}
