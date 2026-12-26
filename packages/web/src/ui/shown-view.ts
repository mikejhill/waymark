/** @file Where to go when what is on screen is gone. */

import { Routes, type ViewRef } from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";

/** The view on screen, which goes when what it showed is gone. */
export class ShownView {
  /** Whether a view is the one on screen. */
  static isHere(ref: ViewRef): boolean {
    return (
      Routes.hashOf(Routes.viewOf(window.location.hash)) === Routes.hashOf(ref)
    );
  }

  /** Leave a view for the Inbox when it is the one on screen, as after deleting what it showed. */
  static leave(controller: Controller, ref: ViewRef): void {
    if (ShownView.isHere(ref)) {
      controller.navigate({ kind: "builtin", id: "inbox" });
    }
  }
}
