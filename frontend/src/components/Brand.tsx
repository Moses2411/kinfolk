import { Link } from "react-router-dom";

/** Text-only Kinfolk wordmark: “Kin” upright, “folk” italic in the accent colour. */
export function Wordmark({ className = "", light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={`brand__name ${light ? "brand__name--light" : ""} ${className}`}>
      Kin<span>folk</span>
    </span>
  );
}

export function BrandLink({
  to = "/",
  light = false,
  className = "",
  onClick,
}: {
  to?: string;
  light?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  const content = <Wordmark light={light} />;
  if (onClick) {
    return (
      <Link to={to} className={`brand ${className}`} onClick={onClick} aria-label="Kinfolk home">
        {content}
      </Link>
    );
  }
  return (
    <Link to={to} className={`brand ${className}`} aria-label="Kinfolk home">
      {content}
    </Link>
  );
}

/** Decorative constellation used behind dark hero surfaces. */
export function ConstellationBackdrop({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`constellation ${className}`}
      viewBox="0 0 800 500"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g fill="none" stroke="#e8c886" strokeOpacity="0.34" strokeWidth="1.1">
        <path d="M120 380L220 300L170 190L290 120L400 190L510 110L640 180L690 310L560 380L440 330L330 390L220 330L120 380" />
        <path d="M170 190L330 250L400 190M330 250L440 330M330 250L330 390M510 110L520 240L640 180M520 240L560 380M690 310L520 240" />
      </g>
      <g fill="#f0d391">
        <circle cx="400" cy="190" r="6" />
        <circle cx="220" cy="300" r="4" />
        <circle cx="510" cy="110" r="4" />
        <circle cx="640" cy="180" r="4.5" />
        <circle cx="560" cy="380" r="3.5" />
        <circle cx="120" cy="380" r="3.5" />
        <circle cx="330" cy="250" r="3" />
        <circle cx="690" cy="310" r="3" />
        <circle cx="170" cy="190" r="3.5" />
        <circle cx="520" cy="240" r="3" />
        <circle cx="440" cy="330" r="3" />
        <circle cx="290" cy="120" r="3" />
      </g>
      <g fill="#f7e3b5" opacity="0.55">
        <circle cx="88" cy="120" r="1.8" />
        <circle cx="200" cy="70" r="1.5" />
        <circle cx="660" cy="70" r="1.8" />
        <circle cx="740" cy="180" r="1.5" />
        <circle cx="600" cy="260" r="1.6" />
        <circle cx="420" cy="60" r="1.4" />
        <circle cx="260" cy="420" r="1.6" />
        <circle cx="70" cy="260" r="1.5" />
      </g>
    </svg>
  );
}
