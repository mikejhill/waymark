/** @file The alert for a reminder that goes off while Waymark is open (P6). */

import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import { NotificationLists } from "../workspace/index.ts";
import { ReminderCard } from "./LaterParts.tsx";
import { NotificationWork } from "./notification-work.ts";

/** The alert for reminders that arrive while the app is open; it stays until answered. */
export function ReminderAlert(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
  const unread = new NotificationLists(props.state).unread();
  // Reminders from before the app was opened wait in the list instead of interrupting.
  const [openedAt] = useState(() => Date.now());
  const arrived = unread.filter(
    // News never interrupts; it waits in the list and raises the count.
    (notification) =>
      notification.event === undefined &&
      Date.parse(notification.at) > openedAt - 60_000,
  );
  const [latest] = arrived;
  if (latest === undefined) {
    return null;
  }
  return (
    <ReminderCard
      key={NotificationWork.keyOf(latest)}
      latest={latest}
      others={arrived.length - 1}
    />
  );
}
