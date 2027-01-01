import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { timeAgo } from "../lib/format";
import { timeLeft, type StoryGroup } from "../lib/stories";
import type { FamilyStoryRead } from "../lib/types";
import { Avatar } from "./Avatar";
import { LockIcon, TrashIcon } from "./icons";

interface StoryViewerProps {
  groups: StoryGroup[];
  initialAuthorId: number;
  /** When opening straight after publishing, start on that exact story. */
  initialStoryId?: number | null;
  onClose: () => void;
  onRequestDelete: (story: FamilyStoryRead) => void;
}

const STORY_DURATION_MS = 5000;

/** Full-screen story viewer with auto-advance, keyboard controls and expiry countdown. */
export function StoryViewer({
  groups,
  initialAuthorId,
  initialStoryId = null,
  onClose,
  onRequestDelete,
}: StoryViewerProps) {
  const [groupIndex, setGroupIndex] = useState(() => {
    const found = groups.findIndex((group) => group.authorId === initialAuthorId);
    return found >= 0 ? found : 0;
  });
  const [storyIndex, setStoryIndex] = useState(() => {
    if (initialStoryId == null) return 0;
    const group = groups.find((item) => item.authorId === initialAuthorId);
    const found = group?.stories.findIndex((story) => story.id === initialStoryId) ?? -1;
    return found >= 0 ? found : 0;
  });
  const [now, setNow] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const holdRef = useRef(false);
  const remainingRef = useRef(STORY_DURATION_MS);
  const startedAtRef = useRef<number | null>(null);

  const currentGroup = groups[groupIndex] ?? null;
  const currentStory = currentGroup?.stories[storyIndex] ?? null;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Keep indices valid if stories expire or are removed while the viewer is open.
  useEffect(() => {
    if (groups.length === 0) {
      onClose();
      return;
    }
    if (groupIndex >= groups.length) {
      setGroupIndex(groups.length - 1);
      setStoryIndex(0);
      return;
    }
    const group = groups[groupIndex];
    if (storyIndex >= group.stories.length) {
      setStoryIndex(group.stories.length - 1);
    }
  }, [groups, groupIndex, storyIndex, onClose]);

  const goNext = useCallback(() => {
    if (!currentGroup) {
      onClose();
      return;
    }
    if (storyIndex + 1 < currentGroup.stories.length) {
      setStoryIndex(storyIndex + 1);
      return;
    }
    if (groupIndex + 1 < groups.length) {
      setGroupIndex(groupIndex + 1);
      setStoryIndex(0);
      return;
    }
    onClose();
  }, [currentGroup, storyIndex, groupIndex, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
      return;
    }
    if (groupIndex > 0) {
      const previous = groups[groupIndex - 1];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(Math.max(0, previous.stories.length - 1));
    }
  }, [storyIndex, groupIndex, groups]);

  const nextRef = useRef(goNext);
  nextRef.current = goNext;
  const prevRef = useRef(goPrev);
  prevRef.current = goPrev;
  const closeRefCallback = useRef(onClose);
  closeRefCallback.current = onClose;

  // Keyboard navigation, body scroll lock and focus handling for the modal.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRefCallback.current();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        nextRef.current();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        prevRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, []);

  // Reset the progress budget whenever we land on a different story.
  useEffect(() => {
    remainingRef.current = STORY_DURATION_MS;
    startedAtRef.current = null;
  }, [currentStory?.id]);

  // Auto-advance each story after five seconds, preserving remaining time across pauses.
  useEffect(() => {
    if (!currentStory || paused) return;
    if (remainingRef.current <= 0) {
      nextRef.current();
      return;
    }
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      startedAtRef.current = null;
      remainingRef.current = 0;
      nextRef.current();
    }, remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        startedAtRef.current = null;
      }
    };
  }, [currentStory?.id, paused]);

  // Never leave playback paused if the browser window loses focus mid-hold.
  useEffect(() => {
    if (!paused) return;
    function resumeOnBlur() {
      holdRef.current = false;
      setPaused(false);
    }
    window.addEventListener("blur", resumeOnBlur);
    return () => window.removeEventListener("blur", resumeOnBlur);
  }, [paused]);

  function startHold(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    holdRef.current = true;
    setPaused(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; pointerup still bubbles in supported browsers.
    }
  }

  function endHold() {
    if (!holdRef.current) return;
    holdRef.current = false;
    setPaused(false);
  }

  if (!currentGroup || !currentStory) return null;

  const atStart = groupIndex === 0 && storyIndex === 0;

  return (
    <div
      className="story-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`${currentGroup.authorName}'s story`}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeRefCallback.current();
      }}
    >
      <div className="story-viewer__shell">
        <div className="story-viewer__bars" aria-hidden="true">
          {currentGroup.stories.map((item, index) => (
            <span className="story-viewer__track" key={item.id}>
              {index < storyIndex ? (
                <span className="story-viewer__fill" />
              ) : index === storyIndex ? (
                <span
                  className={`story-viewer__fill story-viewer__fill--active${
                    paused ? " story-viewer__fill--paused" : ""
                  }`}
                />
              ) : null}
            </span>
          ))}
        </div>

        <div className="story-viewer__head">
          <Avatar
            name={currentGroup.authorName}
            photoUrl={currentGroup.authorPhotoUrl}
            size="sm"
          />
          <div className="story-viewer__author">
            <b>{currentGroup.isMine ? "Your story" : currentGroup.authorName}</b>
            <span>
              {timeAgo(currentStory.created_at)} · {timeLeft(currentStory.expires_at, now)}
            </span>
          </div>
          <span className="story-viewer__badge">24h story</span>
          {currentStory.can_delete && (
            <button
              type="button"
              className="story-viewer__icon-btn"
              onClick={() => onRequestDelete(currentStory)}
              aria-label="Delete this story"
              title="Delete story"
            >
              <TrashIcon size={16} />
            </button>
          )}
          <button
            type="button"
            className="story-viewer__icon-btn"
            onClick={() => closeRefCallback.current()}
            aria-label="Close stories"
            ref={closeRef}
          >
            ×
          </button>
        </div>

        <div
          className="story-viewer__card"
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onLostPointerCapture={endHold}
          onContextMenu={(event) => event.preventDefault()}
        >
          {currentStory.media ? (
            <>
              <img
                className="story-viewer__backdrop"
                src={currentStory.media.thumbnail_url}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <img
                className="story-viewer__image"
                src={currentStory.media.url}
                alt={currentStory.caption || "Story photograph"}
                draggable={false}
              />
              {currentStory.caption && (
                <div className="story-viewer__caption">
                  <p>{currentStory.caption}</p>
                </div>
              )}
            </>
          ) : (
            <div className="story-viewer__text">
              <p>{currentStory.caption}</p>
            </div>
          )}

          {paused && (
            <div className="story-viewer__paused" role="status" aria-live="polite">
              <span className="story-viewer__paused-bars" aria-hidden="true">
                <i />
                <i />
              </span>
              <span>
                <b>Paused</b> — release to resume
              </span>
            </div>
          )}

          {!atStart && (
            <button
              type="button"
              className="story-viewer__nav story-viewer__nav--prev"
              onClick={goPrev}
              aria-label="Previous story"
            >
              ‹
            </button>
          )}
          <button
            type="button"
            className="story-viewer__nav story-viewer__nav--next"
            onClick={goNext}
            aria-label={groupIndex === groups.length - 1 && storyIndex === currentGroup.stories.length - 1 ? "Close stories" : "Next story"}
          >
            ›
          </button>
        </div>

        <div className="story-viewer__footer">
          <span>
            <LockIcon size={13} /> Members of this house only
          </span>
          <span className="story-viewer__footer-meta">
            <span className="story-viewer__hold-hint">Hold screen to pause</span>
            <span>{timeLeft(currentStory.expires_at, now)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
