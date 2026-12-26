/** @file General settings: how dates are written, the time zone, where the app opens, swipes, and signing out. */

import {
  DatePattern,
  MAX_DATE_PATTERN,
  Dates,
  type DatePatternProblem,
} from "@waymark/core";
import { AccountSettings, type WorkspaceState } from "@waymark/sync";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  dateTextIn,
  homeView,
  placesOf,
  REGIONAL_FORMAT,
  hashOf,
  setHomeView,
  setDateFormat,
  setSetting,
  SWIPE_ACTIONS,
  swipeActionsOf,
  setTimeZone,
  type DateFormat,
} from "../workspace/index.ts";
import { useController } from "./controller.ts";
import { deviceTimeZone } from "./time-zone.ts";
import { VERSION } from "./version.ts";

const EXAMPLE = Dates.of(2026, 12, 17);

/** The choice that stands for a pattern of one's own. */
const CUSTOM = "custom";

/** What to do about a pattern that cannot be used. */
const PROBLEMS: Readonly<Record<DatePatternProblem, string>> = {
  malformed:
    "Use only the codes below, with a sign or a space between numbers, and close each quote.",
  incomplete: "Add both a day and a month, such as d and mmm.",
  unreadable:
    "Put the year last, or start with yyyy and then the month, so that typed dates are not misread.",
};

/** A pattern of one's own, saved once it is done, with what it makes of a day. */
function DatePatternField(props: {
  readonly pattern: DatePattern;
  readonly onChange: (pattern: DatePattern) => void;
}): ReactElement {
  const { pattern, onChange } = props;
  const [text, setText] = useState(pattern.text);
  const hint = useId();
  const read = DatePattern.parse(text);
  const problem = DatePattern.problemWith(text);
  const save = (): void => {
    if (read !== null && read.text !== pattern.text) {
      onChange(read);
    }
  };
  return (
    <>
      <label className="field">
        <span>Your Format</span>
        <input
          value={text}
          maxLength={MAX_DATE_PATTERN}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={read === null}
          aria-describedby={hint}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              save();
            }
          }}
        />
      </label>
      <p role="status" className={problem === null ? "hint" : "error"}>
        {problem === null
          ? `Looks like ${read?.write(EXAMPLE) ?? ""}.`
          : PROBLEMS[problem]}
      </p>
      <p id={hint} className="hint">
        Use yyyy or yy for the year; m, mm, mmm (Dec), or mmmm (December) for
        the month; d or dd for the day; and ddd (Thurs) or dddd (Thursday) for
        the weekday. Put words in &apos;single quotes&apos;.
      </p>
    </>
  );
}

/** How dates are written, and read when they are typed as numbers. */
function DateFormatChoice(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const format =
    new AccountSettings(props.state).dateFormat() ?? REGIONAL_FORMAT;
  const change = (value: DateFormat): void => {
    controller.run(
      setDateFormat(controller.context(), value),
      "Changed the date format",
    );
  };
  return (
    <>
      <label className="field">
        <span>Date Format</span>
        <select
          value={format instanceof DatePattern ? CUSTOM : format}
          onChange={(event) => {
            const named = AccountSettings.namedDateFormats.find(
              (name) => name === event.target.value,
            );
            // One's own starts as what was chosen before.
            change(named ?? dateTextIn(format).pattern);
          }}
        >
          {AccountSettings.namedDateFormats.map((name) => (
            <option key={name} value={name}>
              {dateTextIn(name).weekday(EXAMPLE)}
            </option>
          ))}
          <option value={CUSTOM}>Custom</option>
        </select>
      </label>
      {format instanceof DatePattern ? (
        <DatePatternField
          key={format.text}
          pattern={format}
          onChange={change}
        />
      ) : null}
      <p className="hint">
        Typed dates follow it too: 3/4 is March 4, or 3 April with the day
        first.
      </p>
    </>
  );
}

/** The time zone reminders and days go by. */
function TimeZoneChoice(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const zone = new AccountSettings(props.state).timeZone().name;
  const device = deviceTimeZone();
  const zones = useMemo(
    () =>
      [
        ...new Set([...Intl.supportedValuesOf("timeZone"), device, zone]),
      ].sort(),
    [device, zone],
  );
  const change = (next: string): void => {
    controller.run(
      setTimeZone(controller.context(), next),
      "Changed the time zone",
    );
  };
  return (
    <>
      <label className="field">
        <span>Time Zone</span>
        <select
          value={zone}
          onChange={(event) => {
            change(event.target.value);
          }}
        >
          {zones.map((name) => (
            <option key={name} value={name}>
              {name.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      {zone === device ? null : (
        <button
          type="button"
          className="small"
          onClick={() => {
            change(device);
          }}
        >
          Use {device}
        </button>
      )}
    </>
  );
}

/** The view the app opens to. */
function HomeChoice(props: { readonly state: WorkspaceState }): ReactElement {
  const controller = useController();
  const { state } = props;
  const home = homeView(state);
  const places = placesOf(state).map((place) => ({
    hash: hashOf(place.ref),
    label: place.label,
  }));
  return (
    <label className="field">
      <span>Open To</span>
      <select
        value={home}
        onChange={(event) => {
          controller.run(
            setHomeView(controller.context(), event.target.value),
            "Changed the home view",
          );
        }}
      >
        {places.some(({ hash }) => hash === home) ? null : (
          <option value={home}>Another View</option>
        )}
        {places.map(({ hash, label }) => (
          <option key={hash} value={hash}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** What a swipe across a task does on a touchscreen, each way. */
function SwipeChoice(props: { readonly state: WorkspaceState }): ReactElement {
  const controller = useController();
  const chosen = swipeActionsOf(props.state);
  const choice = (
    id: "swipeRight" | "swipeLeft",
    label: string,
    value: string,
  ): ReactElement => (
    <label className="field">
      <span>{label}</span>
      <select
        value={value}
        onChange={(event) => {
          controller.run(
            setSetting(controller.context(), id, event.target.value),
            "Changed what a swipe does",
          );
        }}
      >
        {SWIPE_ACTIONS.map((action) => (
          <option key={action.value} value={action.value}>
            {action.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      {choice("swipeRight", "Swipe Right", chosen.right)}
      {choice("swipeLeft", "Swipe Left", chosen.left)}
      <p className="hint">
        What a swipe across a task does on a touchscreen. Press and hold a task
        to select it.
      </p>
    </>
  );
}

/** General settings. */
export function GeneralSettings(props: {
  readonly state: WorkspaceState;
  readonly onSignOut: () => void;
}): ReactElement {
  const { user } = useController();
  const { state } = props;
  return (
    <>
      <DateFormatChoice state={state} />
      <TimeZoneChoice state={state} />
      <HomeChoice state={state} />
      <SwipeChoice state={state} />
      <div className="field">
        <span>Account</span>
        <p className="sign-out">
          Signed in as {user.name}
          <button type="button" className="small" onClick={props.onSignOut}>
            Sign Out
          </button>
        </p>
      </div>
      <p className="hint">Waymark {VERSION}</p>
    </>
  );
}
