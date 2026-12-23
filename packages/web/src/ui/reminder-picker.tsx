/** @file Picking a reminder: some time before a task is due, or a date and time of its own. */

import { useState, type ReactElement } from "react";

import type { Due, Reminder } from "@waymark/core";

import {
  lengthText,
  REMIND_BEFORE,
  reminderText,
  repeating,
  type DateChange,
} from "../workspace/index.js";
import { DatePicker } from "./date-picker.js";
import { useDates } from "./dates.js";

/** The time a reminder has until another is set. */
const MORNING = "09:00";

/** A day with nothing else said about it. */
const PLAIN = { time: null, recurrence: null };

/** The moment a change leaves, which always has a time. */
function changed(moment: Due | null, change: DateChange): Due | null {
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
      return repeating(moment, change.rule, change.today);
    case "none":
      return null;
  }
}

/** The moment after a change; a reminder always has a time. */
function momentAfter(moment: Due | null, change: DateChange): Due | null {
  const next = changed(moment, change);
  return next === null ? null : { ...next, time: next.time ?? MORNING };
}

/** The picker. */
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
          {REMIND_BEFORE.map((minutes) => (
            <button
              key={minutes}
              type="button"
              className="small"
              onClick={() => {
                props.onPick({ kind: "before", minutes });
              }}
            >
              {lengthText(minutes)} before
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
          setMoment(momentAfter(moment, change));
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
          Remind Me {reminderText(reminder, dates)}
        </button>
      )}
    </>
  );
}
