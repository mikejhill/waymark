/** @file The alert for a reminder that goes off while Waymark is open (P6). */

import type { Notification } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import { NotificationLists } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { NotificationWork } from "./notification-work.ts";
import { useSwipeAway } from "./Swipe.tsx";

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

/** One reminder that just went off, with what can be done about it. */
function ReminderCard(props: {
  readonly latest: Notification;
  readonly others: number;
}): ReactElement {
  const controller = useController();
  const { latest, others } = props;
  const swipe = useSwipeAway(() => {
    new NotificationWork(controller).read(latest);
  });
  return (
    <div className="reminder-alert" role="alert" {...swipe}>
      <p>
        <span className="count">
          {latest.taskId === null ? "Daily Plan" : "Reminder"}
        </span>
        <strong>{latest.title}</strong>
      </p>
      <div className="notification-actions">
        <button
          type="button"
          className="primary small"
          onClick={() => {
            new NotificationWork(controller).open(latest);
          }}
        >
          Open
        </button>
        <button
          type="button"
          className="small"
          onClick={() => {
            new NotificationWork(controller).snooze(latest, "10m");
          }}
        >
          Snooze 10 Minutes
        </button>
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            new NotificationWork(controller).read(latest);
          }}
        >
          Dismiss
        </button>
        {others > 0 ? (
          <button
            type="button"
            className="quiet small"
            onClick={() => {
              controller.navigate({ kind: "notifications" });
            }}
          >
            {String(others)} More
          </button>
        ) : null}
      </div>
    </div>
  );
}
