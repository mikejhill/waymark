/** @file Account settings with their defaults. */

import {
  DatePattern,
  TimeZone,
  type ProgressPlan,
  type Weekday,
} from "@waymark/core";
import { z } from "zod/mini";

import { Schemas } from "./schemas.ts";
import type { WorkspaceState } from "./state.ts";

/** A way to write dates that has a name. */
export type NamedDateFormat = (typeof AccountSettings.namedDateFormats)[number];

/** A person's plan, and whether they want to see progress at all. */
export interface ProgressSetting extends ProgressPlan {
  readonly on: boolean;
}

/** Reads an account's settings, with their defaults. */
export class AccountSettings {
  /** Minutes before the due time when the automatic reminder goes off, unless changed. */
  static readonly #defaultAutoReminder = 30;
  /** The `autoReminder` value that turns automatic reminders off. */
  static readonly noAutoReminder = "off";
  /** The ways to write dates that have a name; any other is a pattern the account spelled out. */
  static readonly namedDateFormats = [
    "month-first",
    "day-first",
    "iso",
  ] as const;
  static readonly #utc = new TimeZone("UTC");
  /** Zones by name. Making one is slow, and lists ask for theirs once a row. */
  static readonly #zones = new Map<string, TimeZone>();
  /** More than there are, so only a caller making names up reaches it. */
  static readonly #maxZones = 1000;
  static readonly #goalCount = z.int().check(z.gte(0), z.lte(999));
  /** What the `progress` setting holds, as JSON. */
  static readonly #progressSchema = z.object({
    on: z.boolean(),
    goals: z
      .array(
        z.object({
          from: Schemas.isoDate,
          daily: AccountSettings.#goalCount,
          weekly: AccountSettings.#goalCount,
        }),
      )
      .check(z.minLength(1)),
    daysOff: z.array(
      z.pipe(
        z.int().check(z.gte(0), z.lte(6)),
        z.transform(
          (value) =>
            // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- checked to be from 0 to 6 above
            value as Weekday,
        ),
      ),
    ),
    breaks: z.array(
      z.object({ from: Schemas.isoDate, to: z.nullable(Schemas.isoDate) }),
    ),
  });

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Minutes before the due time for the automatic reminder, or null when it is off. */
  autoReminder(): number | null {
    const value = this.#valueOf("autoReminder");
    if (value === AccountSettings.noAutoReminder) {
      return null;
    }
    return value !== undefined && /^\d{1,6}$/.test(value)
      ? Number(value)
      : AccountSettings.#defaultAutoReminder;
  }

  /** Where reminders are emailed, or null when email is off. */
  email(): string | null {
    const value = this.#valueOf("email") ?? "";
    return value === "" ? null : value;
  }

  /** The `HH:MM` time of the daily plan, or null when it is off. */
  dailyPlan(): string | null {
    const value = this.#valueOf("dailyPlan") ?? "";
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
  }

  /** The kinds of news the user does not want to be told. */
  mutedNews(): ReadonlySet<string> {
    return new Set((this.#valueOf("mutedNews") ?? "").split(","));
  }

  /** The format an account chose for its dates, or null when it chose none that can be used. */
  dateFormat(): NamedDateFormat | DatePattern | null {
    const value = this.#valueOf("dateFormat") ?? "";
    return (
      DatePattern.parse(this.#valueOf("datePattern") ?? "") ??
      AccountSettings.namedDateFormats.find((name) => name === value) ??
      null
    );
  }

  /** How a typed `3/4` is read: 3 April once the account writes the day first. */
  dateOrder(): "mdy" | "dmy" {
    const format = this.dateFormat();
    const dayFirst =
      format instanceof DatePattern
        ? format.dayBeforeMonth
        : format === "day-first";
    return dayFirst ? "dmy" : "mdy";
  }

  /** The day an account's weeks start on: Sunday where it writes the month first, as its calendar does. */
  weekStart(): Weekday {
    const format = this.dateFormat() ?? "month-first";
    const monthFirst =
      format instanceof DatePattern
        ? format.startsWithMonth
        : format === "month-first";
    return monthFirst ? 0 : 1;
  }

  /** The account's time zone name, or null when it was never set. */
  timeZoneName(): string | null {
    return this.#valueOf("timeZone") ?? null;
  }

  /** The account's time zone; UTC when it was never set or is unknown here. */
  timeZone(): TimeZone {
    const name = this.timeZoneName();
    if (name === null) {
      return AccountSettings.#utc;
    }
    const known = AccountSettings.#zones.get(name);
    if (known !== undefined) {
      return known;
    }
    try {
      const zone = new TimeZone(name);
      if (AccountSettings.#zones.size >= AccountSettings.#maxZones) {
        AccountSettings.#zones.clear();
      }
      AccountSettings.#zones.set(name, zone);
      return zone;
    } catch {
      return AccountSettings.#utc;
    }
  }

  /** The stored plan, or null when progress was never turned on or the value is unreadable. */
  progress(): ProgressSetting | null {
    try {
      const value: unknown = JSON.parse(this.#valueOf("progress") ?? "null");
      return AccountSettings.#progressSchema.safeParse(value).data ?? null;
    } catch {
      return null;
    }
  }

  /** A setting's value, or undefined when it was never set. */
  #valueOf(
    id:
      | "timeZone"
      | "autoReminder"
      | "email"
      | "dailyPlan"
      | "mutedNews"
      | "progress"
      | "dateFormat"
      | "datePattern",
  ): string | undefined {
    const setting = this.#state.setting.get(id);
    return setting?.deletedAt === null ? setting.value : undefined;
  }
}
