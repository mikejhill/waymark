/** @file The bulk bar: shown while tasks are marked, it applies one change to all of them. */

import type { ReactElement } from "react";

import { compareKeys, type Priority, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  bulkComplete,
  bulkDelete,
  bulkLabel,
  bulkMove,
  bulkPriority,
  bulkSchedule,
  countOf,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";

/** Bulk bar settings. */
export interface BulkBarProps {
  readonly marked: readonly Task[];
  readonly state: WorkspaceState;
  readonly onMarkAll: () => void;
  readonly onClear: () => void;
}

const PRIORITIES: readonly Priority[] = [1, 2, 3, 4];

/** Live, unarchived projects with the Inbox first. */
function projectChoices(state: WorkspaceState): { id: string; name: string }[] {
  return [...state.project.values()]
    .filter(
      (project) => project.deletedAt === null && project.archivedAt === null,
    )
    .sort((a, b) =>
      a.isInbox === b.isInbox
        ? compareKeys(a.order, b.order)
        : a.isInbox
          ? -1
          : 1,
    )
    .map((project) => ({ id: project.id, name: project.name }));
}

/** The bar. */
export function BulkBar(props: BulkBarProps): ReactElement {
  const controller = useController();
  const { marked } = props;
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
    <div className="bulk-bar" role="toolbar" aria-label="Bulk Actions">
      <span className="bulk-count" role="status">
        {countOf(marked.length)} marked
      </span>
      <button
        type="button"
        className="primary small"
        onClick={() => {
          apply((context) => bulkComplete(context, marked));
        }}
      >
        Complete
      </button>
      <label className="field inline">
        <span>Priority</span>
        <select
          value=""
          onChange={(event) => {
            const priority = PRIORITIES.find(
              (value) => String(value) === event.target.value,
            );
            if (priority !== undefined) {
              apply((context) => bulkPriority(context, marked, priority));
            }
          }}
        >
          <option value="" disabled>
            Set…
          </option>
          {PRIORITIES.map((value) => (
            <option key={value} value={String(value)}>
              Priority {String(value)}
            </option>
          ))}
        </select>
      </label>
      <label className="field inline">
        <span>Move To</span>
        <select
          value=""
          onChange={(event) => {
            const projectId = event.target.value;
            apply((context) => bulkMove(context, marked, projectId));
          }}
        >
          <option value="" disabled>
            Project…
          </option>
          {projectChoices(props.state).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <InlineInput
        label="Schedule"
        className="small"
        placeholder="tomorrow, fri 9am, no date"
        onSubmit={(phrase) => {
          apply((context) => bulkSchedule(context, marked, phrase));
        }}
      />
      <InlineInput
        label="Add Label"
        className="small"
        placeholder="Label name"
        onSubmit={(name) => {
          apply((context) => bulkLabel(context, marked, name));
        }}
      />
      <button
        type="button"
        className="danger small"
        onClick={() => {
          apply((context) => bulkDelete(context, marked));
        }}
      >
        Delete
      </button>
      <span className="bulk-spacer" />
      <button type="button" className="quiet small" onClick={props.onMarkAll}>
        Mark All
      </button>
      <button type="button" className="quiet small" onClick={props.onClear}>
        Clear
      </button>
    </div>
  );
}
