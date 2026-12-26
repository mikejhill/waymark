/** @file Whether changes reach the server: silent while they do, a line in words when they do not (P3). */

import type { ReactElement } from "react";

import type { SyncStatus } from "../sync/index.ts";
import { Icon } from "./icons.tsx";

/** What an open connection says to those who listen rather than look. */
function quietText(status: SyncStatus): string {
  if (status.state === "queued") {
    return `Saving ${String(status.queued)}…`;
  }
  return status.state === "syncing" ? "Syncing…" : "Synced";
}

/** What being offline means for what is changed here. */
function waiting({ queued, kept }: SyncStatus): string {
  if (kept === "saving") {
    return "Your last change is being saved on this device.";
  }
  if (kept === "no") {
    return "This browser did not save your changes. Keep this page open until you are back.";
  }
  if (queued === 0) {
    return "You can go on working. Changes are kept on this device.";
  }
  return queued === 1
    ? "1 change is kept on this device and sent when you are back."
    : `${String(queued)} changes are kept on this device and sent when you are back.`;
}

/** What is wrong with the connection and what that means, or null when nothing is. */
function troubleOf(status: SyncStatus): readonly [string, string] | null {
  switch (status.state) {
    case "offline":
      return ["Offline", waiting(status)];
    case "signedOut":
      return ["Signed Out", status.message ?? "Sign in again to sync."];
    case "error":
      return [
        "Sync Error",
        status.message ?? "The server refused what was sent.",
      ];
    case "synced":
    case "queued":
    case "syncing":
      return null;
  }
}

/** The state of the connection. There is nothing to see while all is well. */
export function Connection(props: {
  readonly status: SyncStatus;
}): ReactElement {
  const trouble = troubleOf(props.status);
  return (
    <div
      role="status"
      className={trouble === null ? "visually-hidden" : "connection"}
    >
      {trouble === null ? (
        quietText(props.status)
      ) : (
        <>
          <Icon name="offline" />
          <p>
            <strong>{trouble[0]}</strong> {trouble[1]}
          </p>
        </>
      )}
    </div>
  );
}
