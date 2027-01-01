/** @file What can be changed in the selected tasks: a list of it, and then the choices for one, in the same card. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useLayoutEffect, useRef, useState, type ReactElement } from "react";

import {
  BulkActions,
  FieldChoices,
  FocusActions,
  Taking,
  ViewContents,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { CompleteOn } from "./CompleteOn.tsx";
import { useController } from "./Controller.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { LabelPicker } from "./LabelPicker.tsx";
import { DatePicker } from "./LaterPanes.tsx";
import { PickList } from "./PickList.tsx";
import { Reach } from "./reach.ts";
import { RowTyping } from "./row-work.ts";

/** What has choices of its own, by the name that its key uses. */
type Part = "due" | "priority" | "project" | "labels" | "done-earlier";

/** What the parts are called once they are open. */
const TITLES: Readonly<Record<Part, string>> = {
  due: "Schedule",
  priority: "Priority",
  project: "Move To",
  labels: "Add a Label",
  "done-earlier": "Completed Earlier",
};

/** Edit settings. */
interface BulkEditProps {
  readonly marked: readonly Task[];
  readonly state: WorkspaceState;
  /** Makes one change to all the tasks, after which none is selected. */
  readonly apply: (build: (context: ActionContext) => BulkResult) => void;
  readonly close: () => void;
  readonly onDone: () => void;
}

/** Choices listed one per line. */
function Choices(props: {
  readonly items: readonly (readonly [string, string])[];
  readonly onChoose: (id: string) => void;
}): ReactElement {
  return (
    <>
      {props.items.map(([id, name]) => (
        <button
          key={id}
          type="button"
          className="menu-item"
          onClick={() => {
            props.onChoose(id);
          }}
        >
          {name}
        </button>
      ))}
    </>
  );
}

/** The filters that the selected tasks can be made to match, when there are any. */
function FilterChoices(props: {
  readonly marked: readonly Task[];
  readonly onChoose: (id: string) => void;
}): ReactElement | null {
  const controller = useController();
  const filters = new Taking(controller.context()).filtersTaking(props.marked);
  return filters.length === 0 ? null : (
    <div role="group" aria-label="Filters">
      <p className="menu-heading">Filters</p>
      <Choices
        items={filters.map(({ id, name }) => [id, name])}
        onChoose={props.onChoose}
      />
    </div>
  );
}

/** The choices for one thing. */
function PartChoices(
  props: BulkEditProps & { readonly part: Part },
): ReactElement {
  const { part, marked, state, apply } = props;
  switch (part) {
    case "due":
      return (
        <DatePicker
          label="Date"
          value={marked.find((task) => task.due !== null)?.due ?? null}
          timed={false}
          repeats
          atOnce
          none="No Date"
          onPick={(change) => {
            apply((context) => new BulkActions(context).setDue(marked, change));
          }}
        />
      );
    case "priority":
      return (
        <Choices
          items={FieldChoices.priorities.map((value) => [
            String(value),
            `Priority ${String(value)}`,
          ])}
          onChoose={(id) => {
            const priority = FieldChoices.priorities.find(
              (each) => String(each) === id,
            );
            if (priority !== undefined) {
              apply((context) =>
                new BulkActions(context).setPriority(marked, priority),
              );
            }
          }}
        />
      );
    case "project":
      return (
        <>
          <PickList
            label="Find a Project"
            items={new FieldChoices(state)
              .projects()
              .map(({ id, name }) => [id, name])}
            chosen={[]}
            onChoose={(projectId) => {
              apply((context) =>
                new BulkActions(context).move(marked, projectId),
              );
            }}
          />
          <FilterChoices
            marked={marked}
            onChoose={(id) => {
              apply((context) =>
                new Taking(context).putIn(marked, { kind: "saved", id }),
              );
            }}
          />
        </>
      );
    case "labels":
      return (
        <LabelPicker
          state={state}
          chosen={[]}
          onToggle={(name) => {
            apply((context) => new BulkActions(context).label(marked, name));
          }}
        />
      );
    case "done-earlier":
      return (
        <CompleteOn tasks={marked} close={props.close} onDone={props.onDone} />
      );
  }
}

/** One thing to change, with the key that does the same. */
function Item(props: {
  readonly icon: IconName;
  readonly text: string;
  readonly keys?: string;
  readonly name?: Part;
  readonly tip?: string;
  readonly onPress: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="menu-item"
      data-item={props.name}
      title={props.tip}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
      {props.text}
      {props.keys === undefined ? null : (
        <kbd aria-hidden="true">{props.keys}</kbd>
      )}
    </button>
  );
}

/** Everything that can be changed. */
function Items(
  props: BulkEditProps & { readonly onPart: (part: Part) => void },
): ReactElement {
  const controller = useController();
  const { marked, state, apply, onPart } = props;
  const [only, another] = marked;
  const parent =
    only !== undefined &&
    another === undefined &&
    new ViewContents(state).areTakenBy(only.projectId)
      ? only
      : null;
  const part = (
    name: Part,
    icon: IconName,
    text: string,
    keys: string,
  ): ReactElement => (
    <Item
      name={name}
      icon={icon}
      text={text}
      keys={keys}
      onPress={() => {
        onPart(name);
      }}
    />
  );
  return (
    <>
      <div className="menu-part">
        {part("due", "calendar", "Schedule…", "D")}
        {part("priority", "flag", "Priority…", "1 – 4")}
        {part("project", "folder", "Move to…", "P")}
        {part("labels", "tag", "Add a label…", "L")}
      </div>
      <div className="menu-part">
        <Item
          icon="target"
          text={
            new FocusActions(controller.context()).holds(marked)
              ? "Remove from today’s focus"
              : "Add to today’s focus"
          }
          keys="F"
          onPress={() => {
            apply((context) => new BulkActions(context).toggleFocus(marked));
          }}
        />
        {BulkActions.maySkip(marked) ? (
          <Item
            icon="skip"
            text="Skip to next date"
            tip="Move repeating tasks to their next date without completing them"
            onPress={() => {
              apply((context) => new BulkActions(context).skip(marked));
            }}
          />
        ) : null}
        {BulkActions.mayComplete(marked)
          ? part("done-earlier", "done", "Completed earlier…", "Shift E")
          : null}
        {parent === null ? null : (
          <Item
            icon="steps"
            text="Add sub-task"
            keys="Shift Q"
            onPress={() => {
              props.onDone();
              RowTyping.addSubTask(controller, parent);
            }}
          />
        )}
      </div>
    </>
  );
}

/** The card: what can be changed, or the choices for what was picked from it. */
export function BulkEdit(props: BulkEditProps): ReactElement {
  const [part, setPart] = useState<Part | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const left = useRef<Part | null>(null);
  useLayoutEffect(() => {
    // What was pressed is gone, so the keys go on in what came for it, or back where they were.
    if (part !== null) {
      left.current = part;
      if (window.matchMedia("(pointer: coarse)").matches) {
        // A field that took the focus would bring the keyboard up over the choices.
        card.current?.querySelector<HTMLElement>(".menu-back")?.focus();
      } else {
        Reach.intoCard(card.current);
      }
    } else if (left.current !== null) {
      card.current
        ?.querySelector<HTMLElement>(`[data-item="${left.current}"]`)
        ?.focus();
    }
  }, [part]);
  return (
    <div className="bulk-edit" ref={card}>
      {part === null ? (
        <Items {...props} onPart={setPart} />
      ) : (
        <>
          <button
            type="button"
            className="menu-item menu-back"
            aria-label={`${TITLES[part]}: Back to Edit`}
            title="Back"
            onClick={() => {
              setPart(null);
            }}
          >
            <Icon name="left" />
            {TITLES[part]}
          </button>
          <PartChoices {...props} part={part} />
        </>
      )}
    </div>
  );
}
