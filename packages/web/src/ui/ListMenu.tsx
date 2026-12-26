/** @file Menu items for a project's list: keep it as a template, add one to it, and CSV files in and out. */

import { ValidationError } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  BulkActions,
  Starters,
  TemplateActions,
  TemplateLists,
  TemplateText,
  ViewContents,
} from "../workspace/index.ts";
import { useController, type Controller } from "./Controller.tsx";
import { Downloads } from "./downloads.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { InlineInput } from "./InlineInput.tsx";

/** The project a menu is for. */
interface ListMenuProps {
  readonly project: { readonly id: string; readonly name: string };
  readonly state: WorkspaceState;
}

/** Adds the tasks of a CSV file to a project. */
class CsvFiles {
  /** The largest file to read, in bytes; enough for thousands of tasks. */
  static readonly #maxFile = 1_000_000;

  /** Add a CSV file's tasks to a project, and say how it went. */
  static async addTo(
    controller: Controller,
    projectId: string,
    file: File,
  ): Promise<void> {
    if (file.size > CsvFiles.#maxFile) {
      controller.notify("That file is too large to import. The limit is 1 MB.");
      return;
    }
    const text = await file.text();
    try {
      const { commands, tasks, skipped } = new TemplateActions(
        controller.context(),
      ).importCsv(projectId, text);
      const problem = TemplateText.problemWith(commands);
      if (problem !== null) {
        controller.notify(`Nothing was imported. ${problem}`);
      } else if (commands.length === 0) {
        controller.notify("That file has no tasks to import.");
      } else {
        const left =
          skipped === 0
            ? ""
            : `; left out ${String(skipped)} ${skipped === 1 ? "line" : "lines"} that held no task`;
        controller.run(
          commands,
          `Imported ${BulkActions.countOf(tasks)}${left}`,
        );
      }
    } catch (error: unknown) {
      if (!(error instanceof ValidationError)) {
        throw error;
      }
      controller.notify(`${error.message}.`);
    }
  }
}

/** Choose a template and its first day, and add its tasks to the project. */
export function FromTemplate(
  props: ListMenuProps & { readonly onClose: () => void },
): ReactElement {
  const controller = useController();
  const { project, state, onClose } = props;
  const first = useFocusOnMount<HTMLSelectElement>();
  const own = new TemplateLists(state).all();
  const choices = [
    ...own.map(({ id, name, rows }) => ({ key: id, name, rows })),
    ...Starters.all.map(({ name, rows }) => ({ key: `+${name}`, name, rows })),
  ];
  const [key, setKey] = useState(choices[0]?.key ?? "");
  const [start, setStart] = useState(() =>
    TemplateText.usualStart(controller.context()),
  );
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
            new TemplateActions(controller.context()).addTo(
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
            {Starters.all.map(({ name }) => (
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
              void CsvFiles.addTo(controller, props.projectId, file);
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
          const commands = new TemplateActions(controller.context()).save(
            project.id,
            name,
          );
          const problem = TemplateText.problemWith(commands);
          if (problem === null) {
            controller.run(commands, `Saved ${name} as a template`);
          } else {
            controller.notify(`Not saved. ${problem}`);
          }
          close();
        }}
      />
      {new ViewContents(state).areTakenBy(project.id) ? (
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
          Downloads.text(
            `${project.name}.csv`,
            "text/csv;charset=utf-8",
            new TemplateLists(controller.context().state).csvOf(project.id),
          );
          close();
        }}
      >
        Export open tasks as CSV
      </button>
    </>
  );
}
