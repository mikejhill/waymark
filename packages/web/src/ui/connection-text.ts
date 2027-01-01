/** @file How the connection is, in words. */

import type { SyncStatus } from "../sync/index.ts";

/** Says how the connection is. */
export class ConnectionText {
  static readonly #unsaved =
    "This browser did not save your changes. Keep this page open until you are back.";

  /** What an open connection says to those who listen rather than look. */
  static quiet(status: SyncStatus): string {
    if (status.state === "queued") {
      return `Saving ${String(status.queued)}…`;
    }
    return status.state === "syncing" ? "Syncing…" : "Synced";
  }

  /** What is wrong with the connection and what that means, or null when nothing is. */
  static troubleOf(status: SyncStatus): readonly [string, string] | null {
    switch (status.state) {
      case "offline":
        return ["Offline", ConnectionText.#waiting(status)];
      case "signedOut":
        return ["Signed Out", status.message ?? "Sign in again to sync."];
      case "error":
        return ["Sync Error", ConnectionText.#refused(status)];
      case "synced":
      case "queued":
      case "syncing":
        return null;
    }
  }

  /** What a refusal of the server means: first of all that changes can still be lost. */
  static #refused({ queued, kept, message }: SyncStatus): string {
    const why = message ?? "The server refused what was sent.";
    return kept === "no" && queued > 0
      ? `${ConnectionText.#unsaved} ${why}`
      : why;
  }

  /** What being offline means for what is changed here. */
  static #waiting({ queued, kept }: SyncStatus): string {
    if (kept === "saving") {
      return "Your last change is being saved on this device.";
    }
    if (kept === "no") {
      return ConnectionText.#unsaved;
    }
    if (queued === 0) {
      return "You can go on working. Changes are kept on this device.";
    }
    return queued === 1
      ? "1 change is kept on this device and sent when you are back."
      : `${String(queued)} changes are kept on this device and sent when you are back.`;
  }
}
