/** @file Picking a reminder: some time before a task is due, or a date and time of its own. */

import type { Due, Reminder } from "@waymark/core";
import { useState, type ReactElement } from "react";

import {
  FieldChoices,
  RepeatRules,
  type DateChange,
} from "../workspace/index.ts";
import { DatePicker } from "./DatePicker.tsx";
import { useDates } from "./Dates.tsx";

/** A day with nothing else said about it. */
const PLAIN = { time: null, recurrence: null };

/** Moments for a reminder, which always have a time. */
class ReminderMoments {
  /** The time a reminder has until another is set. */
  static readonly #morning = "09:00";

  /** The moment after a change; a reminder always has a time. */
  static after(moment: Due | null, change: DateChange): Due | null {
    const next = ReminderMoments.#changed(moment, change);
    return next === null
      ? null
      : { ...next, time: next.time ?? ReminderMoments.#morning };
  }

  /** The moment a change leaves, which always has a time. */
  static #changed(moment: Due | null, change: DateChange): Due | null {
    switch (change.kind) {
      case "day":
        return { ...(moment ?? PLAIN), date: change.date, text: "" };
      case "due":
        return { ...change.due, text: "" };
      case "time":
        return moment === null
          ? null
          : { ...moment, time: change.time, text: "" };
      case "repeat":
        return RepeatRules.repeating(moment, change.rule, change.today);
      case "none":
        return null;
    }
  }
}

/** When to be reminded: so long before a task, or at a time. */
export function ReminderPicker(props: {
  /** Whether the task has a due time to count back from. */
  readonly timed: boolean;
  readonly onPick: (reminder: Reminder) => void;
}): ReactElement {
  const dates = useDates();
  const [moment, setMoment] = useState<Due | null>(null);
  const reminder: Reminder | null =
    moment === null ? null : { kind: "at", due: moment };
  return (
    <>
      {props.timed ? (
        <div className="before">
          {FieldChoices.remindBefore.map((minutes) => (
            <button
              key={minutes}
              type="button"
              className="small"
              onClick={() => {
                props.onPick({ kind: "before", minutes });
              }}
            >
              {FieldChoices.lengthText(minutes)} before
            </button>
          ))}
        </div>
      ) : null}
      <DatePicker
        label="Reminder"
        value={moment}
        timed
        repeats
        none={null}
        onPick={(change) => {
          setMoment(ReminderMoments.after(moment, change));
        }}
      />
      {reminder === null ? (
        <p className="hint">Pick a day, or type one with its time.</p>
      ) : (
        <button
          type="button"
          className="primary"
          onClick={() => {
            props.onPick(reminder);
          }}
        >
          Remind Me {FieldChoices.reminderText(reminder, dates)}
        </button>
      )}
    </>
  );
}
