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
  followLabel?: string;
  compact?: boolean;
}

/** Family house card used in the Atlas, landing page, profile shelf and suggestions. */
export function HouseCard({ card, onFollow, followLabel, compact = false }: HouseCardProps) {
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
          {card.viewer_is_member && <span className="badge badge--family">Your house</span>}
        </div>
        {card.motto && <div className="motto">“{card.motto}”</div>}
        <div className="house-card__place small muted">
          {card.hometown || "Hometown not told yet"}
          {card.founded_year ? ` · est. ${card.founded_year}` : ""}
        </div>
      </div>
      <div className="house-card__meta">
        <span><b>{card.generations}</b> gen</span>
        <span><b>{card.lives}</b> lives</span>
        <span><b>{card.branches}</b> branches</span>
        <span><b>{card.followers}</b> followers</span>
      </div>
      {(onFollow || card.legacy_rank > 0) && (
        <div className="house-card__actions">
          {onFollow && (
            <button
              type="button"
              className={`btn btn--sm ${card.is_following ? "btn--subtle" : "btn--primary"}`}
              onClick={() => onFollow(card)}
              aria-pressed={card.is_following}
            >
              {card.is_following ? "Following ✓" : followLabel ?? "Follow"}
            </button>
          )}
          <span className="small muted house-card__rank">Legacy rank #{card.legacy_rank}</span>
        </div>
      )}
    </article>
  );
}
