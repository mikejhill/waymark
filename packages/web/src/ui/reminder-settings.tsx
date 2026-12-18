/** @file Reminder settings: the automatic reminder and the time zone reminders use. */

import type { ReactElement } from "react";

import {
  autoReminderOf,
  dailyPlanOf,
  NO_AUTO_REMINDER,
  timeZoneOf,
  type WorkspaceState,
} from "@waymark/sync";

import { formatTimeShort } from "@waymark/core";

import {
  setAutoReminder,
  setDailyPlan,
  setTimeZone,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { MailSettings } from "./mail-settings.js";
import { PushSettings } from "./push-settings.js";

const CHOICES: readonly (readonly [string, string])[] = [
  [NO_AUTO_REMINDER, "Off"],
  ["0", "When It Is Due"],
  ["10", "10 Minutes Before"],
  ["30", "30 Minutes Before"],
  ["60", "1 Hour Before"],
  ["1440", "1 Day Before"],
];

/** Every full hour, as the stored `HH:MM` and what people read. */
const HOURS: readonly (readonly [string, string])[] = Array.from(
  { length: 24 },
  (_, hour) => [
    `${String(hour).padStart(2, "0")}:00`,
    formatTimeShort(hour * 60),
  ],
);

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
          value={dailyPlanOf(props.state) ?? ""}
          onChange={(event) => {
            controller.run(
              setDailyPlan(controller.context(), event.target.value),
              "Changed the daily plan",
            );
          }}
        >
          <option value="">Off</option>
          {HOURS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        One notification a day with what is due and overdue, on days that have
        any.
      </p>
    </>
  );
}

/** This device's time zone name. */
export function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The reminder settings, folded away until opened. */
export function ReminderSettings(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const automatic = autoReminderOf(props.state);
  const value = automatic === null ? NO_AUTO_REMINDER : String(automatic);
  const zone = timeZoneOf(props.state).name;
  const device = deviceTimeZone();
  return (
    <details className="reminder-settings">
      <summary>Reminder Settings</summary>
      <label className="field">
        <span>Tasks with a Time</span>
        <select
          value={value}
          onChange={(event) => {
            controller.run(
              setAutoReminder(controller.context(), event.target.value),
              "Changed the automatic reminder",
            );
          }}
        >
          {CHOICES.map(([choice, text]) => (
            <option key={choice} value={choice}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        Reminders written in a task replace this one for that task.
      </p>
      <DailyPlanChoice state={props.state} />
      <div className="field">
        <span>Time Zone</span>
        <p>
          {zone}{" "}
          {zone === device ? null : (
            <button
              type="button"
              className="small"
              onClick={() => {
                controller.run(
                  setTimeZone(controller.context(), device),
                  "Changed the time zone",
                );
              }}
            >
              Use {device}
            </button>
          )}
        </p>
      </div>
      <PushSettings />
      <MailSettings state={props.state} />
    </details>
  );
}
