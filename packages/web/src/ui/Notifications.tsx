/** @file Reminders that went off and news of what others did: the reminder alert, and the screen that lists them (P6). */

import { NewsText, type Notification, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  DateFormats,
  NotificationChanges,
  NotificationLists,
  Routes,
  TaskActions,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { NotificationWork } from "./notification-work.ts";
import { useSwipeAway } from "./Swipe.tsx";

/** Snooze buttons, and a box for any other time. */
function Snooze(props: { readonly notification: Notification }): ReactElement {
  const controller = useController();
  const choice = (label: string, phrase: string): ReactElement => (
    <button
      type="button"
      className="quiet small"
      onClick={() => {
        new NotificationWork(controller).snooze(props.notification, phrase);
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
          new NotificationWork(controller).snooze(props.notification, phrase);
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
                ...new NotificationChanges(context).markRead([notification]),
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
          new NotificationWork(controller).open(notification);
        }}
      >
        {task?.title ?? notification.title}
        {unread ? <span className="visually-hidden">, unread</span> : null}
      </button>
      <time dateTime={notification.at}>
        {DateFormats.textOf(props.state).moment(new Date(notification.at))}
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
  const shown = new NotificationLists(state).shown();
  const unread = new NotificationLists(state).unread();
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
                  new NotificationChanges(controller.context()).markRead(
                    unread,
                  ),
                  "Marked all as read",
                );
              }}
            >
              Mark All as Read
            </button>
          )}
          <a
            className="button small"
            href={Routes.hashOf({ kind: "settings", section: "notifications" })}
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
