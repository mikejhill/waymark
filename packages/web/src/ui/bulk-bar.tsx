/** @file The bulk bar: shown while tasks are selected, it applies one change to all of them. */

import type { ReactElement } from "react";

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  bulkComplete,
  bulkDelete,
  bulkDue,
  bulkLabel,
  bulkMove,
  bulkPriority,
  PRIORITIES,
  projectChoices,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { DatePicker } from "./date-picker.js";
import { Icon, type IconName } from "./icons.js";
import { LabelPicker } from "./label-picker.js";
import { Menu } from "./menu.js";

/** Bulk bar settings. */
export interface BulkBarProps {
  readonly marked: readonly Task[];
  readonly state: WorkspaceState;
  readonly onMarkAll: () => void;
  readonly onClear: () => void;
}

/** A button that acts at once. */
function Action(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
}): ReactElement {
  return (
    <button type="button" className="bulk-action" onClick={props.onPress}>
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
    <div className="bulk-bar" role="toolbar" aria-label="Bulk Actions">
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
          onPress={() => {
            apply((context) => bulkComplete(context, marked));
          }}
        />
        <Menu {...menu} icon="calendar" label="Schedule" title="Schedule" wide>
          {() => (
            <DatePicker
              label="Due Date"
              value={marked.find((task) => task.due !== null)?.due ?? null}
              timed={false}
              repeats
              none="No Date"
              onPick={(change) => {
                apply((context) => bulkDue(context, marked, change));
              }}
            />
          )}
        </Menu>
        <Menu {...menu} icon="flag" label="Priority" title="Priority">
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
        <Menu {...menu} icon="folder" label="Move" title="Move To">
          {() => (
            <Choices
              items={projectChoices(state).map(({ id, name }) => [id, name])}
              onChoose={(projectId) => {
                apply((context) => bulkMove(context, marked, projectId));
              }}
            />
          )}
        </Menu>
        <Menu {...menu} icon="tag" label="Label" title="Add a Label">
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
          onPress={() => {
            apply((context) => bulkDelete(context, marked));
          }}
        />
      </div>
    </div>
  );
}
