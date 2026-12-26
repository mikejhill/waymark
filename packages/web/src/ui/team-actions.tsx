/** @file The team view's controls: sharing, folders, and projects, and where a project, label, or view belongs. */

import type { Project } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  addFolder,
  ProjectActions,
  contentsOfTeam,
  isOwner,
  mayEdit,
  moveProject,
  offerToTeam,
  placeOf,
  placesFor,
  EntityActions,
  teamsOf,
} from "../workspace/index.ts";
import { useController, type Controller } from "./controller.ts";
import { InlineInput } from "./inline-input.tsx";
import { leaveView } from "./leave-view.ts";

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

/** Fill or rename a team. */
export function TeamItems(props: {
  readonly teamId: string;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { state, close } = props;
  const team = state.team.get(props.teamId);
  if (team === undefined || !mayEdit(state, team.id)) {
    return null;
  }
  const { id, name } = team;
  return (
    <>
      <InlineInput
        label="Add project"
        className="menu-item"
        placeholder="Project name"
        onSubmit={(text) => {
          controller.run(
            new ProjectActions(controller.context()).add(text, null, id),
            "Added project",
          );
          close();
        }}
      />
      <InlineInput
        label="Add folder"
        className="menu-item"
        placeholder="Folder name"
        onSubmit={(text) => {
          controller.run(
            addFolder(controller.context(), id, text),
            "Added folder",
          );
          close();
        }}
      />
      <InlineInput
        label="Rename"
        className="menu-item"
        placeholder="Team name"
        initial={name}
        onSubmit={(text) => {
          controller.run(
            new EntityActions(controller.context()).rename("team", id, text),
            "Renamed team",
          );
          close();
        }}
      />
    </>
  );
}

/** Delete a team, for its owner. */
export function DeleteTeam(props: {
  readonly close: () => void;
  readonly teamId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const team = props.state.team.get(props.teamId);
  if (team === undefined || !isOwner(props.state, team.id)) {
    return null;
  }
  return (
    <div className="menu-part">
      <button
        type="button"
        className="menu-item danger"
        onClick={() => {
          if (
            controller.run(
              new EntityActions(controller.context()).trash("team", team.id),
              `Deleted ${team.name} and everything in it`,
            )
          ) {
            leaveView(controller, { kind: "team", id: team.id });
          }
          props.close();
        }}
      >
        Delete team
      </button>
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
                new EntityActions(controller.context()).rename(
                  "folder",
                  folder.id,
                  text,
                ),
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
                new EntityActions(controller.context()).trash(
                  "folder",
                  folder.id,
                ),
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
