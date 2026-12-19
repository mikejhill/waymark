/** @file General settings: how dates are written, the time zone, where the app opens, and signing out. */

import { useMemo, type ReactElement } from "react";

import { plainDate } from "@waymark/core";
import { timeZoneOf, type WorkspaceState } from "@waymark/sync";

import {
  chosenFormat,
  dateTextIn,
  homeView,
  placesOf,
  REGIONAL_FORMAT,
  hashOf,
  setHomeView,
  setSetting,
  setTimeZone,
  type DateFormat,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { deviceTimeZone } from "./time-zone.js";
import { VERSION } from "./version.js";

/** Formats to choose from, each shown by what it does to the same day. */
const FORMATS: readonly (readonly [DateFormat, string])[] = [
  ["month-first", "Month First"],
  ["day-first", "Day First"],
  ["iso", "ISO 8601"],
];

const EXAMPLE = plainDate(2026, 12, 17);

/** How dates are written, and read when they are typed as numbers. */
function DateFormatChoice(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  return (
    <>
      <label className="field">
        <span>Date Format</span>
        <select
          value={chosenFormat(props.state) ?? REGIONAL_FORMAT}
          onChange={(event) => {
            controller.run(
              setSetting(
                controller.context(),
                "dateFormat",
                event.target.value,
              ),
              "Changed the date format",
            );
          }}
        >
          {FORMATS.map(([format, name]) => (
            <option key={format} value={format}>
              {dateTextIn(format).weekday(EXAMPLE)} ({name})
            </option>
          ))}
        </select>
      </label>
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
  const zone = timeZoneOf(props.state).name;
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
