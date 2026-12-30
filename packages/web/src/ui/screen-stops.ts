/** @file What the keys go through in a view, however it is laid out. */

import type { PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  AddPlaces,
  CalendarPages,
  DateFormats,
  ReadingContexts,
  type CalendarSpan,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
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

  /** The stops of a view: its tasks, each once, its headings, and the lines that add to it. */
  static of(shown: ScreenedView): readonly Stop[] {
    const { view, viewRef, layout, state, now, anchor } = shown;
    const lines = new AddPlaces(state).linesOf(viewRef, view, layout);
    if (!ScreenStops.isCalendar(layout)) {
      return ListStops.of(view, layout, lines);
    }
    const { weekStart } = DateFormats.textOf(state);
    const days = CalendarPages.days(
      view,
      CalendarPages.dates(layout, anchor, weekStart),
    );
    const { focus, overdue, dueNow, undated } = CalendarPages.tray(
      view,
      viewRef,
      state,
      new ReadingContexts(state).localDate(now),
    );
    const planned = days.flatMap(({ allDay, blocks }) => [
      ...allDay,
      ...blocks.map(({ task }) => task),
    ]);
    const tasks = [
      ...new Set([...focus, ...overdue, ...dueNow, ...undated, ...planned]),
    ];
    return [
      ...tasks.map((task): Stop => ({ kind: "task", task })),
      ...(lines.own ? [{ kind: "add", key: AddStops.own } as const] : []),
    ];
  }
}
