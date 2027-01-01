/** @file What belongs to a team, listed in the sidebar. */

import type { Project, Team } from "@waymark/core";
import type { ReactElement } from "react";

import {
  People,
  ProjectActions,
  Routes,
  TeamActions,
  Teams,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { FoldMark } from "./Icons.tsx";
import { InlineInput } from "./InlineInput.tsx";
import type { PlaceItem } from "./place-drags.ts";
import { NavLink, type PlacesProps } from "./PlaceLists.tsx";

/** A button that folds or unfolds a team or folder. */
function Fold(props: {
  readonly kind: "team" | "folder";
  readonly id: string;
  readonly name: string;
  readonly collapsed: boolean;
}): ReactElement {
  const controller = useController();
  const { kind, id, name, collapsed } = props;
  return (
    <button
      type="button"
      className="fold"
      aria-expanded={!collapsed}
      aria-label={kind === "team" ? `Show What Is in ${name}` : name}
      onClick={() => {
        controller.run(
          new TeamActions(controller.context()).toggleFold(kind, id),
          null,
        );
      }}
    >
      <FoldMark folded={collapsed} />
      {kind === "folder" ? <span>{name}</span> : null}
    </button>
  );
}

/** Everything in a team: loose projects, folders, then its filters and labels. */
function TeamPlaces(
  props: PlacesProps & { readonly teamId: string },
): ReactElement {
  const { current } = props;
  // Everyone in a team sees one order, which its editors choose.
  const mine = new People(props.state).mayEdit(props.teamId);
  const itemProps = (
    kind: PlaceItem["kind"],
    id: string,
  ): { item: PlaceItem; fixed: boolean } => ({
    item: { kind, id },
    fixed: !mine,
  });
  const { loose, shelves, labels, views } = new Teams(props.state).contentsOf(
    props.teamId,
  );
  const link = (project: Project, depth: number): ReactElement => (
    <NavLink
      key={project.id}
      to={{ kind: "project", id: project.id }}
      current={current}
      label={project.name}
      depth={depth}
      {...itemProps("project", project.id)}
    />
  );
  return (
    <ul>
      {loose.map((project) => link(project, 0))}
      {shelves.map(({ folder, projects }) => (
        <li key={folder.id}>
          {props.isWhole === true ? (
            <span className="fold">{folder.name}</span>
          ) : (
            <Fold
              kind="folder"
              id={folder.id}
              name={folder.name}
              collapsed={folder.collapsed}
            />
          )}
          {(folder.collapsed && props.isWhole !== true) ||
          projects.length === 0 ? null : (
            <ul>{projects.map((project) => link(project, 1))}</ul>
          )}
        </li>
      ))}
      {views.map((view) => (
        <NavLink
          key={view.id}
          to={{ kind: "saved", id: view.id }}
          current={current}
          label={view.name}
          {...itemProps("view", view.id)}
        />
      ))}
      {labels.map((label) => (
        <NavLink
          key={label.id}
          to={{ kind: "label", name: label.name }}
          current={current}
          label={`@${label.name}`}
          {...itemProps("label", label.id)}
        />
      ))}
    </ul>
  );
}

/** A button that adds a project to a team, for those who may. */
function AddToTeam(
  props: PlacesProps & { readonly teamId: string },
): ReactElement | null {
  const controller = useController();
  return new People(props.state).mayEdit(props.teamId) ? (
    <InlineInput
      label="New Project"
      face="+"
      className="quiet plus"
      placeholder="Project name"
      onSubmit={(name) => {
        controller.run(
          new ProjectActions(controller.context()).add(
            name,
            null,
            props.teamId,
          ),
          "Added project",
          { silent: true },
        );
      }}
    />
  ) : null;
}

/** One team in the sidebar, which folds away. */
export function TeamSection(
  props: PlacesProps & { readonly team: Team },
): ReactElement {
  const { team } = props;
  const to: ViewRef = { kind: "team", id: team.id };
  const active = Routes.hashOf(to) === Routes.hashOf(props.current);
  return (
    <nav aria-label={team.name}>
      <h2 className="nav-heading team-heading">
        {props.isWhole === true ? null : (
          <Fold
            kind="team"
            id={team.id}
            name={team.name}
            collapsed={team.collapsed}
          />
        )}
        <a
          href={Routes.hashOf(to)}
          className={active ? "active" : undefined}
          aria-current={active ? "page" : undefined}
        >
          {team.name}
        </a>
        <AddToTeam {...props} teamId={team.id} />
      </h2>
      {team.collapsed && props.isWhole !== true ? null : (
        <TeamPlaces {...props} teamId={team.id} />
      )}
    </nav>
  );
}
