/** @file Catching up from the heading of what is late: another day for all of it, or a review of one after the other (P6). */

import type { PlainDate, Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import {
  BulkActions,
  FoldActions,
  OverdueActions,
  OverdueLists,
  ReadingContexts,
  type ActionContext,
  type BulkResult,
  type DateChange,
  type TaskGroup,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { useDates } from "./Dates.tsx";
import { LeavingContext } from "./Leaving.tsx";
import { Menu } from "./Menu.tsx";
import { PutOffDays } from "./put-off-days.ts";

/** What the tools need. */
interface OverdueToolsProps {
  readonly tasks: readonly Task[];
  readonly state: WorkspaceState;
}

/** The late tasks to go through, without those on their way out. */
function useLate(props: OverdueToolsProps): {
  readonly late: readonly Task[];
  readonly today: PlainDate;
} {
  const leaving = useContext(LeavingContext);
  const { now } = useController().context();
  const today = new ReadingContexts(props.state).localDate(now);
  const late = OverdueLists.toReview(props.tasks, props.state, today).filter(
    ({ id }) => !leaving.has(id),
  );
  return { late, today };
}

/** Runs a change, or says why it cannot be made. */
function useApply(): (
  build: (context: ActionContext) => BulkResult,
) => boolean {
  const controller = useController();
  return (build) => {
    const result = build(controller.context());
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
    return result.ok;
  };
}

/** The buttons in the heading of what is late. */
function OverdueTools(
  props: OverdueToolsProps & {
    readonly reviewing: boolean;
    readonly onReview: (reviewing: boolean) => void;
  },
): ReactElement | null {
  const { late } = useLate(props);
  const apply = useApply();
  return late.length === 0 ? null : (
    <span className="overdue-tools">
      <Menu
        className="small"
        icon="calendar"
        label="Reschedule"
        title="Reschedule"
        tip="Give all of these another day. Missed deadlines stay."
        wide
        free
      >
        {(close) => (
          <DatePicker
            label="Date"
            value={null}
            timed={false}
            repeats={false}
            none={null}
            onPick={(change) => {
              close();
              apply((context) =>
                new OverdueActions(context).reschedule(late, change),
              );
            }}
          />
        )}
      </Menu>
      <button
        type="button"
        className="small"
        aria-expanded={props.reviewing}
        title="Go through these one by one"
        onClick={() => {
          props.onReview(!props.reviewing);
        }}
      >
        Review
      </button>
    </span>
  );
}

/** What can be done with the late task at hand. */
function Answers(props: {
  readonly task: Task;
  readonly isMissed: boolean;
  /** Go on to the next one, though this one stays late. */
  readonly onNext: () => void;
}): ReactElement {
  const controller = useController();
  const apply = useApply();
  const { task, isMissed, onNext } = props;
  const first = useRef<HTMLButtonElement>(null);
  const isOpened = useRef(false);
  // A key pressed again does the same for the next task. The focus is moved only when the button that
  // had it is gone, and never away from something else, such as a line being typed.
  useEffect(() => {
    if (!isOpened.current || document.activeElement === document.body) {
      first.current?.focus();
    }
    isOpened.current = true;
  }, [task.id]);
  const tasks = [task];
  // A new date does not make a missed deadline any less late, but it is an answer.
  const plan = (change: DateChange): void => {
    if (
      apply((context) => new BulkActions(context).setDue(tasks, change)) &&
      isMissed
    ) {
      onNext();
    }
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
    <div className="review-answers">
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
      <Menu className="small" label="Pick a Date" title="Pick a Date" wide free>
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
            "Skip to Next",
            (actions) => actions.skip(tasks),
            "Go on to its next date without completing it",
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
        title="Leave it as it is and go on"
        onClick={onNext}
      >
        Leave
      </button>
    </div>
  );
}

/** Goes through what is late, one task at a time, above the list. The keys act on the task at hand too. */
function OverdueReview(
  props: OverdueToolsProps & { readonly onClose: () => void },
): ReactElement {
  const controller = useController();
  const dates = useDates();
  const { late, today } = useLate(props);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const waiting = late.filter(({ id }) => !left.has(id));
  // The one at hand stays so while others come and go, or change places.
  const [at, setAt] = useState<string | null>(null);
  const task = waiting.find((each) => each.id === at) ?? waiting[0];
  if (task !== undefined && task.id !== at) {
    setAt(task.id);
  }
  const id = task?.id ?? null;
  useEffect(() => {
    controller.selectTask(id);
  }, [controller, id]);
  return (
    <section className="review" aria-label="Review Overdue">
      <div className="review-head">
        {task === undefined ? (
          <p role="status">You have been through all of them.</p>
        ) : (
          <p role="status">
            <button
              type="button"
              className="review-title"
              title="Open its details"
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
          onNext={() => {
            setLeft(new Set([...left, task.id]));
          }}
        />
      )}
    </section>
  );
}

/** What a group has above its tasks when they are late; nothing for any other. */
export function useOverdue(
  group: TaskGroup | undefined,
  state: WorkspaceState,
): {
  /** The buttons for its heading. */
  readonly tools: ReactElement | null;
  /** The review, while it is going on. */
  readonly review: ReactElement | null;
} {
  const controller = useController();
  const [isOpen, setOpen] = useState(false);
  if (group?.key !== "overdue") {
    return { tools: null, review: null };
  }
  const late = { tasks: group.nodes.map(({ task }) => task), state };
  // The keys act on the row of the task at hand, so the review goes with the rows.
  const reviewing = isOpen && group.fold?.folded !== true;
  const onReview = (open: boolean): void => {
    setOpen(open);
    if (open) {
      controller.run(
        new FoldActions(controller.context()).foldGroup(group, false),
        null,
      );
    }
  };
  return {
    tools: <OverdueTools {...late} reviewing={reviewing} onReview={onReview} />,
    review: reviewing ? (
      <OverdueReview
        {...late}
        onClose={() => {
          setOpen(false);
        }}
      />
    ) : null,
  };
}
