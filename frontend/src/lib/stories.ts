// Helpers for grouping and timing 24-hour family stories.

import type { FamilyStoryRead } from "./types";

export interface StoryGroup {
  authorId: number;
  authorName: string;
  authorPhotoUrl: string | null;
  isMine: boolean;
  stories: FamilyStoryRead[];
  latestAt: number;
}

export function storyTimestamp(story: FamilyStoryRead): number {
  const parsed = new Date(story.created_at).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function storyExpiresAt(story: FamilyStoryRead): number {
  const parsed = new Date(story.expires_at).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Group active stories by author: own group first, then most recently active. */
export function groupStories(
  items: FamilyStoryRead[],
  viewerId: number | null,
  now = Date.now()
): StoryGroup[] {
  const active = items.filter((story) => storyExpiresAt(story) > now);
  const byAuthor = new Map<number, FamilyStoryRead[]>();
  for (const story of active) {
    const bucket = byAuthor.get(story.author_id);
    if (bucket) bucket.push(story);
    else byAuthor.set(story.author_id, [story]);
  }
  const groups: StoryGroup[] = [];
  for (const [authorId, stories] of byAuthor) {
    const chronological = [...stories].sort(
      (a, b) => storyTimestamp(a) - storyTimestamp(b) || a.id - b.id
    );
    const latest = chronological[chronological.length - 1];
    groups.push({
      authorId,
      authorName: latest.author_name,
      authorPhotoUrl: latest.author_photo_url,
      isMine: viewerId !== null && authorId === viewerId,
      stories: chronological,
      latestAt: storyTimestamp(latest),
    });
  }
  groups.sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    return b.latestAt - a.latestAt;
  });
  return groups;
}

/** Human-friendly time left before a story disappears. */
export function timeLeft(expiresAt: string, now = Date.now()): string {
  const millis = new Date(expiresAt).getTime() - now;
  if (!Number.isFinite(millis) || millis <= 0) return "expired";
  const hours = Math.floor(millis / 3_600_000);
  if (hours >= 1) return `${hours}h left`;
  const minutes = Math.max(1, Math.ceil(millis / 60_000));
  return `${minutes}m left`;
}
