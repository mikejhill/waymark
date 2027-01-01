/** @file The team view's controls: sharing, folders, and projects, and where a project, label, or view belongs. */

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  EntityActions,
  People,
  ProjectActions,
  ProjectPlaces,
  TeamActions,
  Teams,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DeleteItem } from "./DeleteItem.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { ShownView } from "./shown-view.ts";

/** Fill or rename a team. */
export function TeamItems(props: {
  readonly teamId: string;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { state, close } = props;
  const team = state.team.get(props.teamId);
  if (team === undefined || !new People(state).mayEdit(team.id)) {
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
            new TeamActions(controller.context()).addFolder(id, text),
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
  if (team === undefined || !new People(props.state).isOwner(team.id)) {
    return null;
  }
  return (
    <div className="menu-part">
      <DeleteItem
        label="Delete team"
        name={team.name}
        id={team.id}
        commands={() =>
          new EntityActions(controller.context()).trash("team", team.id)
        }
        onKeep={props.close}
        onDelete={() => {
          if (
            controller.run(
              new EntityActions(controller.context()).trash("team", team.id),
              `Deleted ${team.name} and everything in it`,
            )
          ) {
            ShownView.leave(controller, { kind: "team", id: team.id });
          }
          props.close();
        }}
      />
    </div>
  );
}

/** Choose the team and folder a project is in; absent when there is nowhere else to go. */
export function PlaceSelect(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { project, state } = props;
  const places = new ProjectPlaces(state).choicesFor(project);
  if (places.length < 2) {
    return null;
  }
  return (
    <select
      className="place"
      aria-label="Place"
      title="The team and folder this project is in"
      value={new ProjectPlaces(state).of(project)}
      onChange={(event) => {
        const place = places.find(({ key }) => key === event.target.value);
        if (place !== undefined) {
          controller.run(
            new TeamActions(controller.context()).moveProject(project, place),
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
  const teams = new Teams(state)
    .all()
    .filter((team) => new People(state).mayEdit(team.id));
  if (teams.length === 0 || !new People(state).mayEdit(current)) {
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
          new TeamActions(controller.context()).offerToTeam(
            kind,
            id,
            team?.id ?? null,
          ),
          team === undefined
            ? "Only you can use this now"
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
