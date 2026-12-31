/** @file Notification settings: automatic reminders, the daily plan, news of what others do, and where they arrive. */

import { TimeOfDay, type NewsEvent } from "@waymark/core";
import { AccountSettings, type WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { NotificationChanges } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { MailSettings } from "./MailSettings.tsx";
import { PushSettings } from "./PushSettings.tsx";

/** The choices for when to be reminded. */
class ReminderChoices {
  /** How long before a task with a time, as stored and in words. */
  static readonly before: readonly (readonly [string, string])[] = [
    [AccountSettings.noAutoReminder, "Off"],
    ["0", "When It Starts"],
    ["10", "10 Minutes Before"],
    ["30", "30 Minutes Before"],
    ["60", "1 Hour Before"],
    ["1440", "1 Day Before"],
  ];
  /** Every full hour, as the stored `HH:MM` and what people read. */
  static readonly hours: readonly (readonly [string, string])[] = Array.from(
    { length: 24 },
    (_, hour) => [
      `${String(hour).padStart(2, "0")}:00`,
      TimeOfDay.formatShort(hour * 60),
    ],
  );
}

/** When the daily plan arrives, or Off. */
function DailyPlanChoice(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  return (
    <>
      <label className="field">
        <span>Daily Plan</span>
        <select
          value={new AccountSettings(props.state).dailyPlan() ?? ""}
          onChange={(event) => {
            controller.run(
              new NotificationChanges(controller.context()).setDailyPlan(
                event.target.value,
              ),
              "Changed the daily plan",
            );
          }}
        >
          <option value="">Off</option>
          {ReminderChoices.hours.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        One notification a day with what is planned and overdue, on days that
        have any.
      </p>
    </>
  );
}

/** The news a user can turn off. */
const NEWS: readonly (readonly [NewsEvent, string])[] = [
  ["assigned", "Gives You a Task"],
  ["completed", "Completes a Task You Follow"],
  ["commented", "Comments Where You Follow"],
  ["mentioned", "Mentions You"],
];

/** Which news to be told about; shown once a project is shared. */
function NewsChoices(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const muted = new AccountSettings(props.state).mutedNews();
  if (props.state.member.size === 0) {
    return null;
  }
  return (
    <fieldset className="news-choices">
      <legend>Tell Me When Someone</legend>
      {NEWS.map(([event, text]) => (
        <label key={event} className="toggle">
          <input
            type="checkbox"
            checked={!muted.has(event)}
            onChange={(change) => {
              controller.run(
                new NotificationChanges(controller.context()).setNewsWanted(
                  event,
                  change.target.checked,
                ),
                "Changed notifications",
              );
            }}
          />
          {text}
        </label>
      ))}
      <p className="hint">
        You follow tasks that are assigned to you, that you assigned to someone,
        or that you commented on.
      </p>
    </fieldset>
  );
}

/** The notification settings. */
export function ReminderSettings(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const automatic = new AccountSettings(props.state).autoReminder();
  const value =
    automatic === null ? AccountSettings.noAutoReminder : String(automatic);
  return (
    <div className="reminder-settings">
      <label className="field">
        <span>Tasks with a Time</span>
        <select
          value={value}
          onChange={(event) => {
            controller.run(
              new NotificationChanges(controller.context()).setAutoReminder(
                event.target.value,
              ),
              "Changed the automatic reminder",
            );
          }}
        >
          {ReminderChoices.before.map(([choice, text]) => (
            <option key={choice} value={choice}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        A task with its own reminders does not get this one.
      </p>
      <DailyPlanChoice state={props.state} />
      <NewsChoices state={props.state} />
      <PushSettings />
      <MailSettings state={props.state} />
    </div>
  );
}
