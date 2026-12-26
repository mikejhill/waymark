/** @file The key that saves a box of text, where Enter alone begins a new line. */

import type { KeyboardEvent } from "react";

/** The key that saves. */
export class SaveKey {
  /** True for Ctrl or Cmd with Enter, which saves. */
  static isPressed(event: KeyboardEvent): boolean {
    return event.key === "Enter" && (event.ctrlKey || event.metaKey);
  }
}
