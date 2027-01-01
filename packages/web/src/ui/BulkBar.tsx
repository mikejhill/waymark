/** @file The bulk bar: shown while tasks are selected, it applies one change to all of them. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  BulkActions,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { BulkEdit } from "./BulkEdit.tsx";
import { useController } from "./Controller.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { Menu } from "./Menu.tsx";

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
          tip="Complete the selected tasks. Key: E"
          onPress={() => {
            apply((context) => new BulkActions(context).complete(marked));
          }}
        />
        <Menu
          className="bulk-action"
          up
          wide
          icon="pencil"
          label="Edit"
          title="Edit"
          name="edit"
          tip="Change the date, priority, project, labels, and more"
        >
          {(close) => (
            <BulkEdit
              marked={marked}
              state={state}
              apply={apply}
              close={close}
              onDone={props.onClear}
            />
          )}
        </Menu>
        <Action
          icon="trash"
          label="Delete"
          tip="Move to the trash. Key: Delete"
          onPress={() => {
            apply((context) => new BulkActions(context).delete(marked));
          }}
        />
      </div>
    </div>
  );
}
