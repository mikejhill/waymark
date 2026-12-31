/** @file The way back to Home Assistant from a full page that cannot go on by itself. */

import type { ReactElement } from "react";

import { FullPage } from "../shared/full-page.ts";

/** A button that opens Waymark inside Home Assistant, which signs people in; nothing where it already is. */
export function ToHomeAssistant(): ReactElement | null {
  return FullPage.isOn ? (
    <button
      type="button"
      onClick={() => {
        FullPage.toggle();
      }}
    >
      Open in Home Assistant
    </button>
  ) : null;
}
