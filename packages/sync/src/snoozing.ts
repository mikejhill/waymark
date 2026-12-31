/** @file When a snoozed reminder comes back. */

import { Dates, TaskLineParser, TimeOfDay, type TimeZone } from "@waymark/core";

import { ReadingContexts } from "./actions/index.ts";
import { AccountSettings } from "./settings.ts";
import type { WorkspaceState } from "./state.ts";

/** Reads how long someone wants to be left alone. */
export class Snoozing {
  static readonly #msPerMinute = 60_000;

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /**
   * When a snooze phrase ends: `10m` and `2h` count from now, and `tomorrow 9am` is a date and
   * time, all in the same words as a reminder in the task line.
   * @returns The moment, or null when the phrase is not a time to come.
   */
  until(now: Date, phrase: string): Date | null {
    const draft = TaskLineParser.parse(
      `!${phrase.trim()}`,
      new ReadingContexts(this.#state).forLine(now),
    );
    const [reminder] = draft.reminders;
    if (reminder === undefined || draft.title !== "") {
      return null;
    }
    const until =
      reminder.kind === "before"
        ? now.getTime() + reminder.minutes * Snoozing.#msPerMinute
        : Snoozing.#instantOf(
            reminder.due.date,
            reminder.due.time,
            new AccountSettings(this.#state).timeZone(),
          );
    return until > now.getTime() ? new Date(until) : null;
  }

  /** The instant of a date and time in a zone. */
  static #instantOf(date: string, time: string | null, zone: TimeZone): number {
    return zone.instant(Dates.parse(date), TimeOfDay.parse(time ?? "00:00"));
  }
}
