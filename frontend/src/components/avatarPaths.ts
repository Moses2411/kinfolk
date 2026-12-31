// Shared flat-avatar geometry used by both the SVG (list/drawer) and the
// canvas (constellation), so the two always look identical.

export const SKIN = "#f2c9a4";
export const HAIR = "#3a2a20";
export const HAIR_ELDERLY = "#aab1b8";
export const FEATURE = "#6b4a3a"; // eyes / nose / mouth

// Rounded shoulders / shirt.
export const SHIRT_PATH = "M4.5 21C4.5 14.5 8 12 12 12S19.5 14.5 19.5 21Z";

// Short hair (a smooth cap over the top of the head).
export const MALE_HAIR_PATH = "M8.4 9.5C8.4 6.4 9.9 4.2 12 4.2S15.6 6.4 15.6 9.5Z";

// Long hair (flows down the sides, past the shoulders).
export const FEMALE_HAIR_PATH =
  "M12 3.2C8.3 3.2 5.5 5.9 5.5 9.2c0 1.8.7 3.4 1.9 4.5V17.5h9.2v-3.8c1.2-1.1 1.9-2.7 1.9-4.5 0-3.3-2.8-6-6.5-6Z";

export function faceRadius(gender: string | null): { cy: number; r: number } {
  return gender === "female" ? { cy: 8.8, r: 2.4 } : { cy: 10, r: 2.6 };
}

export function hairColor(elderly: boolean): string {
  return elderly ? HAIR_ELDERLY : HAIR;
}
