/** @file When reminders go off, as other apps write it. */

import { type Reminder } from "@waymark/core";

import { type ReadReminders } from "./when.ts";

/** Reads when reminders go off. */
export class ReminderReader {
  static readonly #maxReminderMinutes = 525_600;
  /** How many reminders a task can have. */
  static readonly #maxReminders = 20;
  /** A length of time such as `-P1DT2H`, with a group for its sign and for each unit. */
  static readonly #length =
    /^(?:TRIGGER:)?([+-]?)P(?:(\d{1,3})W)?(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,6})M)?(?:(\d{1,8})S)?)?$/i;
  /** The minutes in each unit of a length of time. */
  static readonly #units = [10_080, 1440, 60, 1, 1 / 60];

  /** Read reminders such as `TRIGGER:-PT30M` or `-P1DT2H`. Those after the due time stay as text. */
  static read(texts: readonly string[]): ReadReminders {
    const reminders = new Map<number, Reminder>();
    const unread: string[] = [];
    for (const text of new Set(texts)) {
      const minutes = ReminderReader.#minutesBefore(text);
      if (minutes === null || reminders.size === ReminderReader.#maxReminders) {
        unread.push(text);
      } else {
        reminders.set(minutes, { kind: "before", minutes });
      }
    }
    return {
      reminders: [...reminders.values()],
      unread: unread.length === 0 ? "" : `Reminders: ${unread.join(", ")}`,
    };
  }

  /** The minutes before something is due that a reminder stands for, or null when it is after. */
  static #minutesBefore(text: string): number | null {
    const match = ReminderReader.#length.exec(text);
    if (match === null) {
      return null;
    }
    const [, sign, ...counts] = match;
    const minutes = ReminderReader.#units.reduce(
      (sum, unit, index) => sum + Number(counts[index] ?? 0) * unit,
      0,
    );
    const usable = sign === "-" || minutes === 0;
    return usable &&
      Number.isInteger(minutes) &&
      minutes <= ReminderReader.#maxReminderMinutes
      ? minutes
      : null;
  }
}
