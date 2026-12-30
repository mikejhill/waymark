/** @file Where a repeating task goes next, when it is completed or when a date is skipped. */

import {
  Dates,
  DateText,
  Recurrence,
  TimeOfDay,
  type Due,
  ValidationError,
  type RecurrenceRule,
} from "@waymark/core";

import { MAX_DUE_TEXT } from "./schemas.ts";

/** The moment a repeating task moves on from. */
type From = Parameters<Recurrence["advance"]>[2];

/** Works out the dates of repeating tasks. */
export class Occurrences {
  /** The due after a repeating one, or null when the rule has ended. */
  static after(due: Due, rule: RecurrenceRule, from: From): Due | null {
    const next = new Recurrence(rule).advance(
      Dates.parse(due.date),
      due.time === null ? null : TimeOfDay.parse(due.time),
      from,
    );
    if (next === null) {
      return null;
    }
    const recurrence = { ...rule, anchor: next.anchor };
    const nextDue: Due = {
      date: Dates.format(next.date),
      time: next.time === null ? null : TimeOfDay.format(next.time),
      recurrence,
      text: "",
    };
    const text = DateText.recurrence(recurrence, nextDue);
    return { ...nextDue, text: text.length > MAX_DUE_TEXT ? "" : text };
  }

  /**
   * The due of a repeating task once its date is passed over, without completing it. One that was
   * missed goes to the first date from today on, so that today's is not skipped as well. One that
   * lies ahead goes on from there, and never back.
   * @returns Null when it does not repeat, or not again.
   */
  static skipping(due: Due, { today, at, zone }: From): Due | null {
    const rule = due.recurrence;
    if (rule === null) {
      return null;
    }
    const date = Dates.parse(due.date);
    const isAhead = Dates.compare(date, today) > 0;
    const isMissed =
      rule.basis === "schedule" &&
      rule.frequency !== "hour" &&
      Dates.compare(date, today) < 0;
    const time = due.time === null ? 0 : TimeOfDay.parse(due.time);
    try {
      return Occurrences.after(due, rule, {
        today: isMissed ? Dates.addDays(today, -1) : isAhead ? date : today,
        at:
          rule.basis === "completion"
            ? Math.max(at, zone.instant(date, time))
            : at,
        zone,
      });
    } catch (error: unknown) {
      // Past the last year there is, no date comes next.
      if (error instanceof ValidationError) {
        return null;
      }
      throw error;
    }
  }
}
