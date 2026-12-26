/** @file The bulk bar: shown while tasks are selected, it applies one change to all of them. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  bulkComplete,
  bulkDelete,
  bulkDue,
  bulkLabel,
  bulkMove,
  bulkPriority,
  filtersTaking,
  PRIORITIES,
  projectChoices,
  putIn,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { useController } from "./controller.ts";
import { DatePicker } from "./date-picker.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { LabelPicker } from "./label-picker.tsx";
import { Menu } from "./menu.tsx";
import { PickList } from "./pick-list.tsx";

/** Bulk bar settings. */
export interface BulkBarProps {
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
  const filters = filtersTaking(controller.context(), props.marked);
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
          tip="Complete them all. Key: C"
          onPress={() => {
            apply((context) => bulkComplete(context, marked));
          }}
        />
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
                apply((context) => bulkDue(context, marked, change));
              }}
            />
          )}
        </Menu>
        <Menu
          {...menu}
          icon="flag"
          label="Priority"
          title="Priority"
          tip="Give them all a priority. Keys: 1 – 4"
        >
          {() => (
            <Choices
              items={PRIORITIES.map((value) => [
                String(value),
                `Priority ${String(value)}`,
              ])}
              onChoose={(id) => {
                const priority = PRIORITIES.find((each) => String(each) === id);
                if (priority !== undefined) {
                  apply((context) => bulkPriority(context, marked, priority));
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
                items={projectChoices(state).map(({ id, name }) => [id, name])}
                chosen={[]}
                onChoose={(projectId) => {
                  apply((context) => bulkMove(context, marked, projectId));
                }}
              />
              <FilterChoices
                marked={marked}
                onChoose={(id) => {
                  apply((context) =>
                    putIn(context, marked, { kind: "saved", id }),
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
                apply((context) => bulkLabel(context, marked, name));
              }}
            />
          )}
        </Menu>
        <Action
          icon="trash"
          label="Delete"
          tip="Move them to the trash. Key: Delete"
          onPress={() => {
            apply((context) => bulkDelete(context, marked));
          }}
        />
      </div>
    </div>
  );
}
