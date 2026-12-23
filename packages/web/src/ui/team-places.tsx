/** @file What belongs to a team, listed in the sidebar and on the Browse page. */

import type { ReactElement } from "react";

import type { Project, Team } from "@waymark/core";

import {
  addProject,
  contentsOfTeam,
  hashOf,
  mayEdit,
  toggleFold,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import type { PlaceItem } from "./place-drops.js";
import { FoldMark, NavLink, type PlacesProps } from "./place-lists.js";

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
        controller.run(toggleFold(controller.context(), kind, id), null);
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
  const mine = mayEdit(props.state, props.teamId);
  const itemProps = (
    kind: PlaceItem["kind"],
    id: string,
  ): { item: PlaceItem; grip: boolean; fixed: boolean } => ({
    item: { kind, id },
    grip: mine && props.browsing === true,
    fixed: !mine,
  });
  const { loose, shelves, labels, views } = contentsOfTeam(
    props.state,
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
          <Fold
            kind="folder"
            id={folder.id}
            name={folder.name}
            collapsed={folder.collapsed}
          />
          {folder.collapsed || projects.length === 0 ? null : (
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
  return mayEdit(props.state, props.teamId) ? (
    <InlineInput
      label="New Project"
      face="+"
      className="quiet plus"
      placeholder="Project name"
      onSubmit={(name) => {
        controller.run(
          addProject(controller.context(), name, null, props.teamId),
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
  const active = hashOf(to) === hashOf(props.current);
  return (
    <nav aria-label={team.name}>
      <h2 className="nav-heading team-heading">
        <Fold
          kind="team"
          id={team.id}
          name={team.name}
          collapsed={team.collapsed}
        />
        <a
          href={hashOf(to)}
          className={active ? "active" : undefined}
          aria-current={active ? "page" : undefined}
        >
          {team.name}
        </a>
        <AddToTeam {...props} teamId={team.id} />
      </h2>
      {team.collapsed ? null : <TeamPlaces {...props} teamId={team.id} />}
    </nav>
  );
}

/** One team on the Browse page. */
export function BrowseTeam(
  props: PlacesProps & { readonly team: Team },
): ReactElement {
  const { team } = props;
  return (
    <section aria-label={team.name}>
      <h2 className="group-heading nav-heading team-heading">
        <a href={hashOf({ kind: "team", id: team.id })}>{team.name}</a>
        <AddToTeam {...props} teamId={team.id} />
      </h2>
      <TeamPlaces {...props} teamId={team.id} />
    </section>
  );
}
