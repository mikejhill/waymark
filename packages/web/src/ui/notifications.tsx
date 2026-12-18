/** @file Reminders that went off and news of what others did: the reminder alert, and the list with snooze and settings (P6). */

import { useEffect, useState, type ReactElement } from "react";

import { newsText, type Notification, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  markRead,
  shownNotifications,
  snooze,
  snoozeUntil,
  toggleComplete,
  unreadNotifications,
  type ViewRef,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { InlineInput } from "./inline-input.js";
import { Backdrop } from "./overlays.js";
import { ReminderSettings } from "./reminder-settings.js";

const WHEN = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Snooze a notification for a phrase such as `10m` or `tomorrow 9am`. */
function runSnooze(
  controller: Controller,
  notification: Notification,
  phrase: string,
): void {
  const context = controller.context();
  const until = snoozeUntil(context.state, context.now, phrase);
  if (until === null) {
    controller.notify(`"${phrase}" is not a time to come. Try 10m or 9am.`);
    return;
  }
  controller.run(
    snooze(context, notification, until),
    `Snoozed until ${WHEN.format(until)}`,
  );
}

/** Mark one notification as read, without a toast. */
function runRead(controller: Controller, notification: Notification): void {
  controller.run(markRead(controller.context(), [notification]), null);
}

/** The view a notification without a task is about; Today for the daily plan. */
function subjectView(notification: Notification): ViewRef {
  const { projectId = null, teamId = null } = notification;
  if (teamId !== null) {
    return { kind: "team", id: teamId };
  }
  return projectId === null
    ? { kind: "builtin", id: "today" }
    : { kind: "project", id: projectId };
}

/** Go to what a notification is about: its task, or else its project, team, or Today. */
function runOpen(controller: Controller, notification: Notification): void {
  runRead(controller, notification);
  const { taskId } = notification;
  if (taskId !== null) {
    controller.openTask(taskId);
  } else {
    controller.navigate(subjectView(notification));
  }
}

/** Snooze buttons, and a box for any other time. */
function Snooze(props: { readonly notification: Notification }): ReactElement {
  const controller = useController();
  const choice = (label: string, phrase: string): ReactElement => (
    <button
      type="button"
      className="quiet small"
      onClick={() => {
        runSnooze(controller, props.notification, phrase);
      }}
    >
      {label}
    </button>
  );
  return (
    <span className="snooze" role="group" aria-label="Snooze">
      <span className="count">Snooze</span>
      {choice("10 Minutes", "10m")}
      {choice("1 Hour", "1h")}
      {choice("Tomorrow", "tomorrow 9am")}
      <InlineInput
        label="Other"
        className="quiet small"
        placeholder="fri 2pm"
        onSubmit={(phrase) => {
          runSnooze(controller, props.notification, phrase);
        }}
      />
    </span>
  );
}

/** Snooze and Complete, or a note that the task is already done. */
function NotificationActions(props: {
  readonly notification: Notification;
  /** The task it is about; undefined for the daily plan. */
  readonly task: Task | undefined;
}): ReactElement | null {
  const controller = useController();
  const { notification, task } = props;
  if (![undefined, "assigned"].includes(notification.event)) {
    // Nothing to do about what is already done or said.
    return null;
  }
  if (task !== undefined && task.completedAt !== null) {
    return (
      <div className="notification-actions">
        <span className="count">Completed</span>
      </div>
    );
  }
  return (
    <div className="notification-actions">
      <Snooze notification={notification} />
      {task?.uncompletable === false ? (
        <button
          type="button"
          className="small"
          onClick={() => {
            const context = controller.context();
            controller.run(
              [
                ...markRead(context, [notification]),
                ...toggleComplete(context, task),
              ],
              "Completed task",
            );
          }}
        >
          Complete
        </button>
      ) : null}
    </div>
  );
}

/** One notification in the list. */
function NotificationItem(props: {
  readonly notification: Notification;
  readonly state: WorkspaceState;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { notification } = props;
  const task = props.state.task.get(notification.taskId ?? "");
  const unread = notification.readAt === null;
  const news = newsText(notification);
  return (
    <li className={`notification${unread ? " unread" : ""}`}>
      <button
        type="button"
        className="notification-title"
        onClick={() => {
          runOpen(controller, notification);
          props.onClose();
        }}
      >
        {task?.title ?? notification.title}
        {unread ? <span className="visually-hidden">, unread</span> : null}
      </button>
      <time dateTime={notification.at}>
        {WHEN.format(new Date(notification.at))}
      </time>
      {news === null ? null : <p className="notification-news">{news}</p>}
      <NotificationActions notification={notification} task={task} />
    </li>
  );
}

/** The notifications dialog: newest first, with reminder settings at the end. */
function NotificationsDialog(props: {
  readonly state: WorkspaceState;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const close = useFocusOnMount<HTMLButtonElement>();
  const { state, onClose } = props;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  const shown = shownNotifications(state);
  const unread = unreadNotifications(state);
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog notifications"
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
      >
        <h2>Notifications</h2>
        {shown.length === 0 ? (
          <p className="hint">
            Nothing yet. Tasks with a time remind you here; write{" "}
            <code>!30m</code> or <code>!tomorrow 9am</code> in a task to choose
            when.
          </p>
        ) : (
          <ul className="notification-list">
            {shown.map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                state={state}
                onClose={onClose}
              />
            ))}
          </ul>
        )}
        <ReminderSettings state={state} />
        <div className="dialog-actions">
          {unread.length === 0 ? null : (
            <button
              type="button"
              onClick={() => {
                controller.run(
                  markRead(controller.context(), unread),
                  "Marked all as read",
                );
              }}
            >
              Mark All as Read
            </button>
          )}
          <button
            ref={close}
            type="button"
            className="primary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </Backdrop>
  );
}

/** A key that changes when a notification comes back from a snooze. */
function arrivalKey(notification: Notification): string {
  return `${notification.id}:${notification.at}`;
}

/** The alert for reminders that arrive while the app is open; it stays until answered. */
function ReminderAlert(props: {
  readonly state: WorkspaceState;
  readonly onShowAll: () => void;
}): ReactElement | null {
  const controller = useController();
  const unread = unreadNotifications(props.state);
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
    <div className="reminder-alert" role="alert" key={arrivalKey(latest)}>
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
            runOpen(controller, latest);
          }}
        >
          Open
        </button>
        <button
          type="button"
          className="small"
          onClick={() => {
            runSnooze(controller, latest, "10m");
          }}
        >
          Snooze 10 Minutes
        </button>
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            runRead(controller, latest);
          }}
        >
          Dismiss
        </button>
        {arrived.length > 1 ? (
          <button
            type="button"
            className="quiet small"
            onClick={props.onShowAll}
          >
            {String(arrived.length - 1)} More
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The notifications dialog while it is open, and reminder alerts otherwise. */
export function NotificationLayer(props: {
  readonly state: WorkspaceState;
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}): ReactElement {
  return props.open ? (
    <NotificationsDialog state={props.state} onClose={props.onClose} />
  ) : (
    <ReminderAlert state={props.state} onShowAll={props.onOpen} />
  );
}
