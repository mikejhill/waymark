/** @file The bulk bar: shown while tasks are selected, it applies one change to all of them. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  BulkActions,
  FieldChoices,
  Taking,
  ViewContents,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { CompleteOn } from "./CompleteOn.tsx";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { LabelPicker } from "./LabelPicker.tsx";
import { Menu } from "./Menu.tsx";
import { PickList } from "./PickList.tsx";
import { RowTyping } from "./row-work.ts";

/** Bulk bar settings. */
interface BulkBarProps {
  readonly marked: readonly Task[];
  readonly state: WorkspaceState;
  /** Whether something is open over the page, which the bar is then part of. */
  readonly inert: boolean;
  readonly onMarkAll: () => void;
  readonly onClear: () => void;
}

/** A button that acts at once. */
function Action(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly tip: string;
  readonly onPress: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="bulk-action"
      title={props.tip}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
      {props.label}
    </button>
  );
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

/** The bar: how many are selected, and under it what can be done with them. */
export function BulkBar(props: BulkBarProps): ReactElement {
  const controller = useController();
  const { marked, state } = props;
  const apply = (build: (context: ActionContext) => BulkResult): void => {
    const result = build(controller.context());
    if (!result.ok) {
      controller.notify(result.error);
      return;
    }
    if (controller.run(result.commands, result.label)) {
      props.onClear();
    }
  };
  const [only, another] = marked;
  const parent =
    only !== undefined &&
    another === undefined &&
    new ViewContents(state).areTakenBy(only.projectId)
      ? only
      : null;
  const menu = { className: "bulk-action", up: true } as const;
  return (
    <div
      className="bulk-bar"
      role="toolbar"
      aria-label="Bulk Actions"
      inert={props.inert}
    >
      <div className="bulk-head">
        <span className="bulk-count" role="status">
          {String(marked.length)} Selected
        </span>
        <button type="button" className="quiet small" onClick={props.onMarkAll}>
          Select All
        </button>
        <button type="button" className="quiet small" onClick={props.onClear}>
          Clear Selection
        </button>
      </div>
      <div className="bulk-actions">
        <Action
          icon="check"
          label="Complete"
          tip="Complete them all. Key: E"
          onPress={() => {
            apply((context) => new BulkActions(context).complete(marked));
          }}
        />
        {BulkActions.mayComplete(marked) ? (
          <Menu
            {...menu}
            icon="done"
            label="Done Earlier"
            title="Done Earlier"
            tip="Complete them as of an earlier day, from which those that repeat go on. Key: Shift E"
            name="done-earlier"
            wide
          >
            {(close) => (
              <CompleteOn tasks={marked} close={close} onDone={props.onClear} />
            )}
          </Menu>
        ) : null}
        <Action
          icon="target"
          label="Focus"
          tip="Focus on them today, or no longer. Key: F"
          onPress={() => {
            apply((context) => new BulkActions(context).toggleFocus(marked));
          }}
        />
        {parent === null ? null : (
          <Action
            icon="steps"
            label="Sub-Task"
            tip="Add a sub-task to it. Key: Shift Q"
            onPress={() => {
              props.onClear();
              RowTyping.addSubTask(controller, parent);
            }}
          />
        )}
        <Menu
          {...menu}
          icon="calendar"
          label="Schedule"
          title="Schedule"
          field="due"
          tip="Give them all a date, or a repeat. Key: D"
          wide
        >
          {() => (
            <DatePicker
              label="Date"
              value={marked.find((task) => task.due !== null)?.due ?? null}
              timed={false}
              repeats
              atOnce
              none="No Date"
              onPick={(change) => {
                apply((context) =>
                  new BulkActions(context).setDue(marked, change),
                );
              }}
            />
          )}
        </Menu>
        {BulkActions.maySkip(marked) ? (
          <Action
            icon="skip"
            label="Skip"
            tip="Go on to the next date of what repeats, without completing it"
            onPress={() => {
              apply((context) => new BulkActions(context).skip(marked));
            }}
          />
        ) : null}
        <Menu
          {...menu}
          icon="flag"
          label="Priority"
          title="Priority"
          tip="Give them all a priority. Keys: 1 – 4"
        >
          {() => (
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
          )}
        </Menu>
        <Menu
          {...menu}
          icon="folder"
          label="Move"
          title="Move To"
          field="project"
          tip="Move them to a project. Key: P"
        >
          {() => (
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
          )}
        </Menu>
        <Menu
          {...menu}
          icon="tag"
          label="Label"
          title="Add a Label"
          field="labels"
          tip="Give them all a label. Key: L"
        >
          {() => (
            <LabelPicker
              state={state}
              chosen={[]}
              onToggle={(name) => {
                apply((context) =>
                  new BulkActions(context).label(marked, name),
                );
              }}
            />
          )}
        </Menu>
        <Action
          icon="trash"
          label="Delete"
          tip="Move them to the trash. Key: Delete"
          onPress={() => {
            apply((context) => new BulkActions(context).delete(marked));
          }}
        />
      </div>
    </div>
  );
}
