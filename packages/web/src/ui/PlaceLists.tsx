/** @file Lists of places: favorites, projects, labels, filters, and the library, for the sidebar. */

import {
  AccountSettings,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";
import { useState, type ReactElement, type ReactNode } from "react";

import {
  LabelNames,
  Ordering,
  Places,
  ProjectActions,
  Routes,
  SidebarActions,
  SidebarParts,
  type SidebarPart,
  type ViewRef,
} from "../workspace/index.ts";
import { useController, type Controller } from "./Controller.tsx";
import { FoldMark, Icon } from "./Icons.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { NewFilter } from "./LaterNewFilter.tsx";
import type { PlaceItem } from "./place-drags.ts";
import { PlaceIcons } from "./place-icons.ts";
import { ProjectMark } from "./PlaceMarks.tsx";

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
}

/** A navigation link to a view. */
export function NavLink(props: NavLinkProps): ReactElement {
  const controller = useController();
  const { to, depth = 0, count = 0 } = props;
  const href = Routes.hashOf(to);
  const active = href === Routes.hashOf(props.current);
  return (
    <li
      className="place-row"
      data-depth={depth}
      {...PlaceRows.markOf(props)}
      style={{
        "--indent": `${String(12 + depth * 14)}px`,
      }}
    >
      <a
        href={href}
        className={`nav-link${active ? " active" : ""}`}
        aria-current={active ? "page" : undefined}
        aria-label={to.kind === "label" ? props.label : undefined}
      >
        {to.kind === "project" ? (
          <ProjectMark id={to.id} state={controller.context().state} />
        ) : (
          <Icon name={PlaceIcons.of(to)} />
        )}
        <span className="nav-name">
          {to.kind === "label" ? props.label.replace(/^@/, "") : props.label}
        </span>
        {count === 0 ? null : <span className="count">{String(count)}</span>}
      </a>
    </li>
  );
}

/** What a list of places needs. */
export interface PlacesProps {
  readonly state: WorkspaceState;
  readonly current: ViewRef;
  /** Whether all of it shows, whatever is folded away in the sidebar. */
  readonly isWhole?: boolean;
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

/** A part of the sidebar: a heading that folds it away, and what is under it. */
function Part(props: PartProps): ReactElement {
  const controller = useController();
  const { part, title, places } = props;
  const isWhole = places.isWhole === true;
  const folded = !isWhole && new SidebarParts(places.state).folded().has(part);
  return (
    <nav aria-label={title}>
      <h2 className="nav-heading">
        {isWhole ? (
          title
        ) : (
          <button
            type="button"
            className="fold"
            aria-expanded={!folded}
            onClick={() => {
              controller.run(
                new SidebarActions(controller.context()).fold(part, !folded),
                null,
              );
            }}
          >
            <FoldMark folded={folded} />
            {title}
          </button>
        )}
        {props.add}
      </h2>
      {props.form}
      {folded ? null : props.children}
    </nav>
  );
}

/** What the rows of the sidebar are, and what is added among them. */
class PlaceRows {
  /** What a row says it is, for dragging it and for its menu. */
  static markOf({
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

  /** Add something to a part of the sidebar, and show the part if it was folded away. */
  static add(
    controller: Controller,
    part: SidebarPart,
    commands: readonly Command[],
    label: string,
  ): void {
    controller.run(
      [
        ...commands,
        ...new SidebarActions(controller.context()).fold(part, false),
      ],
      label,
      { silent: true },
    );
  }
}

/** Favorite projects, labels, and filters, when there are any. */
export function Favorites(props: PlacesProps): ReactElement | null {
  const places = new Places(props.state).favorites();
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
            PlaceRows.add(
              controller,
              "projects",
              new ProjectActions(controller.context()).add(name, null),
              "Added project",
            );
          }}
        />
      }
    >
      <ul>
        {new Ordering(props.state).projectTree().map(({ project, depth }) => (
          <NavLink
            key={project.id}
            to={{ kind: "project", id: project.id }}
            current={props.current}
            label={project.name}
            depth={depth}
            item={{ kind: "project", id: project.id }}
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
            PlaceRows.add(
              controller,
              "labels",
              new LabelNames(controller.context()).add(name.replace(/^@/, "")),
              "Added label",
            );
          }}
        />
      }
    >
      <ul>
        {new Ordering(props.state).ownLabels().map((label) => (
          <NavLink
            key={label.id}
            to={{ kind: "label", name: label.name }}
            current={props.current}
            label={`@${label.name}`}
            item={{ kind: "label", id: label.id }}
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
              PlaceRows.add(controller, "filters", commands, "Added filter");
            }}
            onClose={() => {
              setAdding(false);
            }}
          />
        ) : null
      }
    >
      <ul>
        {new Ordering(props.state).ownFilters().map((view) => (
          <NavLink
            key={view.id}
            to={{ kind: "saved", id: view.id }}
            current={props.current}
            label={view.name}
            item={{ kind: "view", id: view.id }}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Links to what is kept: finished tasks, what happened, templates, and the trash. */
export function LibraryLinks(props: PlacesProps): ReactElement {
  const places: readonly (readonly [ViewRef, string])[] = [
    [{ kind: "completed" }, "Completed"],
    [{ kind: "history", of: "all", id: "" }, "Audit trail"],
    ...(new AccountSettings(props.state).progress()?.on === true
      ? ([[{ kind: "progress" }, "Progress"]] as const)
      : []),
    [{ kind: "templates" }, "Templates"],
    [{ kind: "trash" }, "Trash"],
  ];
  return (
    <ul>
      {places.map(([to, label]) => (
        <NavLink key={label} to={to} current={props.current} label={label} />
      ))}
    </ul>
  );
}

/** What is kept, as a part of the sidebar. */
export function Library(props: PlacesProps): ReactElement {
  return (
    <Part part="library" title="Library" places={props}>
      <LibraryLinks {...props} />
    </Part>
  );
}
