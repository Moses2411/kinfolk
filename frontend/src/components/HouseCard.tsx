import { Link } from "react-router-dom";
import type { DirectoryFamilyCard } from "../lib/types";

export function houseCrest(name: string): string {
  return name
    .replace(/^(The )/i, "")
    .split(/[\s–—-]+/)
    .filter(Boolean)
    .map((word) => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

interface HouseCardProps {
  card: DirectoryFamilyCard;
  onFollow?: (card: DirectoryFamilyCard) => void;
  onJoin?: (card: DirectoryFamilyCard) => void;
  followLabel?: string;
  compact?: boolean;
}

/** Family house card used in Explore, the landing page, profile shelf and suggestions. */
export function HouseCard({ card, onFollow, onJoin, followLabel, compact = false }: HouseCardProps) {
  const crest = houseCrest(card.name);
  return (
    <article className={`house-card ${compact ? "house-card--compact" : ""}`}>
      <Link
        to={`/families/${card.slug}`}
        className={`house-card__cover cover-${card.cover_theme}`}
        aria-label={`Open ${card.name}`}
      >
        {card.photo_thumb_url ? (
          <img src={card.photo_thumb_url} alt="" className="house-card__photo" />
        ) : (
          <span className="house-card__crest">{crest}</span>
        )}
        {card.is_featured && <span className="house-card__ribbon">Featured</span>}
      </Link>
      <div className="house-card__body">
        <div className="house-card__title">
          <h3>
            <Link to={`/families/${card.slug}`}>{card.name}</Link>
          </h3>
          {card.viewer_is_member && <span className="badge badge--family">Member</span>}
          {card.viewer_request_pending && !card.viewer_is_member && (
            <span className="badge badge--pending">Request pending</span>
          )}
        </div>
        <div className="house-card__place small muted">
          {card.hometown || "Family house"}
          {card.founded_year ? ` · Est. ${card.founded_year}` : ""}
        </div>
        {card.motto && <div className="motto">“{card.motto}”</div>}
      </div>
      <div className="house-card__meta">
        <span>
          <b>{card.generations}</b> generations
        </span>
        <span>
          <b>{card.lives}</b> people
        </span>
        <span>
          <b>{card.followers}</b> followers
        </span>
      </div>
      <div className="house-card__actions">
        <Link to={`/families/${card.slug}`} className="btn btn--ghost btn--sm">
          View
        </Link>
        {onJoin && card.viewer_can_join && !card.viewer_request_pending && !card.viewer_is_member && (
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => onJoin(card)}
          >
            Join
          </button>
        )}
        {onJoin && card.viewer_request_pending && !card.viewer_is_member && (
          <Link to="/lobby" className="btn btn--subtle btn--sm">
            Pending
          </Link>
        )}
        {onFollow && (
          <button
            type="button"
            className={`btn btn--sm ${card.is_following ? "btn--subtle" : "btn--primary"}`}
            onClick={() => onFollow(card)}
            aria-pressed={card.is_following}
          >
            <span aria-hidden="true" className="emoji-sign emoji-sign--runner">🏃</span>
            {card.is_following ? "Following" : followLabel ?? "Follow"}
          </button>
        )}
      </div>
    </article>
  );
}
