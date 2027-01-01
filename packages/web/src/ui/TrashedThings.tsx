/** @file What is in the Trash besides tasks, each with a way back (P4). */

import { InlineText } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, type ReactElement } from "react";

import {
  BulkActions,
  DateFormats,
  EntityActions,
  ReadingContexts,
  TrashContents,
  type TrashedThing,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { TitleText } from "./TitleText.tsx";

/** The tasks that went with something, each to bring back with its sub-tasks and the project it is in. */
function HeldTasks(props: {
  readonly thing: TrashedThing;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { thing, state } = props;
  // A task cannot come back without the team that its project is in.
  const apart = thing.restorable && thing.kind !== "team";
  return (
    <ul className="trashed-tasks">
      {thing.tasks.map((task) => (
        <li key={task.id}>
          <span>
            <TitleText text={task.title} />
          </span>
          {apart ? (
            <button
              type="button"
              className="quiet small"
              aria-label={`Restore Task ${InlineText.plain(task.title)}`}
              onClick={() => {
                controller.run(
                  new EntityActions(controller.context()).restore(
                    "task",
                    task.id,
                  ),
                  `Restored ${InlineText.plain(task.title)} in ${state.project.get(task.projectId)?.name ?? thing.name}`,
                );
              }}
            >
              Restore Task
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** One deleted thing. */
function Thing(props: {
  readonly thing: TrashedThing;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { thing, state } = props;
  const day = DateFormats.textOf(state).label(
    new ReadingContexts(state).localDate(new Date(thing.deletedAt)),
    new ReadingContexts(state).localDate(controller.context().now),
  );
  const about = [
    thing.place === null ? thing.noun : `${thing.noun} in ${thing.place}`,
    ...(thing.nameTaken ? ["another label has this name now"] : []),
    `deleted ${day.replace(/^(?:Today|Yesterday)$/, (word) => word.toLowerCase())}`,
  ].join(", ");
  return (
    <li className="trashed" aria-label={`${thing.noun} ${thing.name}`}>
      <div className="trashed-body">
        <span className="trashed-name">{thing.name}</span>
        <span className="hint">{about}</span>
      </div>
      {thing.restorable ? (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            controller.run(
              new EntityActions(controller.context()).restore(
                thing.kind,
                thing.id,
              ),
              `Restored ${thing.name}`,
            );
          }}
        >
          Restore
        </button>
      ) : null}
      {thing.tasks.length === 0 ? null : (
        <details>
          <summary>{BulkActions.countOf(thing.tasks.length)}</summary>
          <HeldTasks thing={thing} state={state} />
        </details>
      )}
    </li>
  );
}

/** Deleted projects, sections, and the like, above the deleted tasks. */
export function TrashedThings(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { state } = props;
  const things = useMemo(() => new TrashContents(state).all().things, [state]);
  return things.length === 0 ? null : (
    <section className="group" aria-label="Projects and More">
      <h2 className="group-heading">
        <span>Projects and More</span>
        <span className="count">{String(things.length)}</span>
      </h2>
      <ul className="trashed-things">
        {things.map((thing) => (
          <Thing
            key={`${thing.kind}:${thing.id}`}
            thing={thing}
            state={state}
          />
        ))}
      </ul>
    </section>
  );
}
