/** @file Picking a date: type it, press a near day, or find it on a month; with a time where one fits (P1). */

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  addDays,
  formatIsoDate,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  sameDate,
  startOfWeek,
  type Due,
  type PlainDate,
} from "@waymark/core";
import { localDate } from "@waymark/sync";

import {
  calendarDates,
  dueFromPhrase,
  pageTitle,
  turnPage,
  weekdayInitials,
  type DateChange,
  type DateText,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { useDates } from "./dates.js";
import { useFocusOnMount } from "./focus.js";
import { Icon } from "./icons.js";

/** Date picker settings. */
export interface DatePickerProps {
  /** What the date is for: "Due Date". */
  readonly label: string;
  /** The date and time there is now. */
  readonly value: {
    readonly date: string;
    readonly time: string | null;
  } | null;
  /** Whether a time can be set. */
  readonly timed: boolean;
  /** Whether a typed date can repeat. */
  readonly repeats: boolean;
  /** The button that takes the date away, or null where there must be one. */
  readonly none: string | null;
  readonly onPick: (change: DateChange) => void;
}

/** What a typed date means: "Fri, Dec 18, 9am ↻". */
function meaning(due: Due, dates: DateText): string {
  const time =
    due.time === null ? "" : `, ${formatTimeShort(parseTime(due.time))}`;
  return `${dates.weekday(parseIsoDate(due.date))}${time}${due.recurrence === null ? "" : " ↻"}`;
}

/** The field that reads a date as it is typed. */
function Phrase(props: DatePickerProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const input = useFocusOnMount<HTMLInputElement>();
  const [text, setText] = useState("");
  const read = dueFromPhrase(controller.context(), text);
  const due = props.repeats || read?.recurrence === null ? read : null;
  const typed = text.trim() !== "";
  return (
    <div className="phrase">
      <input
        ref={input}
        aria-label={`Type a ${props.label}`}
        placeholder={
          props.repeats
            ? "fri 9am, jan 5, every monday"
            : "fri, jan 5, in 2 weeks"
        }
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && due !== null) {
            event.preventDefault();
            props.onPick({ kind: "due", due });
          }
        }}
      />
      {typed ? (
        <p className="hint" role="status">
          {due === null
            ? "Not a date yet."
            : `${meaning(due, dates)}. Press Enter to set it.`}
        </p>
      ) : null}
    </div>
  );
}

/** Days that are picked most, one press away. */
function NearDays(
  props: DatePickerProps & { readonly today: PlainDate },
): ReactElement {
  const { today, none, onPick } = props;
  const near = [
    ["Today", today],
    ["Tomorrow", addDays(today, 1)],
    ["Next Week", addDays(startOfWeek(today, 1), 7)],
  ] as const;
  return (
    <div className="near-days">
      {near.map(([name, date]) => (
        <button
          key={name}
          type="button"
          className="small"
          onClick={() => {
            onPick({ kind: "day", date: formatIsoDate(date) });
          }}
        >
          {name}
        </button>
      ))}
      {none === null || props.value === null ? null : (
        <button
          type="button"
          className="small"
          onClick={() => {
            onPick({ kind: "none" });
          }}
        >
          {none}
        </button>
      )}
    </div>
  );
}

/** How many days each arrow key goes. */
const STEPS = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowUp", -7],
  ["ArrowDown", 7],
]);

/** A month of days; the arrow keys walk over them. */
function MonthGrid(
  props: DatePickerProps & { readonly today: PlainDate },
): ReactElement {
  const dates = useDates();
  const { today, value, onPick } = props;
  const picked = value === null ? null : parseIsoDate(value.date);
  const [at, setAt] = useState(picked ?? today);
  const grid = useRef<HTMLDivElement>(null);
  const walked = useRef(false);
  useEffect(() => {
    if (walked.current) {
      walked.current = false;
      grid.current?.querySelector<HTMLElement>("button[tabindex='0']")?.focus();
    }
  }, [at]);
  const walk = (event: KeyboardEvent): void => {
    const step = STEPS.get(event.key);
    if (step !== undefined) {
      event.preventDefault();
      walked.current = true;
      setAt(addDays(at, step));
    }
  };
  const turn = (step: -1 | 1): void => {
    setAt(turnPage("month", at, step));
  };
  return (
    <div className="month">
      <div className="month-head">
        <button
          type="button"
          className="icon-button"
          aria-label="Previous Month"
          onClick={() => {
            turn(-1);
          }}
        >
          <Icon name="left" />
        </button>
        <span aria-live="polite">{pageTitle("month", at, dates)}</span>
        <button
          type="button"
          className="icon-button"
          aria-label="Next Month"
          onClick={() => {
            turn(1);
          }}
        >
          <Icon name="right" />
        </button>
      </div>
      <div className="month-days" aria-hidden="true">
        {calendarDates("week", today, dates.weekStart).map((date) => (
          <span key={formatIsoDate(date)}>{weekdayInitials(date)}</span>
        ))}
      </div>
      <div className="month-days" role="group" aria-label="Days" ref={grid}>
        {calendarDates("month", at, dates.weekStart).map((date) => (
          <button
            key={formatIsoDate(date)}
            type="button"
            className={`day${date.month === at.month ? "" : " outside"}${sameDate(date, today) ? " today" : ""}`}
            tabIndex={sameDate(date, at) ? 0 : -1}
            aria-label={`${String(date.day)}, ${dates.full(date)}`}
            onKeyDown={walk}
            aria-pressed={picked !== null && sameDate(date, picked)}
            onClick={() => {
              onPick({ kind: "day", date: formatIsoDate(date) });
            }}
          >
            {String(date.day)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The picker. */
export function DatePicker(props: DatePickerProps): ReactElement {
  const { value, onPick } = props;
  const { state, now } = useController().context();
  const today = localDate(state, now);
  return (
    <div className="date-picker">
      <Phrase {...props} />
      <NearDays {...props} today={today} />
      <MonthGrid {...props} today={today} />
      {props.timed && value !== null ? (
        <div className="time">
          <span aria-hidden="true">Time</span>
          <input
            aria-label="Time"
            type="time"
            value={value.time ?? ""}
            onChange={(event) => {
              // A time half typed reads as none; only the button takes it away.
              if (event.target.value !== "") {
                onPick({ kind: "time", time: event.target.value });
              }
            }}
          />
          {value.time === null ? null : (
            <button
              type="button"
              className="small"
              onClick={() => {
                onPick({ kind: "time", time: null });
              }}
            >
              No Time
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
