/** Light/dark appearance preference, stored per device. */

export type ColorMode = "light" | "dark";

const STORAGE_KEY = "kinfolk-color-mode";

export function getColorMode(): ColorMode {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyColorMode(mode: ColorMode): void {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* storage may be unavailable in private browsing */
  }
}
