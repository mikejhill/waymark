/** @file Picking a date: type it, press a near day, or find it on a month; then its time, its length, and how it repeats (P1). */

import {
  Dates,
  TimeOfDay,
  type Due,
  type PlainDate,
  type RecurrenceRule,
} from "@waymark/core";
import { ReadingContexts } from "@waymark/sync";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  CalendarPages,
  DayNames,
  FieldActions,
  FieldChoices,
  PastDays,
  type DateChange,
  type DateText,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { useFocusForKeys } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { RepeatField } from "./RepeatField.tsx";

/** Date picker settings. */
export interface DatePickerProps {
  /** What the date is for: "Deadline". */
  readonly label: string;
  /** The date and time there is now. */
  readonly value: {
    readonly date: string;
    readonly time: string | null;
    readonly recurrence?: RecurrenceRule | null;
  } | null;
  /** Whether a time can be set. */
  readonly timed: boolean;
  /** Whether it can repeat. */
  readonly repeats: boolean;
  /** The button that takes the date away, or null where there must be one. */
  readonly none: string | null;
  /** Whether every change shuts the picker, so a custom repeat is put together first. */
  readonly atOnce?: boolean;
  /** How long it takes, in minutes, where that can be said. */
  readonly length?: {
    readonly minutes: number | null;
    readonly onChange: (minutes: number | null) => void;
  };
  /** For a day that has been, up to today; `due` is when it was planned, if anything was. */
  readonly past?: { readonly due: string | null };
  readonly onPick: (change: DateChange) => void;
  /** Shuts the picker, where picking a day leaves it open for the rest. */
  readonly onDone?: () => void;
}

/** Says what a typed date means. */
class TypedDate {
  /** What a typed date means: "Fri, Dec 18, 9am ↻". */
  static meaning(due: Due, dates: DateText): string {
    const time =
      due.time === null
        ? ""
        : `, ${TimeOfDay.formatShort(TimeOfDay.parse(due.time))}`;
    return `${dates.weekday(Dates.parse(due.date))}${time}${due.recurrence === null ? "" : " ↻"}`;
  }
}

/** The field that reads a date as it is typed. */
function Phrase(props: DatePickerProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const input = useFocusForKeys<HTMLInputElement>();
  const [text, setText] = useState("");
  const read = new FieldActions(controller.context()).dueFromPhrase(text);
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
            : `${TypedDate.meaning(due, dates)}. Press Enter to set it.`}
        </p>
      ) : null}
    </div>
  );
}

/** Days that have been that are picked most. */
class NearPast {
  /** Yesterday and the day before it, then the day it was planned for, or one more when that is no other day. */
  static days(
    today: PlainDate,
    due: string | null,
  ): readonly (readonly [string, PlainDate])[] {
    const earlier = Dates.addDays(today, -3);
    const planned = due === null ? null : Dates.parse(due);
    return [
      ["Yesterday", Dates.addDays(today, -1)],
      ["2 Days Ago", Dates.addDays(today, -2)],
      planned !== null && Dates.compare(planned, earlier) <= 0
        ? ["When Due", planned]
        : ["3 Days Ago", earlier],
    ];
  }
}

/** The field that reads a day that has been. */
function PastPhrase(props: DatePickerProps): ReactElement {
  const controller = useController();
  const dates = useDates();
  const input = useFocusForKeys<HTMLInputElement>();
  const [text, setText] = useState("");
  const day = new PastDays(controller.context()).read(text);
  return (
    <div className="phrase">
      <input
        ref={input}
        aria-label={`Type a ${props.label}`}
        placeholder="yesterday, 3 days ago, last friday"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && day !== null) {
            event.preventDefault();
            props.onPick({ kind: "day", date: Dates.format(day) });
          }
        }}
      />
      {text.trim() === "" ? null : (
        <p className="hint" role="status">
          {day === null
            ? "Not a day up to today yet."
            : `${dates.weekday(day)}. Press Enter to complete.`}
        </p>
      )}
    </div>
  );
}

/** Days that are picked most, one press away. */
function NearDays(
  props: DatePickerProps & { readonly today: PlainDate },
): ReactElement {
  const { weekStart } = useDates();
  const { today, none, past, onPick } = props;
  const near =
    past === undefined
      ? ([
          ["Today", today],
          ["Tomorrow", Dates.addDays(today, 1)],
          ["Next Week", Dates.addDays(Dates.startOfWeek(today, weekStart), 7)],
        ] as const)
      : NearPast.days(today, past.due);
  return (
    <div className="near-days">
      {near.map(([name, date]) => (
        <button
          key={name}
          type="button"
          className="small"
          onClick={() => {
            onPick({ kind: "day", date: Dates.format(date) });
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
  const { today, value, past, onPick } = props;
  const isToCome = (date: PlainDate): boolean =>
    past !== undefined && Dates.compare(date, today) > 0;
  const picked = value === null ? null : Dates.parse(value.date);
  const [at, setAt] = useState(picked ?? today);
  // Another day that is picked beside the month, such as Today, is shown in it.
  const [shown, setShown] = useState(value?.date);
  if (value?.date !== shown) {
    setShown(value?.date);
    setAt(picked ?? today);
  }
  const grid = useRef<HTMLDivElement>(null);
  const walked = useRef(false);
  useEffect(() => {
    if (walked.current) {
      walked.current = false;
      grid.current?.querySelector<HTMLElement>("button[tabindex='0']")?.focus();
    }
  }, [at]);
  const go = (date: PlainDate): void => {
    setAt(isToCome(date) ? today : date);
  };
  const walk = (event: KeyboardEvent): void => {
    const step = STEPS.get(event.key);
    if (step !== undefined) {
      event.preventDefault();
      const next = Dates.addDays(at, step);
      if (!isToCome(next)) {
        walked.current = true;
        setAt(next);
      }
    }
  };
  const turn = (step: -1 | 1): void => {
    go(CalendarPages.turn("month", at, step));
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
        <span aria-live="polite">
          {CalendarPages.title("month", at, dates)}
        </span>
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
        {CalendarPages.dates("week", today, dates.weekStart).map((date) => (
          <span key={Dates.format(date)}>{DayNames.weekdayInitials(date)}</span>
        ))}
      </div>
      <div className="month-days" role="group" aria-label="Days" ref={grid}>
        {CalendarPages.dates("month", at, dates.weekStart).map((date) => (
          <button
            key={Dates.format(date)}
            type="button"
            disabled={isToCome(date)}
            className={`day${date.month === at.month ? "" : " outside"}${Dates.isSame(date, today) ? " today" : ""}`}
            tabIndex={Dates.isSame(date, at) ? 0 : -1}
            aria-label={`${String(date.day)}, ${dates.full(date)}`}
            onKeyDown={walk}
            aria-pressed={picked !== null && Dates.isSame(date, picked)}
            onClick={() => {
              onPick({ kind: "day", date: Dates.format(date) });
            }}
          >
            {String(date.day)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The time of day. */
function TimeRow(props: {
  readonly time: string | null;
  readonly onPick: (change: DateChange) => void;
}): ReactElement {
  const { time, onPick } = props;
  return (
    <div className="picker-row">
      <span className="picker-name">Time</span>
      <input
        aria-label="Time"
        type="time"
        value={time ?? ""}
        onChange={(event) => {
          // A time half typed reads as none; only the button takes it away.
          if (event.target.value !== "") {
            onPick({ kind: "time", time: event.target.value });
          }
        }}
      />
      {time === null ? null : (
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
  );
}

/** How long it takes from that time on. */
function LengthRow({
  minutes,
  onChange,
}: NonNullable<DatePickerProps["length"]>): ReactElement {
  const lengths = [
    ...new Set([
      ...FieldChoices.durations,
      ...(minutes === null ? [] : [minutes]),
    ]),
  ].sort((a, b) => a - b);
  return (
    <div className="picker-row">
      <span className="picker-name">Duration</span>
      <select
        aria-label="Duration"
        value={minutes === null ? "" : String(minutes)}
        onChange={(event) => {
          const { value } = event.target;
          onChange(value === "" ? null : Number(value));
        }}
      >
        <option value="">None</option>
        {lengths.map((each) => (
          <option key={each} value={String(each)}>
            {FieldChoices.lengthText(each)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The time and the length of a task on a day. A length counts from a time, so it is asked for once there is one. */
function WhenRows(props: DatePickerProps): ReactElement {
  const { value, length, onPick } = props;
  const time = value?.time ?? null;
  return (
    <>
      {value === null ? null : <TimeRow time={time} onPick={onPick} />}
      {length === undefined ||
      (time === null && length.minutes === null) ? null : (
        <LengthRow {...length} />
      )}
    </>
  );
}

/** What there is to say about a day once it is picked: when, for how long, and how often. */
function Rest(
  props: DatePickerProps & { readonly today: PlainDate },
): ReactElement {
  const { value, today, onPick } = props;
  return (
    <div className="picker-rows">
      {props.timed ? <WhenRows {...props} /> : null}
      {props.repeats ? (
        <RepeatField
          date={value?.date ?? null}
          rule={value?.recurrence ?? null}
          today={today}
          waits={props.atOnce === true}
          onChange={(rule) => {
            onPick({ kind: "repeat", rule, today });
          }}
        />
      ) : null}
    </div>
  );
}

/** What a date can be set to: usual days, a month to choose from, a time, and a repeat. */
export function DatePicker(props: DatePickerProps): ReactElement {
  const { state, now } = useController().context();
  const today = new ReadingContexts(state).localDate(now);
  return (
    <div className="date-picker">
      {props.past === undefined ? (
        <Phrase {...props} />
      ) : (
        <PastPhrase {...props} />
      )}
      <NearDays {...props} today={today} />
      <MonthGrid {...props} today={today} />
      {props.timed || props.repeats ? <Rest {...props} today={today} /> : null}
      {props.onDone === undefined ? null : (
        <button type="button" className="small" onClick={props.onDone}>
          Done
        </button>
      )}
    </div>
  );
}
