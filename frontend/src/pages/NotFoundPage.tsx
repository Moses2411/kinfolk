import { Link } from "react-router-dom";
import { Wordmark } from "../components/Brand";
import { ArrowRightIcon } from "../components/icons";

export function NotFoundPage() {
  return (
    <div className="shell">
      <div className="not-found">
        <Wordmark className="not-found__brand" />
        <p className="eyebrow">Error 404</p>
        <h1>This branch isn’t on our tree.</h1>
        <p className="lede">
          The page you were looking for may have moved, been kept private, or never existed at all.
          Let’s get you back to solid ground.
        </p>
        <div className="not-found__actions">
          <Link to="/" className="btn btn--primary btn--lg">
            Back to home <ArrowRightIcon size={17} />
          </Link>
          <Link to="/atlas" className="btn btn--ghost btn--lg">
            Explore the Atlas
          </Link>
        </div>
      </div>
    </div>
  );
}
