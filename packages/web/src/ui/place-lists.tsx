/** @file Lists of places: favorites, projects, labels, filters, and the library, for the sidebar and the Browse page. */

import {
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  progressSettingOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  addLabel,
  addProject,
  archivedProjects,
  favoritesOf,
  foldedParts,
  foldPart,
  hashOf,
  ownFilters,
  ownLabels,
  projectTree,
  showPart,
  shownParts,
  type SidebarPart,
  type ViewRef,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { Icon } from "./icons.js";
import { InlineInput } from "./inline-input.js";
import { NewFilter } from "./new-filter.js";
import type { PlaceItem } from "./place-drops.js";

/** Link settings. */
interface NavLinkProps {
  readonly to: ViewRef;
  readonly current: ViewRef;
  readonly label: string;
  readonly count?: number;
  readonly depth?: number;
  /** What it is, for a list whose order people choose. */
  readonly item?: PlaceItem;
  /** Whether its place in the list is not for this user to change. */
  readonly fixed?: boolean;
  /** Whether it has a grip to move it by, as well as being dragged by itself. */
  readonly grip?: boolean;
}

/** What a row says it is, for dragging it and for its menu. */
function markOf({
  item,
  fixed,
}: NavLinkProps): Record<string, string | undefined> {
  if (item === undefined) {
    return {};
  }
  const { kind, id } = item;
  return {
    "data-item": fixed === true ? undefined : `${kind}/${id}`,
    "data-label": kind === "label" ? id : undefined,
  };
}

/** A navigation link to a view. */
export function NavLink(props: NavLinkProps): ReactElement {
  const { to, item, depth = 0, count = 0 } = props;
  const href = hashOf(to);
  const active = href === hashOf(props.current);
  return (
    <li
      className="place-row"
      data-depth={depth}
      {...markOf(props)}
      style={
        {
          "--indent": `${String(12 + depth * 14)}px`,
        } as CSSProperties
      }
    >
      <a
        href={href}
        className={`nav-link${active ? " active" : ""}`}
        aria-current={active ? "page" : undefined}
      >
        <span>{props.label}</span>
        {count === 0 ? null : <span className="count">{String(count)}</span>}
      </a>
      {props.grip === true && item !== undefined ? (
        <button
          type="button"
          className="grip"
          aria-label={`Move ${props.label}`}
          title="Drag, or press ↑ or ↓, to move it"
        >
          <Icon name="grip" />
        </button>
      ) : null}
    </li>
  );
}

/** The mark that says whether what is under a heading shows. */
export function FoldMark(props: { readonly folded: boolean }): ReactElement {
  return (
    <span
      className={`fold-mark${props.folded ? " folded" : ""}`}
      aria-hidden="true"
    />
  );
}

/** What a list of places needs, in the sidebar and on the Browse page. */
export interface PlacesProps {
  readonly state: WorkspaceState;
  readonly current: ViewRef;
  /** Whether it stands on the Browse page rather than in the sidebar. */
  readonly browsing?: boolean;
}

/** Part settings. */
interface PartProps {
  readonly part: SidebarPart;
  readonly title: string;
  readonly places: PlacesProps;
  /** The button that adds to it. */
  readonly add?: ReactNode;
  /** What stands between the heading and the list while something is added. */
  readonly form?: ReactNode;
  readonly children: ReactNode;
}

/** A list of places under a heading: one that folds in the sidebar, or one with a box that puts it there. */
function Part(props: PartProps): ReactElement {
  return props.places.browsing === true ? (
    <BrowsePart {...props} />
  ) : (
    <FoldingPart {...props} />
  );
}

/** A part of the sidebar: a heading that folds it away, and what is under it. */
function FoldingPart(props: PartProps): ReactElement {
  const controller = useController();
  const { part, title } = props;
  const folded = foldedParts(props.places.state).has(part);
  return (
    <nav aria-label={title}>
      <h2 className="nav-heading">
        <button
          type="button"
          className="fold"
          aria-expanded={!folded}
          onClick={() => {
            controller.run(foldPart(controller.context(), part, !folded), null);
          }}
        >
          <FoldMark folded={folded} />
          {title}
        </button>
        {props.add}
      </h2>
      {props.form}
      {folded ? null : props.children}
    </nav>
  );
}

/** A part of the Browse page: always open, with a box that says whether the sidebar has it too. */
function BrowsePart(props: PartProps): ReactElement {
  const controller = useController();
  const { part, title } = props;
  const shown = shownParts(props.places.state).has(part);
  return (
    <section aria-label={title}>
      <h2 className="group-heading nav-heading">
        <span>{title}</span>
        {props.add}
      </h2>
      {props.form}
      {props.children}
      <label className="in-sidebar">
        <input
          type="checkbox"
          checked={shown}
          onChange={() => {
            controller.run(showPart(controller.context(), part, !shown), null);
          }}
        />
        <span>
          Show in Sidebar
          <span className="visually-hidden">: {title}</span>
        </span>
      </label>
    </section>
  );
}

/** Add something to a part of the sidebar, and show the part if it was folded away. */
function runIn(
  controller: Controller,
  part: SidebarPart,
  commands: readonly Command[],
  label: string,
): void {
  controller.run(
    [...commands, ...foldPart(controller.context(), part, false)],
    label,
    { silent: true },
  );
}

/** Favorite projects, labels, and filters, when there are any. */
export function Favorites(props: PlacesProps): ReactElement | null {
  const places = favoritesOf(props.state);
  if (places.length === 0) {
    return null;
  }
  return (
    <Part part="favorites" title="Favorites" places={props}>
      <ul>
        {places.map((place) => (
          <NavLink
            key={place.key}
            to={place.ref}
            current={props.current}
            label={place.label}
            {...(place.labelId === undefined
              ? {}
              : { item: { kind: "label", id: place.labelId }, fixed: true })}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Projects with a button to add one. */
export function Projects(props: PlacesProps): ReactElement {
  const controller = useController();
  return (
    <Part
      part="projects"
      title="Projects"
      places={props}
      add={
        <InlineInput
          label="New Project"
          face="+"
          className="quiet plus"
          placeholder="Project name"
          onSubmit={(name) => {
            runIn(
              controller,
              "projects",
              addProject(controller.context(), name, null),
              "Added project",
            );
          }}
        />
      }
    >
      <ul>
        {projectTree(props.state).map(({ project, depth }) => (
          <NavLink
            key={project.id}
            to={{ kind: "project", id: project.id }}
            current={props.current}
            label={project.name}
            depth={depth}
            item={{ kind: "project", id: project.id }}
            grip={props.browsing === true}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Labels outside teams, with a button to add one. */
export function Labels(props: PlacesProps): ReactElement {
  const controller = useController();
  return (
    <Part
      part="labels"
      title="Labels"
      places={props}
      add={
        <InlineInput
          label="New Label"
          face="+"
          className="quiet plus"
          placeholder="Label name"
          onSubmit={(name) => {
            runIn(
              controller,
              "labels",
              addLabel(controller.context(), name.replace(/^@/, "")),
              "Added label",
            );
          }}
        />
      }
    >
      <ul>
        {ownLabels(props.state).map((label) => (
          <NavLink
            key={label.id}
            to={{ kind: "label", name: label.name }}
            current={props.current}
            label={`@${label.name}`}
            item={{ kind: "label", id: label.id }}
            grip={props.browsing === true}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Filters outside teams, with a button to write one. */
export function Filters(props: PlacesProps): ReactElement {
  const controller = useController();
  const [adding, setAdding] = useState(false);
  return (
    <Part
      part="filters"
      title="Filters"
      places={props}
      add={
        adding ? null : (
          <button
            type="button"
            className="quiet plus"
            aria-label="New Filter"
            title="New Filter"
            onClick={() => {
              setAdding(true);
            }}
          >
            +
          </button>
        )
      }
      form={
        adding ? (
          <NewFilter
            onSave={(commands) => {
              runIn(controller, "filters", commands, "Added filter");
            }}
            onClose={() => {
              setAdding(false);
            }}
          />
        ) : null
      }
    >
      <ul>
        {ownFilters(props.state).map((view) => (
          <NavLink
            key={view.id}
            to={{ kind: "saved", id: view.id }}
            current={props.current}
            label={view.name}
            item={{ kind: "view", id: view.id }}
            grip={props.browsing === true}
          />
        ))}
      </ul>
    </Part>
  );
}

/** What is kept: finished tasks, what happened, templates, and the trash. */
export function Library(props: PlacesProps): ReactElement {
  const places: readonly (readonly [ViewRef, string])[] = [
    [{ kind: "completed" }, "Completed"],
    [{ kind: "history", of: "all", id: "" }, "History"],
    ...(progressSettingOf(props.state)?.on === true
      ? ([[{ kind: "progress" }, "Progress"]] as const)
      : []),
    [{ kind: "templates" }, "Templates"],
    [{ kind: "trash" }, "Trash"],
  ];
  return (
    <Part part="library" title="Library" places={props}>
      <ul>
        {places.map(([to, label]) => (
          <NavLink key={label} to={to} current={props.current} label={label} />
        ))}
      </ul>
    </Part>
  );
}

/** Archived projects, the one archived last first; null when there are none. */
export function ArchivedProjects(props: PlacesProps): ReactElement | null {
  const projects = archivedProjects(props.state);
  if (projects.length === 0) {
    return null;
  }
  return (
    <section aria-label="Archived Projects">
      <h2 className="group-heading nav-heading">
        <span>Archived Projects</span>
      </h2>
      <ul>
        {projects.map((project) => (
          <NavLink
            key={project.id}
            to={{ kind: "project", id: project.id }}
            current={props.current}
            label={project.name}
          />
        ))}
      </ul>
    </section>
  );
}
