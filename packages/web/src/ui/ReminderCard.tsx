/** @file What is shown of a reminder that goes off while Waymark is open, and what can be done about it (P6). */

import type { Notification } from "@waymark/core";
import type { ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { NotificationWork } from "./notification-work.ts";
import { useSwipeAway } from "./Swipe.tsx";

/** One reminder that just went off, with what can be done about it. */
export function ReminderCard(props: {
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
