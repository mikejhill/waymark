/** @file The tasks of a view as they are drawn: arranged, folded, and on the page of a calendar. */

import { Dates, type PlainDate, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useState } from "react";

import {
  Arranger,
  Branches,
  CompletedTasks,
  Displays,
  Folds,
  ReadingContexts,
  Routes,
  ViewResolver,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { Departures, type LeavingTasks } from "./departures.ts";
import type { Stop } from "./list-stops.ts";
import { ScreenStops } from "./screen-stops.ts";

/** A view as it is drawn. */
export interface ShownTasks {
  readonly view: ResolvedView;
  /** What its display options are kept under. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  /** The day whose page a calendar shows. */
  readonly anchor: PlainDate;
  readonly turn: (to: PlainDate) => void;
  /** What the arrows go through: the tasks, the headings between them, and the add lines. */
  readonly stops: readonly Stop[];
  /** The tasks among them. */
  readonly visible: readonly Task[];
  /** Those of them that the view is about, and not only there with the task they are under. */
  readonly found: () => readonly Task[];
}

/** The day whose page a calendar shows: today, until it is turned to another for this view. */
function useCalendarPage(
  state: WorkspaceState,
  viewRef: ViewRef,
  now: Date,
): Pick<ShownTasks, "anchor" | "turn"> {
  const [turned, setTurned] = useState<{
    readonly view: string;
    readonly date: PlainDate;
  } | null>(null);
  const here = Routes.hashOf(viewRef);
  const today = useMemo(
    () => new ReadingContexts(state).localDate(now),
    [state, now],
  );
  const turn = (to: PlainDate): void => {
    // Following today again keeps the page right past midnight.
    setTurned(Dates.isSame(to, today) ? null : { view: here, date: to });
  };
  return { anchor: turned?.view === here ? turned.date : today, turn };
}

/**
 * Resolve and arrange a view.
 * @param viewRef - Which one.
 * @param state - The workspace as it is.
 * @param leaving - Tasks completed a moment ago, which are still drawn but no longer stops.
 * @param now - The time, for what is due.
 */
export function useShownTasks(
  viewRef: ViewRef,
  state: WorkspaceState,
  leaving: LeavingTasks,
  now: Date,
): ShownTasks {
  const shown = useMemo(
    () => Departures.withLeaving(state, leaving),
    [state, leaving],
  );
  const viewKey = new Displays(state).keyOf(viewRef);
  const display = useMemo(
    () => new Displays(state).of(viewKey),
    [state, viewKey],
  );
  const view = useMemo(() => {
    const arranged = new Arranger({
      state: shown,
      today: new ReadingContexts(shown).localDate(now),
    }).arrange(
      new ViewResolver(shown).resolve(viewRef, now),
      display,
      display.showCompleted ? new CompletedTasks(shown).of(viewRef, now) : [],
    );
    // A calendar has no headings to fold tasks under.
    if (ScreenStops.isCalendar(display.layout)) {
      return arranged;
    }
    const folded = new Folds(shown).hide(
      arranged,
      Folds.keyOf(viewKey, viewRef),
    );
    // A card on a board only counts its sub-tasks.
    return display.layout === "board"
      ? folded
      : Branches.shown(folded, viewRef, shown);
  }, [shown, viewRef, now, display, viewKey]);
  const { anchor, turn } = useCalendarPage(state, viewRef, now);
  const { layout } = display;
  const stops = useMemo(
    () =>
      ScreenStops.of({ view, viewRef, layout, state, now, anchor }).filter(
        (stop) => stop.kind !== "task" || !leaving.has(stop.task.id),
      ),
    [view, viewRef, layout, state, now, anchor, leaving],
  );
  const visible = useMemo(
    () => stops.flatMap((stop) => (stop.kind === "task" ? [stop.task] : [])),
    [stops],
  );
  const found = (): readonly Task[] => {
    const about = new Set(Arranger.tasksOf(view));
    return visible.filter((task) => about.has(task));
  };
  return { view, viewKey, display, anchor, turn, stops, visible, found };
}
