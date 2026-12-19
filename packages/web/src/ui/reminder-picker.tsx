/** @file Picking a reminder: some time before a task is due, or a date and time of its own. */

import { useState, type ReactElement } from "react";

import type { Due, Reminder } from "@waymark/core";

import {
  lengthText,
  REMIND_BEFORE,
  reminderText,
  type DateChange,
} from "../workspace/index.js";
import { DatePicker } from "./date-picker.js";
import { useDates } from "./dates.js";

/** The time a reminder has until another is set. */
const MORNING = "09:00";

/** The moment a change leaves, which always has a time. */
function momentAfter(moment: Due | null, change: DateChange): Due | null {
  switch (change.kind) {
    case "day":
      return {
        date: change.date,
        time: moment?.time ?? MORNING,
        recurrence: null,
        text: "",
      };
    case "due":
      return { ...change.due, time: change.due.time ?? MORNING, text: "" };
    case "time":
      return moment === null
        ? null
        : { ...moment, time: change.time ?? MORNING, text: "" };
    case "none":
      return null;
  }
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
