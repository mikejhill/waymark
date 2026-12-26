/** @file A section's heading: press it to rename, drag it to reorder, and a menu for the rest. */

import {
  useEffect,
  useRef,
  type DragEvent,
  type HTMLAttributes,
  type ReactElement,
} from "react";

import type { Section } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  acceptsTasks,
  addSection,
  moveSection,
  placeSection,
  rename,
  toggleFold,
  trash,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { Menu } from "./menu.js";
import { FoldMark } from "./place-lists.js";
import { landOnSection } from "./section-keys.js";

/** The type of a dragged section. */
const SECTION_TYPE = "application/x-waymark-section";

/** What can be done with a section. */
export function SectionItems(props: {
  readonly id: string;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { id, state, close } = props;
  const section = state.section.get(id);
  if (section === undefined || !acceptsTasks(state, section.projectId)) {
    return null;
  }
  const steps = ([-1, 1] as const)
    .map((step) => ({
      text: step === -1 ? "Move up" : "Move down",
      commands: moveSection(controller.context(), id, step),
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
              rename(controller.context(), "section", id, name),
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
              addSection(controller.context(), section.projectId, name),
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
              trash(controller.context(), "section", id),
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
        setTimeout(() => {
          if (document.activeElement === document.body) {
            landOnSection(id);
          }
        });
      }}
      onDragStart={(event) => {
        event.dataTransfer.setData(SECTION_TYPE, id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onSubmit={(text) => {
        controller.run(
          rename(controller.context(), "section", id, text),
          "Renamed section",
        );
      }}
    />
  );
}

/** The button that folds a section's tasks away, for the reader alone. */
export function SectionFold(props: {
  readonly section: Section;
}): ReactElement {
  const controller = useController();
  const { id, name, collapsed } = props.section;
  return (
    <button
      type="button"
      className="icon-button section-fold"
      aria-expanded={!collapsed}
      aria-label={`Show Tasks in ${name}`}
      title={collapsed ? "Show Tasks" : "Hide Tasks"}
      onClick={() => {
        controller.run(toggleFold(controller.context(), "section", id), null);
      }}
    >
      <FoldMark folded={collapsed} />
    </button>
  );
}

/** What the element of a section's heading needs, for the arrow keys to stop at it and for its menu. */
export function useSectionStop(
  section: Section | undefined,
  state: WorkspaceState,
): HTMLAttributes<HTMLElement> {
  const controller = useController();
  if (section === undefined) {
    return {};
  }
  const { id, projectId } = section;
  const names = {
    "data-section": acceptsTasks(state, projectId) ? id : undefined,
    "data-section-stop": id,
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

/** A section's heading: its name, how many tasks it has, and its menu for those who may change it. */
export function SectionHeading(props: {
  readonly section: Section;
  readonly count: number;
  readonly state: WorkspaceState;
}): ReactElement {
  const { state } = props;
  const { id, name, projectId } = props.section;
  const stop = useSectionStop(props.section, state);
  const editable = acceptsTasks(state, projectId);
  return (
    <h2 className="group-heading" {...stop}>
      <SectionFold section={props.section} />
      {editable ? <SectionName id={id} name={name} /> : <span>{name}</span>}
      <span className="count">{String(props.count)}</span>
      {editable ? <SectionMenu id={id} name={name} state={state} /> : null}
    </h2>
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

/** The section something is over, by the element that shows it. */
function groupAt(event: DragEvent): HTMLElement | null {
  return event.target instanceof Element
    ? event.target.closest<HTMLElement>("[data-section-group]")
    : null;
}

/** Whether the pointer is over the later half of a section: the lower, or on a board the right. */
function isLater(
  event: DragEvent,
  group: HTMLElement,
  board: boolean,
): boolean {
  const box = group.getBoundingClientRect();
  return board
    ? event.clientX > box.left + box.width / 2
    : event.clientY > box.top + box.height / 2;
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
  const holds = (event: DragEvent): boolean =>
    event.dataTransfer.types.includes(SECTION_TYPE);
  return {
    onDragOver: (event) => {
      const group = holds(event) ? groupAt(event) : null;
      if (group === null) {
        mark(null);
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      mark(group, isLater(event, group, board));
    },
    onDragLeave: (event) => {
      const { relatedTarget: to, currentTarget } = event;
      if (!(to instanceof Node && currentTarget.contains(to))) {
        mark(null);
      }
    },
    onDrop: (event) => {
      const group = holds(event) ? groupAt(event) : null;
      mark(null);
      if (group === null) {
        return;
      }
      event.preventDefault();
      controller.run(
        placeSection(
          controller.context(),
          event.dataTransfer.getData(SECTION_TYPE),
          group.dataset["sectionGroup"] ?? "",
          isLater(event, group, board),
        ),
        "Moved section",
        { silent: true },
      );
    },
  };
}
