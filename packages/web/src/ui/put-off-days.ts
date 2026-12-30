/** @file The days a task is most often put off to. */

import { Dates } from "@waymark/core";

import {
  ReadingContexts,
  type ActionContext,
  type DateChange,
} from "../workspace/index.ts";

/** One of the days a task is most often put off to. */
interface PutOffDay {
  /** On a button: "Tomorrow". */
  readonly name: string;
  /** In a menu: "Do tomorrow". */
  readonly text: string;
  readonly change: DateChange;
}

/** The days a task is most often put off to. */
export class PutOffDays {
  /** Those days, seen from a moment. */
  static from(context: ActionContext): readonly PutOffDay[] {
    const today = new ReadingContexts(context.state).localDate(context.now);
    const day = (away: number): DateChange => ({
      kind: "day",
      date: Dates.format(Dates.addDays(today, away)),
    });
    return [
      { name: "Today", text: "Do today", change: day(0) },
      { name: "Tomorrow", text: "Do tomorrow", change: day(1) },
      { name: "In a Week", text: "Do in a week", change: day(7) },
    ];
  }
}
