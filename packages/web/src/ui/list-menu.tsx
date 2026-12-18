/** @file A project's More menu: keep it as a template, add one to it, and CSV files in and out. */

import { useEffect, useState, type ReactElement } from "react";

import { ValidationError } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  addFromTemplate,
  countOf,
  importCsv,
  mayEdit,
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
import { Backdrop } from "./overlays.js";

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
function FromTemplateDialog(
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
  const [start, setStart] = useState(() =>
    usualStart(controller.context().now),
  );
  const chosen = choices.find((choice) => choice.key === key);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add from Template"
      >
        <form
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
          <h2>Add from Template</h2>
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
          <div className="dialog-actions">
            <button type="button" className="quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary">
              Add Tasks
            </button>
          </div>
        </form>
      </div>
    </Backdrop>
  );
}

/** The items that change the project. */
function Additions(props: {
  readonly projectId: string;
  readonly onTemplate: () => void;
  readonly onDone: () => void;
}): ReactElement {
  const controller = useController();
  return (
    <>
      <button type="button" className="menu-item" onClick={props.onTemplate}>
        Add from Template
      </button>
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

/** The More button and its menu. */
export function ListMenu(props: ListMenuProps): ReactElement {
  const controller = useController();
  const { project, state } = props;
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const close = (): void => {
    setOpen(false);
  };
  return (
    <div className="display">
      <button
        type="button"
        className="quiet small"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        More
      </button>
      {open ? (
        <div className="display-menu" role="group" aria-label="More">
          <InlineInput
            label="Save as Template"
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
          {mayEdit(state, project.id) ? (
            <Additions
              projectId={project.id}
              onTemplate={() => {
                close();
                setChoosing(true);
              }}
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
            Export Open Tasks as CSV
          </button>
        </div>
      ) : null}
      {choosing ? (
        <FromTemplateDialog
          {...props}
          onClose={() => {
            setChoosing(false);
          }}
        />
      ) : null}
    </div>
  );
}
