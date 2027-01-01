/** @file The line for new sub-tasks of a task, in its details and under its row in a list (P1). */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useRef, type ReactElement } from "react";

import { ReadingContexts, TaskLineActions, Views } from "../workspace/index.ts";
import { AddedTasks } from "./added-tasks.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { useInUse } from "./InUse.tsx";
import { NewTaskKeys } from "./new-task-keys.ts";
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
    () => ({
      ...new ReadingContexts(state).forLine(now, [], task.projectId),
      // A sub-task goes where its task is, so a place named in its line is only text.
      projects: [],
      sections: new Map<string, readonly string[]>(),
    }),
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

/** The line under a task's row in a list, which goes again once it is left empty. */
export function SubTaskInRow(props: {
  readonly taskId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { taskId, state } = props;
  const root = useRef<HTMLDivElement>(null);
  const close = (): void => {
    controller.workOn(null);
  };
  useInUse(root, () => {
    if (Drafts.isEmpty(controller.drafts.of(NewTaskKeys.ofSubTask(taskId)))) {
      close();
    }
  });
  const task = state.task.get(taskId);
  return task === undefined ? null : (
    <div ref={root}>
      <SubTaskLine key={taskId} task={task} state={state} onCancel={close} />
    </div>
  );
}
