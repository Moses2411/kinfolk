// Small inline SVG icon set (stroke-based, 24×24 viewBox).

interface IconProps {
  size?: number;
  className?: string;
  filled?: boolean;
}

function base(size: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
}

export function HeartIcon({ size = 20, className, filled }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true" fill={filled ? "currentColor" : "none"} strokeWidth={filled ? 0 : 1.7}>
      <path d="M12 21s-6.7-4.35-9.33-8.11C.9 10.36 1.93 6.5 5.1 5.4c2.1-.73 4.36.1 5.9 1.9 1.54-1.8 3.8-2.63 5.9-1.9 3.17 1.1 4.2 4.96 2.43 7.49C18.7 16.65 12 21 12 21z" />
    </svg>
  );
}

export function CommentIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M4 5.5h16v11H9.5L4 20.5v-15z" />
    </svg>
  );
}

export function ShareIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M12 3v13M7.5 7.5 12 3l4.5 4.5M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" />
    </svg>
  );
}

export function HomeIcon({ size = 22, className, filled }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true" fill={filled ? "currentColor" : "none"}>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1v-9.5z" />
    </svg>
  );
}

export function LineageIcon({ size = 22, className, filled }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true" fill={filled ? "currentColor" : "none"}>
      <path d="M12 4v6M12 10c-3.5 0-5 2.5-5 6 3.5 0 5-2.5 5-6zM12 10c3.5 0 5 2.5 5 6-3.5 0-5-2.5-5-6zM12 20v-4" />
    </svg>
  );
}

export function AtlasIcon({ size = 22, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.6 2.3 2.6 14.7 0 17M12 3.5c-2.6 2.3-2.6 14.7 0 17" />
    </svg>
  );
}

export function UserIcon({ size = 22, className, filled }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true" fill={filled ? "currentColor" : "none"}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c1.5-3.5 4.2-5 7.5-5s6 1.5 7.5 5" />
    </svg>
  );
}

// Filled person avatar used as the fallback on the lineage.
import { FEATURE, FEMALE_HAIR_PATH, MALE_HAIR_PATH, SHIRT_PATH, SKIN, faceRadius, hairColor } from "./avatarPaths";

export function PersonIcon({
  size = 20,
  gender = "other",
  elderly = false,
  className,
  fill = "currentColor",
}: {
  size?: number;
  gender?: string | null;
  elderly?: boolean;
  className?: string;
  fill?: string;
}) {
  const face = faceRadius(gender);
  const ey = face.cy - face.r * 0.12;
  const ex = face.r * 0.42;
  const er = face.r * 0.16;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d={SHIRT_PATH} fill={fill} />
      <path d={gender === "female" ? FEMALE_HAIR_PATH : MALE_HAIR_PATH} fill={hairColor(elderly)} />
      <circle cx="12" cy={face.cy} r={face.r} fill={SKIN} />
      {/* eyes */}
      <circle cx={12 - ex} cy={ey} r={er} fill={FEATURE} />
      <circle cx={12 + ex} cy={ey} r={er} fill={FEATURE} />
      {/* nose */}
      <path d={`M12 ${face.cy} v${face.r * 0.38}`} stroke={FEATURE} strokeWidth={face.r * 0.14} strokeLinecap="round" />
      {/* mouth */}
      <path
        d={`M${12 - face.r * 0.4} ${face.cy + face.r * 0.62} Q12 ${face.cy + face.r * 0.82} ${12 + face.r * 0.4} ${face.cy + face.r * 0.62}`}
        stroke={FEATURE}
        strokeWidth={face.r * 0.14}
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export function MoreIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <circle cx="12" cy="6" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SearchIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

export function HeartFilledIcon({ size = 20, className }: IconProps) {
  return <HeartIcon size={size} className={className} filled />;
}
