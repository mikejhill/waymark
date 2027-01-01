/** @file The lines for new tasks at another one: under it, in its details and its row, and below it in a list (P1). */

import { InlineText, type PlainDate, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useMemo, useRef, type ReactElement } from "react";

import {
  AddPlaces,
  NewTasks,
  ReadingContexts,
  TaskLineActions,
  Views,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { AddedTasks } from "./added-tasks.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { useInUse } from "./InUse.tsx";
import { NewTaskKeys } from "./new-task-keys.ts";
import type { LineSpot } from "./RowWork.tsx";
import { useUnfinished } from "./Unfinished.tsx";
import { useNow } from "./WorkspaceStore.tsx";

/** The line, ready to type in. It stays for one sub-task after another. */
export function SubTaskLine(props: {
  readonly task: Task;
  readonly state: WorkspaceState;
  readonly onCancel: () => void;
}): ReactElement {
  const controller = useController();
  const now = useNow();
  const { task, state, onCancel } = props;
  const draftKey = NewTaskKeys.ofSubTask(task.id);
  const context = useMemo(
    () => NewTasks.subTaskContext({ state, now }, task.projectId),
    [state, now, task.projectId],
  );
  const input = useFocusOnMount<HTMLTextAreaElement>();
  return (
    <div className="new-sub-task">
      <CaptureLine
        context={context}
        {...useUnfinished(draftKey)}
        fixedPlace
        addName="Add Sub-Task"
        inputRef={input}
        label="New Sub-Task"
        placeholder="Add a sub-task"
        onCancel={onCancel}
        adds
        onSubmit={(draft, extra) => {
          const isAdded = AddedTasks.run(
            controller,
            new TaskLineActions(controller.context()).add(
              draft,
              Views.noDefaults,
              { parentId: task.id },
            ),
            extra,
            { silent: true },
          );
          if (isAdded && extra.open) {
            // The line goes away before it is emptied, so there is nothing to go on with.
            controller.drafts.keep(draftKey, Drafts.nothing);
          }
          return isAdded;
        }}
      />
    </div>
  );
}

/** Where a line stands in a list. */
interface InRowProps {
  readonly spot: LineSpot;
  readonly state: WorkspaceState;
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly group: TaskGroup;
  readonly today: PlainDate;
}

/** The line for tasks below another. It stays for one after another, each below the last. */
function BelowLine(
  props: InRowProps & { readonly task: Task; readonly onCancel: () => void },
): ReactElement {
  const controller = useController();
  const now = useNow();
  const { task, spot, state, group } = props;
  const { projectId, parentId } = task;
  // What is left unfinished goes on below the task that was added last.
  const draftKey = NewTaskKeys.below(spot.lastId);
  // That one may be in the same place without being listed here, as with another date.
  const last = state.task.get(spot.lastId);
  const afterId =
    last?.projectId === projectId &&
    last.sectionId === task.sectionId &&
    last.parentId === parentId
      ? last.id
      : task.id;
  const context = useMemo(
    () =>
      parentId === null
        ? new ReadingContexts(state).forLine(now, [], projectId)
        : NewTasks.subTaskContext({ state, now }, projectId),
    [state, now, projectId, parentId],
  );
  const input = useFocusOnMount<HTMLTextAreaElement>();
  // A list that moves the line to another row takes the focus from it.
  useEffect(() => {
    input.current?.focus();
  }, [input, spot.rowId]);
  return (
    <div className="new-sub-task">
      <CaptureLine
        context={context}
        projectId={projectId}
        {...useUnfinished(draftKey)}
        fixedPlace={parentId !== null}
        addName="Add Task Below"
        inputRef={input}
        label={`New Task Below ${InlineText.plain(task.title)}`}
        placeholder="Add a task below"
        onCancel={props.onCancel}
        adds
        onSubmit={(draft, extra) => {
          const commands = new TaskLineActions(controller.context()).add(
            draft,
            new AddPlaces(state).defaultsAt(
              props.viewRef,
              props.view,
              { task, group },
              props.today,
            ),
            { parentId, afterId },
          );
          const isAdded = AddedTasks.run(controller, commands, extra, {
            silent: true,
          });
          if (!isAdded) {
            return false;
          }
          controller.drafts.keep(draftKey, Drafts.nothing);
          if (extra.open) {
            props.onCancel();
          } else {
            controller.workOn({
              kind: "below",
              taskId: spot.taskId,
              group: group.key,
              after: AddedTasks.idIn(commands) ?? undefined,
            });
          }
          return true;
        }}
      />
    </div>
  );
}

/** The line at a task's row in a list, which goes again once it is left empty. */
export function LineInRow(props: InRowProps): ReactElement | null {
  const controller = useController();
  const { spot, state } = props;
  const { taskId, below } = spot;
  const root = useRef<HTMLDivElement>(null);
  const close = (): void => {
    controller.workOn(null);
  };
  useInUse(root, () => {
    const key = below
      ? NewTaskKeys.below(spot.lastId)
      : NewTaskKeys.ofSubTask(taskId);
    if (Drafts.isEmpty(controller.drafts.of(key))) {
      close();
    }
  });
  const task = state.task.get(spot.rowId);
  return task === undefined ? null : (
    <div ref={root}>
      {below ? (
        <BelowLine key={taskId} {...props} task={task} onCancel={close} />
      ) : (
        <SubTaskLine key={taskId} task={task} state={state} onCancel={close} />
      )}
    </div>
  );
}
