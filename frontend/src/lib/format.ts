// Formatting helpers.

export function timeAgo(value: string | null | undefined): string {
  if (!value) return "";
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  const date = new Date(hasZone ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks}w`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.round(days / 365);
  return `${years}y`;
}

export function initials(name: string | null | undefined): string {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase();
}

export function lifespan(node: { birth_year?: number | null; death_year?: number | null }): string {
  const { birth_year, death_year } = node;
  if (birth_year && death_year) return `${birth_year}–${death_year}`;
  if (birth_year) return `b. ${birth_year}`;
  return "";
}

const CATEGORY_LABELS: Record<string, string> = {
  update: "Update",
  milestone: "Milestone",
  birthday: "Birthday",
  memory: "Memory",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

const GENERATION_NAMES = [
  "Founding generation",
  "First generation",
  "Second generation",
  "Third generation",
  "Fourth generation",
  "Fifth generation",
];

export function generationPosition(generation: number): string {
  if (generation === 0) return "Root of the family";
  if (generation === 1) return "Child of the root";
  if (generation === 2) return "Grandchild";
  if (generation === 3) return "Great-grandchild";
  if (generation < GENERATION_NAMES.length) return GENERATION_NAMES[generation];
  return `Generation ${generation + 1}`;
}

export function bodySnippet(body: string, length = 220): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length).trimEnd() + "…" : flat;
}

export function isElderly(node: {
  death_year?: number | null;
  birth_year?: number | null;
  generation: number;
}): boolean {
  if (node.death_year) return true;
  if (node.birth_year) return new Date().getFullYear() - node.birth_year >= 65;
  return node.generation === 0;
}

/** Standard emoji shown on the family tree when a member has no profile photo. */
export function personEmoji(
  gender: string | null | undefined,
  elderly: boolean
): string {
  if (elderly) return gender === "female" ? "👵" : "👴";
  return gender === "female" ? "👩" : "👨";
}
