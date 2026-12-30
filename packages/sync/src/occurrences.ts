/** @file Where a repeating task goes next, when it is completed or when a date is skipped. */

import {
  Dates,
  DateText,
  Recurrence,
  TimeOfDay,
  type Due,
  type RecurrenceRule,
  type Task,
} from "@waymark/core";

import { MAX_DUE_TEXT } from "./schemas.ts";
import { AccountSettings } from "./settings.ts";
import type { WorkspaceState } from "./state.ts";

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
   * missed goes to the first date from today on, so that today's is not skipped as well.
   * @returns Null when the task does not repeat, or not again.
   */
  static skipping(task: Task, state: WorkspaceState, now: Date): Due | null {
    const { due } = task;
    const rule = due?.recurrence ?? null;
    if (due === null || rule === null) {
      return null;
    }
    const zone = new AccountSettings(state).timeZone();
    const today = zone.local(now.getTime()).date;
    const isMissed =
      rule.basis === "schedule" &&
      rule.frequency !== "hour" &&
      due.date < Dates.format(today);
    return Occurrences.after(due, rule, {
      today: isMissed ? Dates.addDays(today, -1) : today,
      at: now.getTime(),
      zone,
    });
  }
}
