/** @file Menu items for a project's list: keep it as a template, add one to it, and CSV files in and out. */

import { useState, type ReactElement } from "react";

import { ValidationError } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  acceptsTasks,
  addFromTemplate,
  countOf,
  importCsv,
  problemWith,
  projectCsv,
  saveAsTemplate,
  STARTERS,
  templatesOf,
  usualStart,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { downloadText } from "./download.js";
import { useFocusOnMount } from "./focus.js";
import { InlineInput } from "./inline-input.js";

/** The project a menu is for. */
interface ListMenuProps {
  readonly project: { readonly id: string; readonly name: string };
  readonly state: WorkspaceState;
}

/** The largest file to read, in bytes; enough for thousands of tasks. */
const MAX_FILE = 1_000_000;

/** Add a CSV file's tasks to a project, and say how it went. */
async function importFile(
  controller: Controller,
  projectId: string,
  file: File,
): Promise<void> {
  if (file.size > MAX_FILE) {
    controller.notify("That file is too large to import. The limit is 1 MB.");
    return;
  }
  const text = await file.text();
  try {
    const { commands, tasks, skipped } = importCsv(
      controller.context(),
      projectId,
      text,
    );
    const problem = problemWith(commands);
    if (problem !== null) {
      controller.notify(`Nothing was imported. ${problem}`);
    } else if (commands.length === 0) {
      controller.notify("That file has no tasks to import.");
    } else {
      const left =
        skipped === 0
          ? ""
          : `; left out ${String(skipped)} ${skipped === 1 ? "line" : "lines"} that held no task`;
      controller.run(commands, `Imported ${countOf(tasks)}${left}`);
    }
  } catch (error: unknown) {
    if (!(error instanceof ValidationError)) {
      throw error;
    }
    controller.notify(`${error.message}.`);
  }
}

/** Choose a template and its first day, and add its tasks to the project. */
export function FromTemplate(
  props: ListMenuProps & { readonly onClose: () => void },
): ReactElement {
  const controller = useController();
  const { project, state, onClose } = props;
  const first = useFocusOnMount<HTMLSelectElement>();
  const own = templatesOf(state);
  const choices = [
    ...own.map(({ id, name, rows }) => ({ key: id, name, rows })),
    ...STARTERS.map(({ name, rows }) => ({ key: `+${name}`, name, rows })),
  ];
  const [key, setKey] = useState(choices[0]?.key ?? "");
  const [start, setStart] = useState(() => usualStart(controller.context()));
  const chosen = choices.find((choice) => choice.key === key);
  return (
    <form
      className="inline-form start-form"
      aria-label="Add from Template"
      onSubmit={(event) => {
        event.preventDefault();
        if (
          chosen !== undefined &&
          controller.run(
            addFromTemplate(
              controller.context(),
              project.id,
              chosen.rows,
              start,
            ),
            `Added ${chosen.name} to ${project.name}`,
          )
        ) {
          onClose();
        }
      }}
    >
      <label className="field">
        <span>Template</span>
        <select
          ref={first}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
          }}
        >
          {own.length === 0 ? null : (
            <optgroup label="Your Templates">
              {own.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Starters">
            {STARTERS.map(({ name }) => (
              <option key={name} value={`+${name}`}>
                {name}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label className="field">
        <span>First Day</span>
        <input
          type="date"
          required
          value={start}
          onChange={(event) => {
            setStart(event.target.value);
          }}
        />
      </label>
      <button type="submit" className="primary">
        Add Tasks
      </button>
      <button type="button" className="quiet" onClick={onClose}>
        Cancel
      </button>
    </form>
  );
}

/** The items that change the project. */
function Additions(props: {
  readonly projectId: string;
  readonly onTemplate: (() => void) | undefined;
  readonly onDone: () => void;
}): ReactElement {
  const controller = useController();
  return (
    <>
      {props.onTemplate === undefined ? null : (
        <button type="button" className="menu-item" onClick={props.onTemplate}>
          Add from template
        </button>
      )}
      <label className="menu-item">
        Import CSV
        <input
          type="file"
          accept=".csv,.tsv,text/csv"
          className="visually-hidden"
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            if (file !== undefined) {
              void importFile(controller, props.projectId, file);
            }
            props.onDone();
          }}
        />
      </label>
    </>
  );
}

/** Templates and CSV files for a project's list. */
export function ListItems(
  props: ListMenuProps & {
    readonly close: () => void;
    readonly onTemplate: (() => void) | undefined;
  },
): ReactElement {
  const controller = useController();
  const { project, state, close, onTemplate } = props;
  return (
    <>
      <InlineInput
        label="Save as template"
        className="menu-item"
        placeholder="Template name"
        initial={project.name}
        onSubmit={(name) => {
          const commands = saveAsTemplate(
            controller.context(),
            project.id,
            name,
          );
          const problem = problemWith(commands);
          if (problem === null) {
            controller.run(commands, `Saved ${name} as a template`);
          } else {
            controller.notify(`Not saved. ${problem}`);
          }
          close();
        }}
      />
      {acceptsTasks(state, project.id) ? (
        <Additions
          projectId={project.id}
          onTemplate={
            onTemplate === undefined
              ? undefined
              : () => {
                  close();
                  onTemplate();
                }
          }
          onDone={close}
        />
      ) : null}
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          downloadText(
            `${project.name}.csv`,
            "text/csv;charset=utf-8",
            projectCsv(controller.context().state, project.id),
          );
          close();
        }}
      >
        Export open tasks as CSV
      </button>
    </>
  );
}
