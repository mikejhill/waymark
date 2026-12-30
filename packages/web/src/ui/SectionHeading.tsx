/** @file The headings of a list. A section's can be pressed to rename, dragged to reorder, and has a menu for the rest. */

import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useRef,
  type DragEvent,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  EntityActions,
  FoldActions,
  ProjectActions,
  Routes,
  SectionActions,
  ViewContents,
  Views,
  type TaskGroup,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { Headings } from "./headings.ts";
import { FoldMark } from "./Icons.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { Menu } from "./Menu.tsx";
import { SectionDrags } from "./section-drags.ts";

/** What can be done with a section. */
export function SectionItems(props: {
  readonly id: string;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { id, state, close } = props;
  const section = state.section.get(id);
  if (
    section === undefined ||
    !new ViewContents(state).areTakenBy(section.projectId)
  ) {
    return null;
  }
  const steps = ([-1, 1] as const)
    .map((step) => ({
      text: step === -1 ? "Move up" : "Move down",
      commands: new SectionActions(controller.context()).move(id, step),
    }))
    .filter(({ commands }) => commands.length > 0);
  return (
    <>
      <div className="menu-part">
        <InlineInput
          label="Rename"
          className="menu-item"
          placeholder="Section name"
          inUse
          initial={section.name}
          onSubmit={(name) => {
            controller.run(
              new EntityActions(controller.context()).rename(
                "section",
                id,
                name,
              ),
              "Renamed section",
            );
            close();
          }}
        />
        {steps.map(({ text, commands }) => (
          <button
            key={text}
            type="button"
            className="menu-item"
            onClick={() => {
              controller.run(commands, `Moved ${section.name}`, {
                silent: true,
              });
              close();
            }}
          >
            {text}
          </button>
        ))}
        <InlineInput
          label="Add section"
          className="menu-item"
          placeholder="Section name"
          onSubmit={(name) => {
            controller.run(
              new ProjectActions(controller.context()).addSection(
                section.projectId,
                name,
              ),
              "Added section",
            );
            close();
          }}
        />
      </div>
      <div className="menu-part">
        <button
          type="button"
          className="menu-item danger"
          onClick={() => {
            controller.run(
              new EntityActions(controller.context()).trash("section", id),
              `Deleted ${section.name}`,
            );
            close();
          }}
        >
          Delete section
        </button>
      </div>
    </>
  );
}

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

/** A group's heading: its name, how many tasks it has, and a section's menu for those who may change it. */
export function GroupHeading(props: {
  readonly group: TaskGroup;
  readonly title: string;
  readonly state: WorkspaceState;
  /** What can be done with all that is under it. */
  readonly children?: ReactNode;
}): ReactElement {
  const { group, title, state } = props;
  const section = state.section.get(group.sectionId ?? "");
  const stop = useHeadingStop(group, state);
  // Under a project's heading, a section's is one level down.
  const Heading = group.within === undefined ? "h2" : "h3";
  return (
    <Heading className="group-heading" {...stop}>
      <GroupFold group={group} title={title} />
      <GroupName group={group} title={title} state={state} />
      <span className="count">
        {String(group.count ?? Views.topCount(group))}
      </span>
      {section !== undefined &&
      new ViewContents(state).areTakenBy(section.projectId) ? (
        <SectionMenu id={section.id} name={title} state={state} />
      ) : null}
      {props.children}
    </Heading>
  );
}

/** The button with everything else that can be done with a section. */
function SectionMenu(props: {
  readonly id: string;
  readonly name: string;
  readonly state: WorkspaceState;
}): ReactElement {
  return (
    <Menu
      bare
      icon="dots"
      className="icon-button"
      label={`More for ${props.name}`}
      title="Section"
    >
      {(close) => (
        <SectionItems id={props.id} state={props.state} close={close} />
      )}
    </Menu>
  );
}

/** What the element around a project's sections needs, for them to be dragged among each other. */
export interface SectionDrops {
  readonly onDragOver: (event: DragEvent) => void;
  readonly onDragLeave: (event: DragEvent) => void;
  readonly onDrop: (event: DragEvent) => void;
}

/** Let sections be put in order by dragging their names. */
export function useSectionDrops(board: boolean): SectionDrops {
  const controller = useController();
  const shown = useRef<HTMLElement | null>(null);
  // Told to the element itself, as it changes with each move of the pointer.
  const mark = (group: HTMLElement | null, later = false): void => {
    delete shown.current?.dataset["landing"];
    shown.current = group;
    if (group !== null) {
      group.dataset["landing"] = later ? "after" : "before";
    }
  };
  useEffect(() => {
    const clear = (): void => {
      delete shown.current?.dataset["landing"];
      shown.current = null;
    };
    window.addEventListener("dragend", clear);
    return () => {
      window.removeEventListener("dragend", clear);
    };
  }, []);
  /** The section the pointer is over, when the one dragged is of the same project. */
  const targetOf = (event: DragEvent): HTMLElement | null => {
    const group = SectionDrags.groupAt(event);
    const { section } = controller.context().state;
    const over = section.get(group?.dataset["sectionGroup"] ?? "");
    return over !== undefined &&
      event.dataTransfer.types.includes(SectionDrags.typeIn(over.projectId))
      ? group
      : null;
  };
  return {
    onDragOver: (event) => {
      const group = targetOf(event);
      if (group === null) {
        mark(null);
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      mark(group, SectionDrags.isLater(event, group, board));
    },
    onDragLeave: (event) => {
      const { relatedTarget: to, currentTarget } = event;
      if (!(to instanceof Node && currentTarget.contains(to))) {
        mark(null);
      }
    },
    onDrop: (event) => {
      const group = targetOf(event);
      mark(null);
      if (group === null) {
        return;
      }
      event.preventDefault();
      controller.run(
        new SectionActions(controller.context()).place(
          event.dataTransfer.getData(SectionDrags.type),
          group.dataset["sectionGroup"] ?? "",
          SectionDrags.isLater(event, group, board),
        ),
        "Moved section",
        { silent: true },
      );
    },
  };
}
