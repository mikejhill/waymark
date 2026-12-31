/** @file How a task repeats, picked instead of typed: the usual ways, or one put together (P1). */

import {
  Dates,
  type Frequency,
  type PlainDate,
  type RecurrenceRule,
} from "@waymark/core";
import { useState, type ReactElement } from "react";

import { RepeatRules, RepeatText } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";

/** Repeat field settings. */
interface RepeatFieldProps {
  /** The date there is now, as `YYYY-MM-DD`, or null. */
  readonly date: string | null;
  readonly rule: RecurrenceRule | null;
  readonly today: PlainDate;
  /** Whether a custom repeat waits until it is put together, where a change shuts the field. */
  readonly waits?: boolean;
  readonly onChange: (rule: RecurrenceRule | null) => void;
}

/** What the parts of a rule of one's own need. */
interface CustomProps {
  readonly rule: RecurrenceRule;
  /** The day it starts on. */
  readonly date: string;
  readonly onChange: (rule: RecurrenceRule) => void;
}

/** The longest gap that can be picked. */
const MOST = 999;

/** What a number of something is counted in. */
const UNITS: readonly Frequency[] = ["day", "week", "month", "year"];

/** Every how many days, weeks, months, or years. */
function Every(props: CustomProps): ReactElement {
  const { rule, date, onChange } = props;
  // Hours can only be typed, yet what was typed is shown.
  const units = rule.frequency === "hour" ? ["hour" as const, ...UNITS] : UNITS;
  return (
    <div className="picker-row">
      <span className="picker-name">Every</span>
      <input
        type="number"
        aria-label="Repeat Every"
        min={1}
        max={MOST}
        defaultValue={rule.interval}
        onChange={(event) => {
          const interval = event.target.valueAsNumber;
          if (Number.isInteger(interval) && interval > 0 && interval <= MOST) {
            onChange({ ...rule, interval });
          }
        }}
        onBlur={(event) => {
          // What cannot be is not left standing as if it were set.
          event.target.value = String(rule.interval);
        }}
      />
      <select
        aria-label="Unit"
        value={rule.frequency}
        onChange={(event) => {
          const unit = units.find((each) => each === event.target.value);
          if (unit !== undefined) {
            onChange(RepeatRules.withFrequency(rule, unit, date));
          }
        }}
      >
        {units.map((unit) => (
          <option key={unit} value={unit}>
            {RepeatWays.capital(rule.interval === 1 ? unit : `${unit}s`)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The weekdays a weekly rule falls on; the last one cannot be taken away. */
function OnWeekdays({ rule, onChange }: CustomProps): ReactElement {
  const { weekdays } = rule;
  return (
    <div className="picker-row">
      <span className="picker-name">On</span>
      <div className="weekday-choices" role="group" aria-label="Weekdays">
        {RepeatText.weekdays.map((day) => {
          const on = weekdays.includes(day);
          const rest = weekdays.filter((each) => each !== day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              aria-label={RepeatText.dayName(day)}
              title={RepeatText.dayName(day)}
              onClick={() => {
                const next = on ? rest : [...weekdays, day];
                if (next.length > 0) {
                  onChange({ ...rule, weekdays: next });
                }
              }}
            >
              {RepeatText.dayName(day).charAt(0)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The day of the month a monthly rule falls on. */
function OnMonthDay({ rule, date, onChange }: CustomProps): ReactElement {
  const dates = useDates();
  const near = RepeatRules.monthlyChoices(Dates.parse(date)).map((days) => ({
    ...rule,
    ...days,
  }));
  const at = near.findIndex((each) => RepeatRules.areSame(each, rule));
  // What was typed, such as two days of a month, stays a choice.
  const choices = at === -1 ? [rule, ...near] : near;
  const text = (each: RecurrenceRule): string =>
    RepeatText.of(
      { ...each, interval: 1, until: null, basis: "schedule" },
      dates,
    ).replace("every month on the ", "The ");
  return (
    <div className="picker-row">
      <span className="picker-name">On</span>
      <select
        aria-label="Day of the Month"
        value={String(Math.max(at, 0))}
        onChange={(event) => {
          onChange(choices[Number(event.target.value)] ?? rule);
        }}
      >
        {choices.map((each, index) => (
          <option key={text(each)} value={String(index)}>
            {text(each)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Where the count goes on from, and the last day. */
function Bounds({ rule, date, onChange }: CustomProps): ReactElement {
  return (
    <>
      <div className="picker-row">
        <span className="picker-name">Count</span>
        <select
          aria-label="Repeat From"
          value={rule.basis}
          onChange={(event) => {
            const done = event.target.value === "completion";
            onChange({ ...rule, basis: done ? "completion" : "schedule" });
          }}
        >
          <option value="schedule">The Scheduled Date</option>
          <option value="completion">The Day It Is Completed</option>
        </select>
      </div>
      <div className="picker-row">
        <span className="picker-name">Until</span>
        <input
          type="date"
          aria-label="Repeat Until"
          min={date}
          defaultValue={rule.until ?? ""}
          onChange={(event) => {
            const until = event.target.value;
            // A year half typed is long ago; the end is kept until it makes sense.
            if (until === "" || RepeatRules.mayEndOn(until, date)) {
              onChange({ ...rule, until: until === "" ? null : until });
            }
          }}
          onBlur={(event) => {
            event.target.value = rule.until ?? "";
          }}
        />
      </div>
    </>
  );
}

/** A rule put together from its parts. */
function Custom(props: CustomProps): ReactElement {
  const { frequency } = props.rule;
  return (
    <div className="custom-repeat" role="group" aria-label="Custom Repeat">
      <Every {...props} />
      {frequency === "week" ? <OnWeekdays {...props} /> : null}
      {frequency === "month" ? <OnMonthDay {...props} /> : null}
      <Bounds {...props} />
    </div>
  );
}

/** The list of the usual ways, with Custom last. */
function RepeatSelect(props: {
  readonly rule: RecurrenceRule | null;
  readonly usual: readonly RecurrenceRule[];
  readonly value: string;
  readonly onChoose: (value: string) => void;
}): ReactElement {
  const dates = useDates();
  return (
    <div className="picker-row">
      <span className="picker-name">Repeat</span>
      <select
        aria-label="Repeat"
        data-active={props.rule !== null}
        value={props.value}
        onChange={(event) => {
          props.onChoose(event.target.value);
        }}
      >
        <option value="">Does Not Repeat</option>
        {props.usual.map((each, index) => (
          <option key={each.frequency + String(index)} value={String(index)}>
            {RepeatWays.capital(RepeatText.of(each, dates))}
          </option>
        ))}
        <option value="custom">Custom</option>
      </select>
    </div>
  );
}

/** The ways to repeat that a list offers. */
class RepeatWays {
  /** The first letter as a capital, for a choice in a list. */
  static capital(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** Which way of the list a rule is: "" for none, and "custom" for one that is not in it. */
  static of(
    rule: RecurrenceRule | null,
    usual: readonly RecurrenceRule[],
  ): string {
    if (rule === null) {
      return "";
    }
    const at = usual.findIndex((each) => RepeatRules.areSame(each, rule));
    return at === -1 ? "custom" : String(at);
  }
}

/** How often a task repeats: a usual way, or one put together here. */
export function RepeatField(props: RepeatFieldProps): ReactElement {
  const controller = useController();
  const [draft, setDraft] = useState<RecurrenceRule | null>(null);
  const [asked, setAsked] = useState(false);
  const rule = draft ?? props.rule;
  const date = props.date ?? Dates.format(props.today);
  const usual = RepeatRules.usual(date);
  const way = rule !== null && asked ? "custom" : RepeatWays.of(rule, usual);
  const save = props.waits === true ? setDraft : props.onChange;
  const choose = (value: string): void => {
    setAsked(value === "custom");
    if (value === "custom") {
      // A repeat it has already only opens; for several tasks it is the start of what they get.
      if (rule === null || props.waits === true) {
        save(rule ?? RepeatRules.withFrequency(null, "week", date));
      }
      return;
    }
    setDraft(null);
    props.onChange(value === "" ? null : (usual[Number(value)] ?? null));
  };
  return (
    <>
      <RepeatSelect rule={rule} usual={usual} value={way} onChoose={choose} />
      {rule !== null && way === "custom" ? (
        <Custom
          rule={RepeatText.spelledOut(rule)}
          date={date}
          onChange={(next) => {
            if (RepeatRules.everFalls(next, date)) {
              save(next);
            } else {
              controller.notify("The end date is before the first date.");
            }
          }}
        />
      ) : null}
      {draft === null ? null : (
        <button
          type="button"
          className="small"
          onClick={() => {
            props.onChange(draft);
          }}
        >
          Set Repeat
        </button>
      )}
    </>
  );
}
