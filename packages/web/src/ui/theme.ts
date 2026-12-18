/** @file The theme setting: follow the system, or always light or dark. Kept per device. */

import { useCallback, useState } from "react";

/** A theme choice. */
export type Theme = "system" | "light" | "dark";

const KEY = "waymark.theme";

/** The order the theme button steps through. */
const NEXT: Readonly<Record<Theme, Theme>> = {
  system: "light",
  light: "dark",
  dark: "system",
};

/** The saved theme, or `system`. */
export function readTheme(storage: Storage = window.localStorage): Theme {
  const saved = storage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** Show a theme; `system` lets the operating system decide. */
export function applyTheme(
  theme: Theme,
  root: HTMLElement = document.documentElement,
): void {
  if (theme === "system") {
    delete root.dataset["theme"];
  } else {
    root.dataset["theme"] = theme;
  }
}

/** The current theme, a setter that shows and saves it, and the next theme in turn. */
export function useTheme(): {
  readonly theme: Theme;
  readonly next: Theme;
  readonly setTheme: (theme: Theme) => void;
} {
  const [theme, setState] = useState(readTheme);
  const setTheme = useCallback((value: Theme) => {
    window.localStorage.setItem(KEY, value);
    applyTheme(value);
    setState(value);
  }, []);
  return { theme, next: NEXT[theme], setTheme };
}
