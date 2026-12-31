/** @file The Display menu: grouping, sorting, and completed tasks, saved per view. */

import { COLUMNS, type Grouping, type Sorting } from "@waymark/core";
import type { ReactElement } from "react";

import {
  SettingActions,
  TableColumns,
  type DisplayOptions,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Menu } from "./Menu.tsx";

const GROUPINGS: readonly (readonly [Grouping, string])[] = [
  ["default", "View Default"],
  ["none", "None"],
  ["date", "Date"],
  ["priority", "Priority"],
  ["project", "Project"],
  ["label", "Label"],
  ["assignee", "Assignee"],
];

const SORTINGS: readonly (readonly [Sorting, string])[] = [
  ["default", "View Default"],
  ["smart", "Date"],
  ["priority", "Priority"],
  ["name", "Name"],
  ["created", "Date Added"],
  ["manual", "Manual"],
];

/** Display menu settings. */
export interface DisplayMenuProps {
  /** The key the options are saved under. */
  readonly viewKey: string;
  readonly options: DisplayOptions;
}

/** A labeled select. */
function Choice<T extends string>(props: {
  readonly label: string;
  readonly tip: string;
  readonly value: T;
  readonly choices: readonly (readonly [T, string])[];
  readonly disabled?: boolean;
  readonly onChange: (value: T) => void;
}): ReactElement {
  return (
    <label className="field" title={props.tip}>
      <span>{props.label}</span>
      <select
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => {
          const picked = props.choices.find(
            ([value]) => value === event.target.value,
          );
          if (picked !== undefined) {
            props.onChange(picked[0]);
          }
        }}
      >
        {props.choices.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Which columns the table shows. */
function Columns(props: {
  readonly columns: DisplayOptions["columns"];
  readonly onChange: (columns: DisplayOptions["columns"]) => void;
}): ReactElement {
  return (
    <fieldset className="columns">
      <legend>Columns</legend>
      {COLUMNS.map((column) => (
        <label key={column} className="toggle">
          <input
            type="checkbox"
            checked={props.columns.includes(column)}
            onChange={() => {
              props.onChange(TableColumns.toggle(props.columns, column));
            }}
          />
          {TableColumns.columnNames[column]}
        </label>
      ))}
    </fieldset>
  );
}

/** The Display button and its options; every change applies and saves at once (P3). */
export function DisplayMenu(props: DisplayMenuProps): ReactElement {
  const controller = useController();
  const { options } = props;
  const save = (changes: Partial<DisplayOptions>): void => {
    controller.run(
      new SettingActions(controller.context()).setDisplay(
        props.viewKey,
        changes,
      ),
      "Changed display options",
      { silent: true },
    );
  };
  return (
    <Menu label="Display" title="Display Options" name="display" sign="gear">
      {() => (
        <div className="menu-options">
          <Choice
            label="Layout"
            tip="A list, a board, a table, or a calendar."
            value={options.layout}
            choices={[
              ["list", "List"],
              ["board", "Board"],
              ["table", "Table"],
              ["day", "Calendar Day"],
              ["week", "Calendar Week"],
              ["month", "Calendar Month"],
            ]}
            onChange={(layout) => {
              save({ layout });
            }}
          />
          <Choice
            label="Group By"
            tip="Split the list under headings."
            value={options.grouping}
            // Without shared projects every task is the user's own.
            choices={GROUPINGS.filter(
              ([grouping]) =>
                grouping !== "assignee" ||
                options.grouping === "assignee" ||
                controller.context().state.member.size > 0,
            )}
            onChange={(grouping) => {
              save({ grouping });
            }}
          />
          <Choice
            label="Sort By"
            tip="How tasks are ordered."
            value={options.sorting}
            choices={SORTINGS}
            onChange={(sorting) => {
              save({ sorting });
            }}
          />
          <Choice
            label="Direction"
            tip="Ascending or descending."
            value={options.descending ? "descending" : "ascending"}
            choices={[
              ["ascending", "Ascending"],
              ["descending", "Descending"],
            ]}
            disabled={options.sorting === "default"}
            onChange={(direction) => {
              save({ descending: direction === "descending" });
            }}
          />
          <label
            className="toggle"
            title="Show completed tasks in the list too."
          >
            <input
              type="checkbox"
              checked={options.showCompleted}
              onChange={(event) => {
                save({ showCompleted: event.target.checked });
              }}
            />
            Show Completed
          </label>
          {options.layout === "table" ? (
            <Columns
              columns={options.columns}
              onChange={(columns) => {
                save({ columns });
              }}
            />
          ) : null}
        </div>
      )}
    </Menu>
  );
}
