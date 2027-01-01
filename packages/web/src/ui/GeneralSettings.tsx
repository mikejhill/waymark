/** @file General settings: how dates are written, the time zone, where the app opens, swipes, and signing out. */

import {
  DatePattern,
  MAX_DATE_PATTERN,
  type DatePatternProblem,
  type PlainDate,
} from "@waymark/core";
import { AccountSettings, type WorkspaceState } from "@waymark/sync";
import { useId, useMemo, useState, type ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { SignOutFrom } from "../sync/index.ts";
import {
  DateFormats,
  NotificationChanges,
  Places,
  Preferences,
  Routes,
  SettingActions,
  type DateFormat,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DeviceTime } from "./device-time.ts";

/** The day that shows what a format looks like. */
const EXAMPLE: PlainDate = { year: 2026, month: 12, day: 17 };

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
    new AccountSettings(props.state).dateFormat() ?? DateFormats.regional;
  const change = (value: DateFormat): void => {
    controller.run(
      new SettingActions(controller.context()).setDateFormat(value),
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
            change(named ?? DateFormats.textIn(format).pattern);
          }}
        >
          {AccountSettings.namedDateFormats.map((name) => (
            <option key={name} value={name}>
              {DateFormats.textIn(name).weekday(EXAMPLE)}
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
        Dates you type are read the same way: 3/4 is March 4, or 3 April with
        the day first.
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
  const device = DeviceTime.zone();
  const zones = useMemo(
    () =>
      [
        ...new Set([...Intl.supportedValuesOf("timeZone"), device, zone]),
      ].sort(),
    [device, zone],
  );
  const change = (next: string): void => {
    controller.run(
      new NotificationChanges(controller.context()).setTimeZone(next),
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
  const home = new Preferences(state).homeView();
  const places = new Places(state).all().map((place) => ({
    hash: Routes.hashOf(place.ref),
    label: place.label,
  }));
  return (
    <label className="field">
      <span>Home View</span>
      <select
        value={home}
        onChange={(event) => {
          controller.run(
            new SettingActions(controller.context()).setHomeView(
              event.target.value,
            ),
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
  const chosen = new Preferences(props.state).swipes();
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
            new SettingActions(controller.context()).set(
              id,
              event.target.value,
            ),
            "Changed what a swipe does",
          );
        }}
      >
        {Preferences.swipeActions.map((action) => (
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

/** Whether Today suggests what to focus on, and what the focus is, to judge by. */
function FocusChoice(props: { readonly state: WorkspaceState }): ReactElement {
  const controller = useController();
  const hint = useId();
  return (
    <>
      <div className="field">
        <span>Today</span>
        <label className="toggle">
          <input
            type="checkbox"
            aria-describedby={hint}
            checked={new Preferences(props.state).suggestsFocus()}
            onChange={(event) => {
              controller.run(
                new SettingActions(controller.context()).set(
                  "focusOffer",
                  event.target.checked ? "on" : "off",
                ),
                "Changed what Today suggests",
              );
            }}
          />
          Suggest Tasks to Focus On
        </label>
      </div>
      <p id={hint} className="hint">
        The focus is a short list at the top of Today: what you mean to finish
        first. You fill it yourself, with F on a task, a swipe, or its menu, and
        it is empty again tomorrow. With this on, Today also names up to three
        tasks for it when it is empty, by deadline and priority.
      </p>
    </>
  );
}

/** The settings of the account and of how dates and pages show. */
export function GeneralSettings(props: {
  readonly state: WorkspaceState;
  readonly onSignOut: (from: SignOutFrom) => void;
}): ReactElement {
  const { user } = useController();
  const { state } = props;
  return (
    <>
      <DateFormatChoice state={state} />
      <TimeZoneChoice state={state} />
      <HomeChoice state={state} />
      <SwipeChoice state={state} />
      <FocusChoice state={state} />
      <div className="field">
        <span>Account</span>
        <p className="sign-out">
          Signed in as {user.name}
          {AppAddress.inHomeAssistant ? (
            " through Home Assistant"
          ) : (
            <button
              type="button"
              className="small"
              onClick={() => {
                props.onSignOut("here");
              }}
            >
              Sign Out
            </button>
          )}
        </p>
      </div>
      <p className="hint">Waymark {import.meta.env.APP_VERSION}</p>
    </>
  );
}
