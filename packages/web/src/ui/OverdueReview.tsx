/** @file Going through what is late, one task after the other (P6). */

import { type Task } from "@waymark/core";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { flushSync } from "react-dom";

import {
  BulkActions,
  OverdueActions,
  OverdueLists,
  type BulkResult,
  type DateChange,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { useDates } from "./Dates.tsx";
import { Menu } from "./Menu.tsx";
import { useApply, useLate, type OverdueToolsProps } from "./OverdueWork.tsx";
import { PutOffDays } from "./put-off-days.ts";

/** Tells whether a late task had its answer, even when a missed deadline leaves it late. */
class Handled {
  /** Keys that do nothing alone, and so do not end what a held button began. */
  static readonly modifiers: ReadonlySet<string> = new Set([
    "Alt",
    "Control",
    "Meta",
    "Shift",
  ]);

  /** What a review asks about. Another day, time, or repeat, a completion, a skip, and another deadline change it. */
  static stampOf({ id, due, deadline, completionCount }: Task): string {
    return JSON.stringify([
      id,
      due?.date,
      due?.time,
      due?.recurrence,
      deadline,
      completionCount,
    ]);
  }
}

/** What can be done with the late task at hand. */
function Answers(props: {
  readonly task: Task;
  readonly isMissed: boolean;
  /** Leave it late, and go on to the next one. */
  readonly onNext: () => void;
}): ReactElement {
  const controller = useController();
  const apply = useApply();
  const { task, isMissed, onNext } = props;
  const stamp = Handled.stampOf(task);
  const first = useRef<HTMLButtonElement>(null);
  const isOpened = useRef(false);
  // What the task was when a button was pressed. Another device may bring the next one before it is let go.
  const pressed = useRef<string | null>(null);
  const onPress = (): void => {
    pressed.current = stamp;
  };
  const onKey = (event: KeyboardEvent): void => {
    const isPress = event.key === "Enter" || event.key === " ";
    if (isPress && !event.repeat) {
      onPress();
    } else if (isPress) {
      // A key held down is one answer, and not one for each task that follows.
      event.preventDefault();
    } else if (!event.repeat && !Handled.modifiers.has(event.key)) {
      // Another key, such as the one for the date field, starts anew.
      pressed.current = null;
    }
  };
  // A key pressed again does the same for the next task. The focus is moved only when the button that
  // had it is gone, and never away from something else, such as a line being typed.
  useEffect(() => {
    if (!isOpened.current || document.activeElement === document.body) {
      first.current?.focus();
    }
    isOpened.current = true;
  }, [stamp]);
  const tasks = [task];
  const plan = (change: DateChange): void => {
    apply((context) => new OverdueActions(context).plan(task, change));
  };
  const button = (
    label: string,
    build: (actions: BulkActions) => BulkResult,
    tip?: string,
  ): ReactElement => (
    <button
      key={label}
      type="button"
      className="small"
      title={tip}
      onClick={() => {
        apply((context) => build(new BulkActions(context)));
      }}
    >
      {label}
    </button>
  );
  return (
    <div
      className="review-answers"
      onPointerDownCapture={onPress}
      onKeyDownCapture={onKey}
      onClickCapture={(event) => {
        if (pressed.current !== null && pressed.current !== stamp) {
          event.stopPropagation();
        }
        pressed.current = null;
      }}
    >
      {PutOffDays.from(controller.context()).map(({ name, change }, index) => (
        <button
          key={name}
          ref={index === 0 ? first : undefined}
          type="button"
          className="small"
          onClick={() => {
            plan(change);
          }}
        >
          {name}
        </button>
      ))}
      {/* What is typed is for this task on this date, and goes with them. */}
      <Menu
        key={stamp}
        className="small"
        label="Pick a Date"
        title="Pick a Date"
        tip="Choose another day. Key: D"
        field="due"
        wide
        free
      >
        {(close) => (
          <DatePicker
            label="Date"
            value={task.due}
            timed={false}
            repeats
            atOnce
            none={null}
            onPick={(change) => {
              close();
              plan(change);
            }}
          />
        )}
      </Menu>
      {(task.due?.recurrence ?? null) === null
        ? null
        : button(
            "Skip to Next Date",
            (actions) => actions.skip(tasks),
            "Move to the next date without completing it",
          )}
      {task.due === null
        ? null
        : button("Remove Date", (actions) =>
            actions.setDue(tasks, { kind: "none" }),
          )}
      {isMissed
        ? button("Remove Deadline", (actions) => actions.removeDeadline(tasks))
        : null}
      {task.uncompletable
        ? null
        : button("Complete", (actions) => actions.complete(tasks), "Key: E")}
      {button("Delete", (actions) => actions.delete(tasks), "Key: Delete")}
      <button
        type="button"
        className="quiet small"
        title="Keep it as it is and go to the next task"
        onClick={onNext}
      >
        Keep as Is
      </button>
    </div>
  );
}

/** Which late task a review is at. */
function useAtHand(late: readonly Task[]): {
  readonly task: Task | undefined;
  /** Those that had no answer yet, with that one. */
  readonly waiting: readonly Task[];
  /** Leave the task as it is. */
  readonly onLeave: () => void;
} {
  // What was asked about each task. Once that has changed it had its answer, and undoing asks again.
  const [asked, setAsked] = useState<ReadonlyMap<string, string>>(new Map());
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<string | null>(null);
  const waiting = late.filter(
    (each) =>
      !left.has(each.id) &&
      (asked.get(each.id) ?? Handled.stampOf(each)) === Handled.stampOf(each),
  );
  // The one at hand stays so while others come and go, or change places.
  const task = waiting.find(({ id }) => id === at) ?? waiting[0];
  if (task !== undefined && task.id !== at) {
    setAt(task.id);
    setAsked(new Map([...asked, [task.id, Handled.stampOf(task)]]));
  }
  const onLeave = (): void => {
    if (task !== undefined) {
      setLeft(new Set([...left, task.id]));
    }
  };
  return { task, waiting, onLeave };
}

/** Goes through what is late, one task at a time, above the list. The keys act on the task at hand too. */
export function OverdueReview(
  props: OverdueToolsProps & { readonly onClose: () => void },
): ReactElement {
  const controller = useController();
  const dates = useDates();
  const { late, today } = useLate(props);
  const { task, waiting, onLeave } = useAtHand(late);
  const id = task?.id ?? null;
  // Before the next key, which is for this task and not for one pointed at or marked earlier.
  useLayoutEffect(() => {
    controller.aimAt(id);
  }, [controller, id]);
  return (
    <section
      className="review"
      aria-label="Overdue, One by One"
      onKeyDownCapture={() => {
        // The key is for this task, whatever the pointer has passed since.
        flushSync(() => {
          controller.aimAt(id);
        });
      }}
      onPointerEnter={() => {
        // The rows passed on the way here are not meant.
        if (!controller.marking()) {
          controller.aimAt(id);
        }
      }}
    >
      <div className="review-head">
        {task === undefined ? (
          <p role="status">That was the last one.</p>
        ) : (
          <p role="status">
            <button
              type="button"
              className="review-title"
              title="Open details"
              onClick={() => {
                controller.openTask(task.id);
              }}
            >
              {task.title}
            </button>{" "}
            <span className="review-facts">
              {[
                task.due === null ? null : dates.due(task.due, today).text,
                OverdueLists.advice(task, today),
                waiting.length === 1
                  ? "the last one"
                  : `${String(waiting.length)} to go`,
              ]
                .filter((part) => part !== null)
                .join(" · ")}
            </span>
          </p>
        )}
        <button type="button" className="quiet small" onClick={props.onClose}>
          Done
        </button>
      </div>
      {task === undefined ? null : (
        <Answers
          task={task}
          isMissed={OverdueLists.isMissed(task, today)}
          onNext={onLeave}
        />
      )}
    </section>
  );
}
