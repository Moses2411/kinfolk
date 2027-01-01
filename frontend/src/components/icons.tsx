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

export function MoreHorizontalIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LinkIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M10.2 13.8a4 4 0 0 0 5.66 0l3.1-3.1a4 4 0 0 0-5.66-5.66l-1.3 1.3" />
      <path d="M13.8 10.2a4 4 0 0 0-5.66 0l-3.1 3.1a4 4 0 0 0 5.66 5.66l1.3-1.3" />
    </svg>
  );
}

export function PencilIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M4 20h4.2L19.4 8.8a2.4 2.4 0 0 0-3.4-3.4L4.8 16.6 4 20z" />
      <path d="m14.6 6.8 2.9 2.9" />
    </svg>
  );
}

export function TrashIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7M6.5 6.5l.8 12.2a1.6 1.6 0 0 0 1.6 1.5h6.2a1.6 1.6 0 0 0 1.6-1.5l.8-12.2" />
      <path d="M10 10.5v6M14 10.5v6" />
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

export function ChevronDownIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M4.5 12h15M13.5 6l6 6-6 6" />
    </svg>
  );
}

export function FlagIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M5.5 21V4M5.5 4.5c4.5-2.5 8.5 2.5 13 0v9c-4.5 2.5-8.5-2.5-13 0" />
    </svg>
  );
}

export function ShieldIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M12 3 5 5.8v5.4c0 4.4 2.9 8 7 9.8 4.1-1.8 7-5.4 7-9.8V5.8L12 3z" />
      <path d="m9 12 2.2 2.2L15.2 10" />
    </svg>
  );
}

export function CheckIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function SparkIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M12 3.5 14 9.5l6 2.5-6 2.5-2 6-2-6-6-2.5 6-2.5 2-6z" />
      <path d="M19 3.5v3M17.5 5h3M5 17v3M3.5 18.5h3" />
    </svg>
  );
}

export function LockIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5M12 14.5v2.4" />
    </svg>
  );
}

export function PlusIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function EyeIcon({ size = 18, className, filled }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}

export function EyeOffIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M3.5 3.5l17 17M10.6 5.7c.46-.1.93-.2 1.4-.2 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.7M6.3 7.4A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.3-1" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

export function LogoutIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <path d="M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10M9.5 12h11M16.5 7.5 21 12l-4.5 4.5" />
    </svg>
  );
}

export function SettingsIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z" />
    </svg>
  );
}

export function MailIcon({ size = 18, className }: IconProps) {
  return (
    <svg {...base(size)} className={className} aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.2" />
      <path d="m4.5 7.5 7.5 5.5 7.5-5.5" />
    </svg>
  );
}
