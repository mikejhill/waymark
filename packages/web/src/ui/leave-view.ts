/** @file Where to go when what is on screen is gone. */

import { hashOf, viewOf, type ViewRef } from "../workspace/index.js";
import type { Controller } from "./controller.js";

/** Whether a view is the one on screen. */
export function isHere(ref: ViewRef): boolean {
  return hashOf(viewOf(window.location.hash)) === hashOf(ref);
}

/** Leave a view for the Inbox when it is the one on screen, as after deleting what it showed. */
export function leaveView(controller: Controller, ref: ViewRef): void {
  if (isHere(ref)) {
    controller.navigate({ kind: "builtin", id: "inbox" });
  }
}
