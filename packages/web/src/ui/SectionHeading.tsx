/** @file The headings of a list, with the menu of a section, and how sections are dragged among each other. */

import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useRef,
  type DragEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  SectionActions,
  ViewContents,
  Views,
  type TaskGroup,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { GroupFold, GroupName, useHeadingStop } from "./HeadingParts.tsx";
import { SectionItems } from "./LaterPanes.tsx";
import { Menu } from "./Menu.tsx";
import { GroupMark } from "./PlaceMarks.tsx";
import { SectionDrags } from "./section-drags.ts";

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
      <GroupMark group={group} state={state} />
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
