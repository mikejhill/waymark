/**
 * @file A view as a calendar: a day, a week, or a month, with a tray of tasks waiting for a
 * day. Dragging a task onto a time plans it; everything a drag does can also be typed in
 * the task's line (P5, P8).
 */

import "./calendar.css";

import {
  Dates,
  InlineText,
  TimeOfDay,
  type PlainDate,
  type Task,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
  type ReactElement,
} from "react";

import {
  CalendarActions,
  CalendarPages,
  type CalendarTray,
  DateFormats,
  DateText,
  DropActions,
  NewTasks,
  ReadingContexts,
  ViewContents,
  type CalendarBlock,
  type CalendarDay,
  type CalendarSpan,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { AddedTasks } from "./added-tasks.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useContinued } from "./Continued.tsx";
import { useController } from "./Controller.tsx";
import { FeedSettings } from "./LaterPanes.tsx";
import { useIsLeaving } from "./Leaving.tsx";
import { NewTaskKeys, type DayTime } from "./new-task-keys.ts";
import type { Overdue } from "./OverdueTools.tsx";
import { RowTyping } from "./row-work.ts";
import { Check, DRAG_TYPE, RowDrags } from "./TaskRow.tsx";
import { TitleText } from "./TitleText.tsx";
import { useUnfinished } from "./Unfinished.tsx";

/** The hour a day opens at, so the morning is in view. */
const FIRST_HOUR = 7;

/** Calendar settings. */
export interface CalendarProps {
  readonly span: CalendarSpan;
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly selectedId: string | null;
  readonly marked: ReadonlySet<string>;
  /** The day whose page is shown. */
  readonly anchor: PlainDate;
  readonly onTurn: (anchor: PlainDate) => void;
  /** What stands with what is late. */
  readonly overdue: Overdue;
}

/** A day, and a time on it or null for the whole day. */
type Slot = DayTime;

/** The selected tasks, for the tasks in every part of the calendar. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
const MarkedContext = createContext<ReadonlySet<string>>(new Set());

/** What the parts of the calendar share. */
interface CalendarParts {
  readonly selectedId: string | null;
  readonly today: PlainDate;
  /** Minutes since midnight. */
  readonly nowMinutes: number;
  readonly dates: DateText;
  /** Start adding a task at a slot, or null where none can be added. */
  readonly onAdd: ((slot: Slot) => void) | null;
}

/** Places things in a day's column, and takes what is dropped there. */
class DayHeights {
  /** A percentage of a day, for placing things down a day column. */
  static percent(minutes: number): string {
    return `${String((minutes / CalendarPages.dayMinutes) * 100)}%`;
  }

  /** Drop handlers that pass on the dragged task and how far into it, in pixels, it was held. */
  static dropProps(
    onDrop: (taskId: string, held: number, event: DragEvent) => void,
  ): {
    onDragOver: (event: DragEvent) => void;
    onDrop: (event: DragEvent) => void;
  } {
    return {
      onDragOver: (event) => {
        if (event.dataTransfer.types.includes(DRAG_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      },
      onDrop: (event) => {
        const [taskId = "", , held = "0"] = event.dataTransfer
          .getData(DRAG_TYPE)
          .split("|");
        event.preventDefault();
        onDrop(taskId, Number(held), event);
      },
    };
  }
}

/** Moves a dropped task, and any selected with it, to a slot, or off the calendar for null. */
function usePlan(
  state: WorkspaceState,
  marked: ReadonlySet<string>,
): (taskId: string, slot: Slot | null, keepTime?: boolean) => void {
  const controller = useController();
  return (taskId, slot, keepTime = false) => {
    const ids = marked.has(taskId) ? [...marked] : [taskId];
    const tasks = ids.flatMap((id) => state.task.get(id) ?? []);
    const context = controller.context();
    const date = slot === null ? null : Dates.format(slot.date);
    const commands = tasks.flatMap((task) =>
      date === null || keepTime
        ? new DropActions(context).dueOn(task, date)
        : new CalendarActions(context).schedule(
            task,
            date,
            slot?.minutes ?? null,
          ),
    );
    if (commands.length > 0) {
      controller.run(
        commands,
        tasks.length === 1
          ? "Moved task"
          : `Moved ${String(tasks.length)} tasks`,
      );
    }
  };
}

/** A task on the calendar or in the tray: complete it, open it, or drag it. */
function CalendarTask(props: {
  readonly task: Task;
  readonly selected: boolean;
  /** The time to show before the title. */
  readonly time?: string | null;
}): ReactElement {
  const controller = useController();
  const { task, time = null } = props;
  const marked = useContext(MarkedContext);
  const isMarked = marked.has(task.id);
  const done = useIsLeaving(task.id)
    ? " done leaving"
    : task.completedAt === null
      ? ""
      : " done";
  return (
    <div
      className={`cal-task prio-${String(task.priority)}${props.selected ? " selected" : ""}${isMarked ? " marked" : ""}${done}`}
      data-task-id={task.id}
    >
      <Check task={task} />
      <button
        type="button"
        className="cal-task-body"
        aria-current={props.selected}
        title={InlineText.plain(task.title)}
        draggable
        onDragStart={(event) => {
          const held =
            event.clientY - event.currentTarget.getBoundingClientRect().top;
          event.dataTransfer.setData(
            DRAG_TYPE,
            `${task.id}|calendar|${String(Math.round(held))}`,
          );
          event.dataTransfer.effectAllowed = "move";
          RowDrags.showCount(event.dataTransfer, isMarked ? marked.size : 1);
        }}
        onClick={(event) => {
          controller.selectTask(task.id);
          if (event.shiftKey || event.ctrlKey || event.metaKey) {
            controller.toggleMark(task.id);
          } else {
            // Too small to type in, so its title is edited in its details; a tap only opens them.
            RowTyping.press(controller, task, null, {
              event: event.nativeEvent,
              isTap:
                "pointerType" in event.nativeEvent &&
                event.nativeEvent.pointerType === "touch",
            });
          }
        }}
      >
        <span className="cal-task-text">
          {time === null ? null : <span className="cal-time">{time} </span>}
          <TitleText text={task.title} />
        </span>
        {isMarked ? <span className="visually-hidden">, selected</span> : null}
      </button>
    </div>
  );
}

/** The block's lower edge; dragging it changes how long the task takes. */
function ResizeHandle(props: {
  readonly block: CalendarBlock;
  readonly onPreview: (minutes: number | null) => void;
}): ReactElement {
  const controller = useController();
  const { block, onPreview } = props;
  const minutesAt = (event: PointerEvent<HTMLElement>): number => {
    const column = event.currentTarget.closest(".cal-column");
    if (column === null) {
      return block.end - block.start;
    }
    const box = column.getBoundingClientRect();
    const at =
      ((event.clientY - box.top) / box.height) * CalendarPages.dayMinutes;
    return Math.min(at, CalendarPages.dayMinutes) - block.start;
  };
  return (
    <span
      className="cal-resize"
      aria-hidden="true"
      title="Drag to Change the Duration"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          onPreview(minutesAt(event));
        }
      }}
      onPointerUp={(event) => {
        const commands = new CalendarActions(controller.context()).resize(
          block.task,
          minutesAt(event),
        );
        onPreview(null);
        if (commands.length > 0) {
          controller.run(commands, "Changed duration");
        }
      }}
      onPointerCancel={() => {
        onPreview(null);
      }}
    />
  );
}

/** A timed task in a day column, as tall as it is long. */
function Block(props: {
  readonly block: CalendarBlock;
  readonly selected: boolean;
}): ReactElement {
  const { block } = props;
  const [preview, setPreview] = useState<number | null>(null);
  const length = Math.max(preview ?? block.end - block.start, 15);
  const style: CSSProperties = {
    top: DayHeights.percent(block.start),
    height: DayHeights.percent(length),
    insetInlineStart: `${String((block.lane / block.lanes) * 100)}%`,
    width: `${String(100 / block.lanes)}%`,
  };
  return (
    <li
      className={`cal-block${block.lanes > 1 ? " shared" : ""}`}
      style={style}
    >
      <CalendarTask
        task={block.task}
        selected={props.selected}
        time={TimeOfDay.formatShort(block.start)}
      />
      <ResizeHandle block={block} onPreview={setPreview} />
    </li>
  );
}

/** A day's heading and its tasks without a time; pressing the heading adds one. */
function AllDay(
  props: CalendarParts & {
    readonly day: CalendarDay;
    readonly plan: ReturnType<typeof usePlan>;
  },
): ReactElement {
  const { date, allDay } = props.day;
  const isToday = Dates.isSame(date, props.today);
  return (
    <section
      className={`cal-head${isToday ? " today" : ""}`}
      aria-label={`${props.dates.weekday(date)}, All Day`}
      {...DayHeights.dropProps((taskId) => {
        props.plan(taskId, { date, minutes: null });
      })}
    >
      <button
        type="button"
        className="quiet small cal-day-name"
        disabled={props.onAdd === null}
        aria-label={`Add Task on ${DateText.column(date)}`}
        onClick={() => {
          props.onAdd?.({ date, minutes: null });
        }}
      >
        {DateText.column(date)}
      </button>
      {allDay.map((task) => (
        <CalendarTask
          key={task.id}
          task={task}
          selected={task.id === props.selectedId}
        />
      ))}
    </section>
  );
}

/** A day's hours, with its timed tasks; pressing an hour adds one there. */
function DayColumn(
  props: CalendarParts & {
    readonly day: CalendarDay;
    readonly plan: ReturnType<typeof usePlan>;
  },
): ReactElement {
  const { date, blocks } = props.day;
  return (
    <section
      className="cal-column"
      aria-label={props.dates.weekday(date)}
      {...DayHeights.dropProps((taskId, held, event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const at = (event.clientY - held - box.top) / box.height;
        props.plan(taskId, {
          date,
          minutes: CalendarPages.snap(at * CalendarPages.dayMinutes),
        });
      })}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <button
          key={hour}
          type="button"
          // The capture line does the same by keyboard, without 24 stops a day.
          tabIndex={-1}
          className="cal-hour"
          disabled={props.onAdd === null}
          aria-label={`Add Task on ${props.dates.weekday(date)} at ${TimeOfDay.formatShort(hour * 60)}`}
          onClick={() => {
            props.onAdd?.({ date, minutes: hour * 60 });
          }}
        />
      ))}
      <ul className="cal-blocks">
        {blocks.map((block) => (
          <Block
            key={block.task.id}
            block={block}
            selected={block.task.id === props.selectedId}
          />
        ))}
      </ul>
      {Dates.isSame(date, props.today) ? (
        <span
          className="cal-now"
          aria-hidden="true"
          style={{ top: DayHeights.percent(props.nowMinutes) }}
        />
      ) : null}
    </section>
  );
}

/** One or seven days, with hours down the side. */
function Hours(
  props: CalendarParts & {
    readonly days: readonly CalendarDay[];
    readonly plan: ReturnType<typeof usePlan>;
  },
): ReactElement {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    const hour =
      element?.querySelectorAll<HTMLElement>(".cal-hour")[FIRST_HOUR];
    if (element !== null && hour !== undefined) {
      element.scrollTop = hour.offsetTop;
    }
  }, []);
  const start = props.days.map(({ date }) => Dates.format(date)).join();
  useEffect(() => {
    // Where the days are moved sideways, today is in sight.
    const days = scroller.current?.parentElement;
    const today = days?.querySelector(".today");
    if (days instanceof Element && today instanceof Element) {
      days.scrollBy({
        left:
          today.getBoundingClientRect().right -
          days.getBoundingClientRect().right,
      });
    }
  }, [start]);
  return (
    <div
      className={`cal-hours${props.days.length > 1 ? " several" : ""}`}
      style={{ "--days": props.days.length }}
      onScroll={({ currentTarget: { scrollLeft, style } }) => {
        style.setProperty("--moved", `${String(scrollLeft)}px`);
      }}
    >
      <div className="cal-row">
        <span className="cal-gutter" />
        {props.days.map((day) => (
          <AllDay key={Dates.format(day.date)} {...props} day={day} />
        ))}
      </div>
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-row">
          <div className="cal-gutter" aria-hidden="true">
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="cal-hour-name">
                {TimeOfDay.formatShort(hour * 60)}
              </span>
            ))}
          </div>
          {props.days.map((day) => (
            <DayColumn key={Dates.format(day.date)} {...props} day={day} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** A month of whole weeks. */
function Month(
  props: CalendarParts & {
    readonly days: readonly CalendarDay[];
    readonly month: number;
    readonly plan: ReturnType<typeof usePlan>;
  },
): ReactElement {
  return (
    <div className="cal-month">
      {props.days.map(({ date, allDay, blocks }) => (
        <section
          key={Dates.format(date)}
          className={`cal-cell${Dates.isSame(date, props.today) ? " today" : ""}${date.month === props.month ? "" : " outside"}`}
          aria-label={props.dates.weekday(date)}
          {...DayHeights.dropProps((taskId) => {
            props.plan(taskId, { date, minutes: null }, true);
          })}
        >
          <button
            type="button"
            className="quiet small cal-day-name"
            disabled={props.onAdd === null}
            aria-label={`Add Task on ${props.dates.weekday(date)}`}
            onClick={() => {
              props.onAdd?.({ date, minutes: null });
            }}
          >
            {DateText.column(date)}
          </button>
          {blocks.map(({ task, start }) => (
            <CalendarTask
              key={task.id}
              task={task}
              selected={task.id === props.selectedId}
              time={TimeOfDay.formatShort(start)}
            />
          ))}
          {allDay.map((task) => (
            <CalendarTask
              key={task.id}
              task={task}
              selected={task.id === props.selectedId}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

/** Tasks waiting for a day; dropping one here takes its date away. */
function Tray(
  props: CalendarTray & {
    readonly late: Overdue;
    readonly selectedId: string | null;
    readonly plan: ReturnType<typeof usePlan>;
  },
): ReactElement {
  const { late } = props;
  const list = (
    title: string,
    tasks: readonly Task[],
    tools: ReactElement | null = null,
  ): ReactElement | null =>
    tasks.length === 0 ? null : (
      <>
        <h3>
          {title} <span className="count">{String(tasks.length)}</span>
        </h3>
        {tools}
        {tasks.map((task) => (
          <CalendarTask
            key={task.id}
            task={task}
            selected={task.id === props.selectedId}
          />
        ))}
      </>
    );
  return (
    <section
      className="cal-tray"
      aria-label="Unscheduled"
      {...DayHeights.dropProps((taskId) => {
        props.plan(taskId, null);
      })}
    >
      {list("Focus", props.focus)}
      {list(
        "Overdue",
        props.overdue,
        <>
          {late.tools}
          {late.review}
        </>,
      )}
      {list("Deadline Today", props.dueNow)}
      {list("No Date", props.undated)}
      <p className="hint">
        Drag a task onto the calendar to plan it, or back here to clear its
        date.
      </p>
      <FeedSettings />
    </section>
  );
}

/** A task line for one slot; a date typed in it wins over the slot. */
function AddAt(props: {
  /** Where an unfinished line is kept; it goes to the slot pressed next. */
  readonly draftKey: string;
  readonly slot: Slot;
  readonly view: ResolvedView;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { slot, view, state, now, onClose } = props;
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, [slot]);
  const { projectId } = view.defaults;
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], projectId),
    [state, now, projectId],
  );
  const defaults = {
    ...view.defaults,
    due: {
      date: Dates.format(slot.date),
      time: slot.minutes === null ? null : TimeOfDay.format(slot.minutes),
      recurrence: null,
      text: "",
    },
  };
  const when = `${DateFormats.textOf(state).weekday(slot.date)}${slot.minutes === null ? "" : ` at ${TimeOfDay.formatShort(slot.minutes)}`}`;
  return (
    <div className="cal-add">
      <CaptureLine
        context={context}
        projectId={projectId}
        label={`New Task on ${when}`}
        placeholder={`Add a task on ${when}`}
        inputRef={input}
        describable
        divisible
        adds
        fields={{ defaults, shown: true }}
        {...useUnfinished(props.draftKey)}
        onCancel={onClose}
        onSubmit={(draft, extra) => {
          const added = AddedTasks.run(
            controller,
            new NewTasks(controller.context()).add(draft, defaults, extra),
            extra,
            { silent: true },
          );
          if (added) {
            // The line goes away before it is emptied, so there is nothing to go on with.
            controller.drafts.keep(props.draftKey, { text: "", disabled: [] });
            onClose();
          }
          return added;
        }}
      />
    </div>
  );
}

/** Earlier, today, and later, around the name of the page. */
function Pages(props: {
  readonly span: CalendarSpan;
  readonly anchor: PlainDate;
  readonly today: PlainDate;
  readonly dates: DateText;
  readonly onTurn: (anchor: PlainDate) => void;
}): ReactElement {
  const { span, anchor, today, dates, onTurn } = props;
  const step = (label: string, to: PlainDate): ReactElement => (
    <button
      type="button"
      className="small"
      onClick={() => {
        onTurn(to);
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="cal-pages">
      <h2 aria-live="polite">
        {span === "day"
          ? dates.heading(anchor, today)
          : CalendarPages.title(span, anchor, dates)}
      </h2>
      {step("Earlier", CalendarPages.turn(span, anchor, -1))}
      {step("Today", today)}
      {step("Later", CalendarPages.turn(span, anchor, 1))}
    </div>
  );
}

/** The days of a view with their tasks at their times, and the unplanned ones beside them. */
export function Calendar(props: CalendarProps): ReactElement {
  const { span, view, viewRef, state, now, selectedId } = props;
  const today = new ReadingContexts(state).localDate(now);
  const [slot, setSlot] = useState<Slot | null>(null);
  const takes = new ViewContents(state).canAdd(viewRef, view);
  useContinued(
    (key) => takes && NewTaskKeys.timeOf(key, viewRef) !== null,
    (key) => {
      const time = NewTaskKeys.timeOf(key, viewRef);
      if (time !== null) {
        props.onTurn(time.date);
        setSlot(time);
      }
    },
  );
  const plan = usePlan(state, props.marked);
  const shown = props.anchor;
  const tray = CalendarPages.tray(view, viewRef, state, today);
  const dates = DateFormats.textOf(state);
  const days = CalendarPages.days(
    view,
    CalendarPages.dates(span, shown, dates.weekStart),
  );
  const parts = {
    selectedId,
    today,
    nowMinutes: new ReadingContexts(state).localMinutes(now),
    dates,
    plan,
    onAdd: takes ? setSlot : null,
  };
  return (
    <MarkedContext.Provider value={props.marked}>
      <div className="calendar">
        <Pages
          dates={dates}
          span={span}
          anchor={shown}
          today={today}
          onTurn={props.onTurn}
        />
        {slot === null || !takes ? null : (
          <AddAt
            key={NewTaskKeys.inCalendar(viewRef, slot)}
            draftKey={NewTaskKeys.inCalendar(viewRef, slot)}
            slot={slot}
            view={view}
            state={state}
            now={now}
            onClose={() => {
              setSlot(null);
            }}
          />
        )}
        <div className="cal-main">
          {span === "month" ? (
            <Month {...parts} days={days} month={shown.month} />
          ) : (
            <Hours key={span} {...parts} days={days} />
          )}
          <Tray
            {...tray}
            late={props.overdue}
            selectedId={selectedId}
            plan={plan}
          />
        </div>
      </div>
    </MarkedContext.Provider>
  );
}
