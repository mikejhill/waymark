/** @file What the headings of a list and of a table are made of. A section's name can be pressed to rename, and dragged to reorder. */

import type { WorkspaceState } from "@waymark/sync";
import type { HTMLAttributes, ReactElement } from "react";

import {
  EntityActions,
  FoldActions,
  Routes,
  ViewContents,
  type TaskGroup,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { Headings } from "./headings.ts";
import { FoldMark } from "./Icons.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { SectionDrags } from "./section-drags.ts";

/** The heading's name, for someone who may change the section. */
function SectionName(props: {
  readonly id: string;
  readonly name: string;
}): ReactElement {
  const controller = useController();
  const { id, name } = props;
  return (
    <InlineInput
      label={name}
      field="Section Name"
      className="heading-name"
      tip="Press to rename, or drag to move"
      placeholder="Section name"
      inUse
      initial={name}
      onClosed={() => {
        // The keys go on from the heading, unless a press elsewhere has taken them.
        FocusReturns.soon(() => {
          Headings.land(id);
        });
      }}
      onDragStart={(event) => {
        event.dataTransfer.setData(SectionDrags.type, id);
        const { section } = controller.context().state;
        const projectId = section.get(id)?.projectId ?? "";
        event.dataTransfer.setData(SectionDrags.typeIn(projectId), id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onSubmit={(text) => {
        controller.run(
          new EntityActions(controller.context()).rename("section", id, text),
          "Renamed section",
        );
      }}
    />
  );
}

/** The button that hides what is under a heading, for the reader alone; none where nothing keeps it. */
export function GroupFold(props: {
  readonly group: TaskGroup;
  readonly title: string;
}): ReactElement | null {
  const controller = useController();
  const { group, title } = props;
  if (group.fold === undefined) {
    return null;
  }
  const { folded } = group.fold;
  return (
    <button
      type="button"
      className="icon-button section-fold"
      aria-expanded={!folded}
      aria-label={`Show Tasks in ${title}`}
      title={folded ? "Show Tasks" : "Hide Tasks"}
      onClick={() => {
        controller.run(
          new FoldActions(controller.context()).foldGroup(group, !folded),
          null,
        );
      }}
    >
      <FoldMark folded={folded} />
    </button>
  );
}

/** What the element of a heading needs, for the arrow keys to stop at it and for the menu of a section. */
export function useHeadingStop(
  { key, sectionId }: TaskGroup,
  state: WorkspaceState,
): HTMLAttributes<HTMLElement> {
  const controller = useController();
  const section = state.section.get(sectionId ?? "");
  const isEditable =
    section !== undefined &&
    new ViewContents(state).areTakenBy(section.projectId);
  const names = {
    "data-section": isEditable ? section.id : undefined,
    "data-heading-stop": key,
  };
  return {
    ...names,
    tabIndex: -1,
    onFocus: (event) => {
      // The task the keys were at is no longer the one they act on.
      if (event.target === event.currentTarget) {
        controller.selectTask(null);
      }
    },
  };
}

/** A heading's name: that of a project leads to it, and that of a section can be changed. */
export function GroupName(props: {
  readonly group: TaskGroup;
  readonly title: string;
  readonly state: WorkspaceState;
}): ReactElement {
  const { group, title, state } = props;
  if (group.projectId !== undefined) {
    return (
      <a
        className="group-name"
        href={Routes.hashOf(SectionDrags.projectRef(state, group.projectId))}
        draggable={false}
        title="Open the project"
      >
        {title}
      </a>
    );
  }
  const section = state.section.get(group.sectionId ?? "");
  return section !== undefined &&
    new ViewContents(state).areTakenBy(section.projectId) ? (
    <SectionName id={section.id} name={title} />
  ) : (
    <span className="group-name">{title}</span>
  );
}
