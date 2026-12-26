/** @file What the keys go through in a view, however it is laid out. */

import type { PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  CalendarPages,
  DateFormats,
  ReadingContexts,
  type CalendarSpan,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { ListStops, type Stop } from "./list-stops.ts";

/** A view as it is on the screen. */
interface ScreenedView {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly layout: DisplayOptions["layout"];
  readonly state: WorkspaceState;
  readonly now: Date;
  /** The day whose page a calendar shows. */
  readonly anchor: PlainDate;
}

/** Finds what the keys go through in a view. */
export class ScreenStops {
  /** Whether a layout is one of the calendars. */
  static isCalendar(layout: DisplayOptions["layout"]): layout is CalendarSpan {
    return ["day", "week", "month"].includes(layout);
  }

  /** The stops of a view: its tasks, each once, and its headings. */
  static of(shown: ScreenedView): readonly Stop[] {
    const { view, viewRef, layout, state, now, anchor } = shown;
    if (!ScreenStops.isCalendar(layout)) {
      return ListStops.of(view, layout);
    }
    const { weekStart } = DateFormats.textOf(state);
    const days = CalendarPages.days(
      view,
      CalendarPages.dates(layout, anchor, weekStart),
    );
    const { overdue, undated } = CalendarPages.tray(
      view,
      viewRef,
      state,
      new ReadingContexts(state).localDate(now),
    );
    const planned = days.flatMap(({ allDay, blocks }) => [
      ...allDay,
      ...blocks.map(({ task }) => task),
    ]);
    return [...new Set([...overdue, ...undated, ...planned])].map((task) => ({
      kind: "task",
      task,
    }));
  }
}
