import { initials } from "../lib/format";

export function avatarClass(name: string): string {
  let hash = 0;
  for (const char of name || "") hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `avatar--${(hash % 6) + 1}`;
}

interface AvatarProps {
  name: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function Avatar({ name, photoUrl, size = "md", className = "" }: AvatarProps) {
  const sizeClass = size === "sm" ? "avatar--sm" : size === "lg" ? "avatar--lg" : "";
  if (photoUrl) {
    return (
      <span className={`avatar avatar--photo ${sizeClass} ${className}`} aria-hidden="true">
        <img src={photoUrl} alt="" loading="lazy" />
      </span>
    );
  }
  return (
    <span className={`avatar ${avatarClass(name)} ${sizeClass} ${className}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
