/** @file The key that saves a box of text, where Enter alone begins a new line. */

import type { KeyboardEvent } from "react";

/** True for Ctrl or Cmd with Enter, which saves. */
export function isSave(event: KeyboardEvent): boolean {
  return event.key === "Enter" && (event.ctrlKey || event.metaKey);
}
