/** @file Reminders that went off and news of what others did: the reminder alert, and the screen that lists them (P6). */

import { NewsText, type Notification, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  dateTextOf,
  hashOf,
  markRead,
  shownNotifications,
  snooze,
  snoozeUntil,
  TaskActions,
  unreadNotifications,
  type ViewRef,
} from "../workspace/index.ts";
import { useController, type Controller } from "./controller.ts";
import { InlineInput } from "./inline-input.tsx";
import { useSwipeAway } from "./swipe.ts";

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
    `Snoozed until ${dateTextOf(context.state).moment(until)}`,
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
                ...new TaskActions(context).toggleComplete(task),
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
}): ReactElement {
  const controller = useController();
  const { notification } = props;
  const task = props.state.task.get(notification.taskId ?? "");
  const unread = notification.readAt === null;
  const news = NewsText.of(notification);
  return (
    <li className={`notification${unread ? " unread" : ""}`}>
      <button
        type="button"
        className="notification-title"
        onClick={() => {
          runOpen(controller, notification);
        }}
      >
        {task?.title ?? notification.title}
        {unread ? <span className="visually-hidden">, unread</span> : null}
      </button>
      <time dateTime={notification.at}>
        {dateTextOf(props.state).moment(new Date(notification.at))}
      </time>
      {news === null ? null : <p className="notification-news">{news}</p>}
      <NotificationActions notification={notification} task={task} />
    </li>
  );
}

/** The Notifications screen: newest first. */
export function NotificationsPane(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { state } = props;
  const shown = shownNotifications(state);
  const unread = unreadNotifications(state);
  return (
    <main className="view" aria-label="Notifications">
      <header className="view-header">
        <h1>Notifications</h1>
        <div className="view-actions">
          {unread.length === 0 ? null : (
            <button
              type="button"
              className="small"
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
          <a
            className="button small"
            href={hashOf({ kind: "settings", section: "notifications" })}
          >
            Notification Settings
          </a>
        </div>
      </header>
      {shown.length === 0 ? (
        <p className="empty">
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
            />
          ))}
        </ul>
      )}
    </main>
  );
}

/** A key that changes when a notification comes back from a snooze. */
function arrivalKey(notification: Notification): string {
  return `${notification.id}:${notification.at}`;
}

/** The alert for reminders that arrive while the app is open; it stays until answered. */
export function ReminderAlert(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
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
    <ReminderCard
      key={arrivalKey(latest)}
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
    runRead(controller, latest);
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
