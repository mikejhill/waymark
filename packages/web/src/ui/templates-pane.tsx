/** @file The Templates screen: start a project from one, and write, change, or share your own. */

import { useState, type ReactElement } from "react";

import type { Template, TemplateRow } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import {
  addTemplate,
  countOf,
  editTemplate,
  mayEdit,
  problemWith,
  rename,
  STARTERS,
  startFromTemplate,
  teamsOf,
  templatesOf,
  templateText,
  trash,
  usualStart,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { OfferSelect } from "./team-actions.js";
import { TextModeDialog } from "./text-mode-dialog.js";

/** Run commands unless the server would turn them down; then say why. */
function runIfValid(
  controller: Controller,
  commands: readonly Command[],
  label: string,
): boolean {
  const problem = problemWith(commands);
  if (problem !== null) {
    controller.notify(`Not saved. ${problem}`);
    return false;
  }
  return controller.run(commands, label);
}

/** Name the new project, pick its first day, and start it. */
function StartForm(props: {
  readonly name: string;
  readonly rows: readonly TemplateRow[];
  readonly state: WorkspaceState;
  readonly teamId: string | null;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const [name, setName] = useState(props.name);
  const [start, setStart] = useState(() =>
    usualStart(controller.context().now),
  );
  const teams = teamsOf(props.state).filter(({ id }) =>
    mayEdit(props.state, id),
  );
  const [teamId, setTeamId] = useState(
    teams.some(({ id }) => id === props.teamId) ? props.teamId : null,
  );
  return (
    <form
      className="start-form"
      aria-label={`Start from ${props.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        const { projectId, commands } = startFromTemplate(
          controller.context(),
          props.rows,
          { name: name.trim(), start, teamId },
        );
        if (runIfValid(controller, commands, `Started ${name.trim()}`)) {
          controller.navigate({ kind: "project", id: projectId });
        }
      }}
    >
      <label className="field">
        <span>Project Name</span>
        <input
          required
          pattern=".*\S.*"
          maxLength={120}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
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
      {teams.length === 0 ? null : (
        <label className="field">
          <span>Place</span>
          <select
            value={teamId ?? ""}
            onChange={(event) => {
              setTeamId(event.target.value === "" ? null : event.target.value);
            }}
          >
            <option value="">Your Projects</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="start-actions">
        <button type="submit" className="primary small">
          Start Project
        </button>
        <button type="button" className="quiet small" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The buttons that change a template of the user's own or a team's. */
function Changes(props: {
  readonly template: Template;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { template, state } = props;
  const [editing, setEditing] = useState(false);
  if (!mayEdit(state, template.teamId ?? null)) {
    return null;
  }
  return (
    <>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          setEditing(true);
        }}
      >
        Edit as Text
      </button>
      <InlineInput
        label="Rename"
        className="quiet small"
        placeholder="Template name"
        initial={template.name}
        onSubmit={(name) => {
          runIfValid(
            controller,
            rename(controller.context(), "template", template.id, name),
            "Renamed template",
          );
        }}
      />
      <OfferSelect kind="template" id={template.id} state={state} />
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          controller.run(
            trash(controller.context(), "template", template.id),
            `Deleted ${template.name}`,
          );
        }}
      >
        Delete
      </button>
      {editing ? (
        <TextModeDialog
          title={`Edit ${template.name}`}
          initial={templateText(template.rows)}
          hint="Dates count from the first day: today is the day you start, and in 3 days is three days later."
          saveLabel={() => "Save"}
          onSave={(text) =>
            runIfValid(
              controller,
              editTemplate(controller.context(), template, text),
              `Edited ${template.name}`,
            )
          }
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

/** One template: what it holds, and a button to start from it. */
function Card(props: {
  readonly name: string;
  readonly rows: readonly TemplateRow[];
  readonly state: WorkspaceState;
  readonly template?: Template;
}): ReactElement {
  const { name, rows, template, state } = props;
  const [starting, setStarting] = useState(false);
  const tasks = rows.filter(({ kind }) => kind === "task").length;
  const team = state.team.get(template?.teamId ?? "")?.name;
  return (
    <li className="template" aria-label={name}>
      <details>
        <summary>
          <span className="template-name">{name}</span>
          <span className="count">
            {countOf(tasks)}
            {team === undefined ? "" : `, ${team}`}
          </span>
        </summary>
        <pre>{templateText(rows)}</pre>
      </details>
      {starting ? (
        <StartForm
          name={name}
          rows={rows}
          state={state}
          teamId={template?.teamId ?? null}
          onClose={() => {
            setStarting(false);
          }}
        />
      ) : (
        <div className="template-actions">
          <button
            type="button"
            className="small"
            onClick={() => {
              setStarting(true);
            }}
          >
            Use Template
          </button>
          {template === undefined ? null : (
            <Changes template={template} state={state} />
          )}
        </div>
      )}
    </li>
  );
}

/** The screen. */
export function TemplatesPane(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { state } = props;
  const templates = templatesOf(state);
  return (
    <main className="view" aria-label="Templates">
      <header className="view-header">
        <h1>Templates</h1>
        <div className="view-actions">
          <InlineInput
            label="New Template"
            className="quiet small"
            placeholder="Template name"
            onSubmit={(name) => {
              runIfValid(
                controller,
                addTemplate(controller.context(), name, ""),
                `Added ${name}; write its tasks with Edit as Text`,
              );
            }}
          />
        </div>
      </header>
      <section className="group" aria-label="Your Templates">
        <h2 className="group-heading">
          <span className="waypoint" aria-hidden="true" />
          <span>Your Templates</span>
        </h2>
        {templates.length === 0 ? (
          <p className="hint template-hint">
            Open a project and choose More, then Save as Template. Its dates are
            kept as days from the first one.
          </p>
        ) : (
          <ul className="templates">
            {templates.map((template) => (
              <Card
                key={template.id}
                name={template.name}
                rows={template.rows}
                template={template}
                state={state}
              />
            ))}
          </ul>
        )}
      </section>
      <section className="group" aria-label="Starters">
        <h2 className="group-heading">
          <span className="waypoint" aria-hidden="true" />
          <span>Starters</span>
        </h2>
        <ul className="templates">
          {STARTERS.map(({ name, rows }) => (
            <Card key={name} name={name} rows={rows} state={state} />
          ))}
        </ul>
      </section>
    </main>
  );
}
