import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type MenuEntry =
  | { kind: "label"; label: string }
  | { kind: "separator" }
  | {
      kind: "action";
      key: string;
      label: string;
      icon?: ReactNode;
      onSelect: () => void;
      tone?: "danger";
      disabled?: boolean;
    };

interface MenuProps {
  /** Accessible name for the trigger button and the menu itself. */
  label: string;
  icon: ReactNode;
  entries: MenuEntry[];
  triggerClassName?: string;
  menuClassName?: string;
}

/**
 * Accessible action menu: a small trigger button with a portal-rendered
 * dropdown. The portal keeps the menu from being clipped by cards with
 * `overflow: hidden`; positioning flips above the trigger when there is no
 * room below. Supports click-outside / Escape / scroll dismissal and full
 * Arrow / Home / End / Tab keyboard navigation.
 */
export function Menu({
  label,
  icon,
  entries,
  triggerClassName = "icon-btn",
  menuClassName = "",
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusEdgeRef = useRef<"first" | "last">("first");
  const menuId = useId();

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setCoords(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  // Measure once open and pin the menu beside the trigger, inside the viewport.
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const pad = 8;
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;

    let left = rect.right - menuWidth;
    left = Math.min(Math.max(pad, left), Math.max(pad, window.innerWidth - menuWidth - pad));

    let top = rect.bottom + gap;
    if (top + menuHeight > window.innerHeight - pad && rect.top - gap - menuHeight >= pad) {
      top = rect.top - gap - menuHeight;
    }
    top = Math.max(pad, Math.min(top, Math.max(pad, window.innerHeight - menuHeight - pad)));
    setCoords({ top, left });
  }, [open, entries.length]);

  // Move focus into the menu as soon as it has been positioned.
  useEffect(() => {
    if (!open || !coords) return;
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not([disabled])'
    );
    if (!items || items.length === 0) {
      menuRef.current?.focus({ preventScroll: true });
      return;
    }
    const target = focusEdgeRef.current === "last" ? items[items.length - 1] : items[0];
    target.focus({ preventScroll: true });
  }, [open, coords]);

  // Dismiss on outside press, scroll or resize while open.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    }
    function onViewportChange() {
      close();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, close]);

  function openMenu(edge: "first" | "last") {
    focusEdgeRef.current = edge;
    setOpen(true);
  }

  function toggle() {
    if (open) close();
    else openMenu("first");
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openMenu("first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openMenu("last");
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])'
      ) ?? []
    );
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      // Put focus back on the trigger first so Tab continues naturally from it.
      close();
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        items[(index + 1) % items.length].focus({ preventScroll: true });
        break;
      case "ArrowUp":
        event.preventDefault();
        items[(index - 1 + items.length) % items.length].focus({ preventScroll: true });
        break;
      case "Home":
        event.preventDefault();
        items[0].focus({ preventScroll: true });
        break;
      case "End":
        event.preventDefault();
        items[items.length - 1].focus({ preventScroll: true });
        break;
      default:
        break;
    }
  }

  function selectAction(entry: Extract<MenuEntry, { kind: "action" }>) {
    if (entry.disabled) return;
    // Close first and hand focus back to the trigger; any modal opened by the
    // action will then capture the trigger and restore focus to it on close.
    close();
    triggerRef.current?.focus({ preventScroll: true });
    entry.onSelect();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${triggerClassName}${open ? " is-open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        onClick={toggle}
        onKeyDown={handleTriggerKeyDown}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            className={`menu ${menuClassName}`.trim()}
            style={
              coords
                ? { top: coords.top, left: coords.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
            onKeyDown={handleMenuKeyDown}
            onContextMenu={(event) => event.preventDefault()}
          >
            {entries.map((entry, index) => {
              if (entry.kind === "label") {
                return (
                  <div key={`label-${index}`} className="menu__label" role="presentation">
                    {entry.label}
                  </div>
                );
              }
              if (entry.kind === "separator") {
                return <div key={`sep-${index}`} className="menu__sep" role="separator" />;
              }
              return (
                <button
                  key={entry.key}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={`menu__item${entry.tone === "danger" ? " menu__item--danger" : ""}`}
                  disabled={entry.disabled}
                  onClick={() => selectAction(entry)}
                >
                  {entry.icon}
                  <span className="menu__item-label">{entry.label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
