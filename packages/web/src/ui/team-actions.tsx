/** @file The team view's controls: sharing, folders, and projects, and where a project, label, or view belongs. */

import type { ReactElement } from "react";

import type { Project } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import {
  addFolder,
  addProject,
  contentsOfTeam,
  isOwner,
  mayEdit,
  moveProject,
  offerToTeam,
  placeOf,
  placesFor,
  rename,
  teamsOf,
  trash,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { ShareButton } from "./share-dialog.js";

/** Go to the team that some commands just created. */
export function openTeam(
  controller: Controller,
  commands: readonly Command[],
): void {
  for (const command of commands) {
    if (command.type === "put" && command.target.kind === "team") {
      controller.navigate({ kind: "team", id: command.target.value.id });
    }
  }
}

/** Share, rename, fill, or delete a team. */
export function TeamActions(props: {
  readonly teamId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { state } = props;
  const team = state.team.get(props.teamId);
  if (team === undefined) {
    return null;
  }
  const { id, name } = team;
  return (
    <div className="project-actions">
      <ShareButton space={{ kind: "team", id, name }} state={state} />
      {mayEdit(state, id) ? (
        <>
          <InlineInput
            label="Add Project"
            className="quiet small"
            placeholder="Project name"
            onSubmit={(text) => {
              controller.run(
                addProject(controller.context(), text, null, id),
                "Added project",
              );
            }}
          />
          <InlineInput
            label="Add Folder"
            className="quiet small"
            placeholder="Folder name"
            onSubmit={(text) => {
              controller.run(
                addFolder(controller.context(), id, text),
                "Added folder",
              );
            }}
          />
          <InlineInput
            label="Rename"
            className="quiet small"
            placeholder="Team name"
            initial={name}
            onSubmit={(text) => {
              controller.run(
                rename(controller.context(), "team", id, text),
                "Renamed team",
              );
            }}
          />
        </>
      ) : null}
      {isOwner(state, id) ? (
        <button
          type="button"
          className="quiet small danger"
          onClick={() => {
            if (
              controller.run(
                trash(controller.context(), "team", id),
                `Deleted ${name} and everything in it`,
              )
            ) {
              controller.navigate({ kind: "builtin", id: "inbox" });
            }
          }}
        >
          Delete Team
        </button>
      ) : null}
    </div>
  );
}

/** A team's folders, to rename or delete. */
export function TeamFolders(props: {
  readonly teamId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { shelves } = contentsOfTeam(props.state, props.teamId);
  if (shelves.length === 0 || !mayEdit(props.state, props.teamId)) {
    return null;
  }
  return (
    <ul className="team-folders" aria-label="Folders">
      {shelves.map(({ folder, projects }) => (
        <li key={folder.id}>
          <span>{folder.name}</span>
          <span className="count">{String(projects.length)}</span>
          <InlineInput
            label={`Rename ${folder.name}`}
            className="quiet small"
            placeholder="Folder name"
            initial={folder.name}
            onSubmit={(text) => {
              controller.run(
                rename(controller.context(), "folder", folder.id, text),
                "Renamed folder",
              );
            }}
          />
          <button
            type="button"
            className="quiet small"
            title="Its projects stay in the team"
            onClick={() => {
              controller.run(
                trash(controller.context(), "folder", folder.id),
                `Deleted ${folder.name}; its projects are still in the team`,
              );
            }}
          >
            Delete {folder.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Choose the team and folder a project is in; absent when there is nowhere else to go. */
export function PlaceSelect(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { project, state } = props;
  const places = placesFor(state, project);
  if (places.length < 2) {
    return null;
  }
  return (
    <select
      className="place"
      aria-label="Place"
      title="The team and folder this project is in"
      value={placeOf(state, project)}
      onChange={(event) => {
        const place = places.find(({ key }) => key === event.target.value);
        if (place !== undefined) {
          controller.run(
            moveProject(controller.context(), project, place),
            place.teamId === null
              ? `Moved ${project.name} out of its team`
              : `Moved ${project.name} to ${place.label}`,
          );
        }
      }}
    >
      {places.map(({ key, label }) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** Choose the team a label, saved view, or template is offered to; absent when the user cannot change it. */
export function OfferSelect(props: {
  readonly kind: "label" | "view" | "template";
  readonly id: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { kind, id, state } = props;
  const current = state[kind].get(id)?.teamId ?? null;
  const teams = teamsOf(state).filter((team) => mayEdit(state, team.id));
  if (teams.length === 0 || !mayEdit(state, current)) {
    return null;
  }
  return (
    <select
      className="place"
      aria-label="Team"
      title="Who can use this"
      value={current ?? ""}
      onChange={(event) => {
        const team = teams.find((other) => other.id === event.target.value);
        controller.run(
          offerToTeam(controller.context(), kind, id, team?.id ?? null),
          team === undefined
            ? "Only you have this now"
            : `Shared with ${team.name}`,
        );
      }}
    >
      <option value="">Only You</option>
      {teams.map((team) => (
        <option key={team.id} value={team.id}>
          {team.name}
        </option>
      ))}
    </select>
  );
}
