/** @file What can be done with a view, for its More button and for the menu of its link: rename, move, archive, delete. */

import type { ReactElement } from "react";

import type { Label, Project } from "@waymark/core";
import { live, type WorkspaceState } from "@waymark/sync";

import {
  addProject,
  addSection,
  deleteLabel,
  hashOf,
  holdsProjects,
  homeView,
  isOwner,
  isPersonal,
  labelName,
  mayEdit,
  ownFilter,
  placeInside,
  projectsAround,
  rename,
  renameLabel,
  setArchived,
  setHomeView,
  toggleFavorite,
  trash,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { isHere, leaveView } from "./leave-view.js";
import { ListItems } from "./list-menu.js";
import {
  DeleteTeam,
  OfferSelect,
  PlaceSelect,
  TeamItems,
} from "./team-actions.js";

/** What the menu is about. */
export interface MoreProps {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  /** The project the view lists: a project of its own, or the Inbox. */
  readonly project: Project | null;
  /** The label meant, where several have the view's name. */
  readonly labelId?: string | undefined;
  /** Edit the project as text; left out where the project is not on screen. */
  readonly onEditText?: () => void;
  /** Add from a template; left out where the project is not on screen. */
  readonly onTemplate?: () => void;
}

/** What every group of menu items needs. */
interface ItemsProps extends MoreProps {
  readonly close: () => void;
}

/** Something a view can mark as a favorite. */
interface FavoriteTarget {
  readonly kind: "project" | "label" | "view";
  readonly id: string;
  readonly favorite: boolean;
}

/** The label a view is of: the one meant, else the user's own with the name, else a team's. */
function labelOf(
  state: WorkspaceState,
  name: string,
  id?: string,
): Label | undefined {
  const meant = id === undefined ? undefined : state.label.get(id);
  return (
    meant ??
    live(state.label)
      .filter((label) => label.name === name)
      .sort((a, b) => Number(!isPersonal(a)) - Number(!isPersonal(b)))[0]
  );
}

/** The entity a view can mark as a favorite, if any. */
function favoriteTarget({
  state,
  viewRef: ref,
  labelId,
}: MoreProps): FavoriteTarget | null {
  if (ref.kind === "project") {
    const project = state.project.get(ref.id);
    return project === undefined || project.isInbox
      ? null
      : { kind: "project", id: project.id, favorite: project.favorite };
  }
  if (ref.kind === "saved") {
    const view = state.view.get(ref.id);
    return view === undefined
      ? null
      : { kind: "view", id: view.id, favorite: view.favorite };
  }
  if (ref.kind === "label") {
    const label = labelOf(state, ref.name, labelId);
    return label === undefined
      ? null
      : { kind: "label", id: label.id, favorite: label.favorite };
  }
  return null;
}

/** Whether a view can become the home view and is not it yet. */
function canBeHome(state: WorkspaceState, ref: ViewRef): boolean {
  return (
    ref.kind !== "query" &&
    ref.kind !== "trash" &&
    homeView(state) !== hashOf(ref)
  );
}

/** Where the view shows up: favorites, home, and the team it is offered to. */
function PlaceItems(props: ItemsProps): ReactElement {
  const controller = useController();
  const { state, viewRef, close } = props;
  const target = favoriteTarget(props);
  return (
    <>
      {target === null ? null : (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            controller.run(
              toggleFavorite(controller.context(), target.kind, target.id),
              target.favorite ? "Removed from favorites" : "Added to favorites",
              { silent: true },
            );
            close();
          }}
        >
          {target.favorite ? "Unfavorite" : "Favorite"}
        </button>
      )}
      {canBeHome(state, viewRef) ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            controller.run(
              setHomeView(controller.context(), hashOf(viewRef)),
              "Set as home view",
            );
            close();
          }}
        >
          Set as home
        </button>
      ) : null}
      {target === null || target.kind === "project" ? null : (
        <OfferSelect kind={target.kind} id={target.id} state={state} />
      )}
    </>
  );
}

/** Rename or delete a filter. */
function FilterItems(
  props: ItemsProps & { readonly id: string },
): ReactElement | null {
  const controller = useController();
  const { id, state, close } = props;
  const filter = ownFilter({ state }, id);
  if (filter === null) {
    return null;
  }
  return (
    <div className="menu-part">
      <InlineInput
        label="Rename"
        className="menu-item"
        placeholder="Filter name"
        inUse
        initial={filter.name}
        onSubmit={(name) => {
          controller.run(
            rename(controller.context(), "view", id, name),
            "Renamed filter",
          );
          close();
        }}
      />
      <button
        type="button"
        className="menu-item danger"
        onClick={() => {
          if (
            controller.run(
              trash(controller.context(), "view", id),
              `Deleted ${filter.name}`,
            )
          ) {
            leaveView(controller, props.viewRef);
          }
          close();
        }}
      >
        Delete filter
      </button>
    </div>
  );
}

/** Whether another label has a name, the user's own or a team's. Tasks would mix up the two. */
function isTaken(state: WorkspaceState, name: string, id: string): boolean {
  return live(state.label).some(
    (other) =>
      other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
  );
}

/** Rename or delete a label, along with its name on the tasks that have it. */
function LabelItems(
  props: ItemsProps & { readonly name: string },
): ReactElement | null {
  const controller = useController();
  const { state, close } = props;
  const label = labelOf(state, props.name, props.labelId);
  if (
    label === undefined ||
    !mayEdit(state, label.teamId ?? null) ||
    // A page shows every label with its name, so it does not say which one is meant.
    (props.labelId === undefined && isTaken(state, label.name, label.id))
  ) {
    return null;
  }
  return (
    <div className="menu-part">
      <InlineInput
        label="Rename"
        className="menu-item"
        placeholder="Label name"
        inUse
        initial={label.name}
        onSubmit={(typed) => {
          const name = labelName(typed);
          if (name === null) {
            controller.notify("A label is one word without spaces.");
            return;
          }
          if (isTaken(state, name, label.id)) {
            controller.notify(`There is already a label named @${name}.`);
            return;
          }
          const here = isHere(props.viewRef);
          if (
            controller.run(
              renameLabel(controller.context(), label, name),
              `Renamed @${label.name} to @${name}`,
            ) &&
            here
          ) {
            controller.navigate({ kind: "label", name });
          }
          close();
        }}
      />
      <button
        type="button"
        className="menu-item danger"
        onClick={() => {
          if (
            controller.run(
              deleteLabel(controller.context(), label),
              `Deleted @${label.name}, also from its tasks`,
            )
          ) {
            leaveView(controller, props.viewRef);
          }
          close();
        }}
      >
        Delete label
      </button>
    </div>
  );
}

/** Change the project itself: its sections, name, place, and text. */
function ProjectItems(
  props: ItemsProps & { readonly project: Project },
): ReactElement {
  const controller = useController();
  const { project, state, close } = props;
  const { id, name, isInbox } = project;
  const { onEditText } = props;
  const open = project.archivedAt === null;
  return (
    <>
      {open ? (
        <InlineInput
          label="Add section"
          className="menu-item"
          placeholder="Section name"
          onSubmit={(text) => {
            controller.run(
              addSection(controller.context(), id, text),
              "Added section",
            );
            close();
          }}
        />
      ) : null}
      {isInbox ? null : (
        <InlineInput
          label="Rename"
          className="menu-item"
          placeholder="Project name"
          initial={name}
          onSubmit={(text) => {
            controller.run(
              rename(controller.context(), "project", id, text),
              "Renamed project",
            );
            close();
          }}
        />
      )}
      {open && onEditText !== undefined ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            close();
            onEditText();
          }}
        >
          Edit as text
        </button>
      ) : null}
      {holdsProjects(state, project) ? (
        <InlineInput
          label="Add a project inside"
          className="menu-item"
          placeholder="Project name"
          onSubmit={(text) => {
            controller.run(
              addProject(controller.context(), text, id),
              `Added a project inside ${name}`,
            );
            close();
          }}
        />
      ) : null}
      {isInbox ? null : <InsideSelect project={project} state={state} />}
      {isInbox ? null : <PlaceSelect project={project} state={state} />}
    </>
  );
}

/** Choose the project that one of the user's own is inside; absent when there is none to choose. */
function InsideSelect(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { project, state } = props;
  const around = projectsAround(state, project);
  if (!isPersonal(project) || around.length === 0) {
    return null;
  }
  return (
    <label className="menu-field">
      <span>Inside</span>
      <select
        className="place"
        title="The project this one is listed under"
        value={project.parentId ?? ""}
        onChange={(event) => {
          const parent = state.project.get(event.target.value);
          controller.run(
            placeInside(controller.context(), project, parent?.id ?? null),
            parent === undefined
              ? `Moved ${project.name} out`
              : `Moved ${project.name} into ${parent.name}`,
          );
        }}
      >
        <option value="">No project</option>
        {around.map(({ project: other, depth }) => (
          <option key={other.id} value={other.id}>
            {`${"\u2003".repeat(depth)}${other.name}`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Archive or delete a project. */
function EndingItems(props: {
  readonly project: Project;
  readonly close: () => void;
}): ReactElement {
  const controller = useController();
  const { project, close } = props;
  return (
    <div className="menu-part">
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          const archived = project.archivedAt === null;
          controller.run(
            setArchived(controller.context(), project.id, archived),
            archived
              ? `Archived ${project.name}`
              : `Unarchived ${project.name}`,
          );
          close();
        }}
      >
        {project.archivedAt === null ? "Archive" : "Unarchive"}
      </button>
      <button
        type="button"
        className="menu-item danger"
        onClick={() => {
          if (
            controller.run(
              trash(controller.context(), "project", project.id),
              `Deleted ${project.name}`,
            )
          ) {
            leaveView(controller, { kind: "project", id: project.id });
          }
          close();
        }}
      >
        Delete project
      </button>
    </div>
  );
}

/** A link to what happened in a project or team. */
function HistoryItem(props: { readonly id: string }): ReactElement {
  return (
    <a
      className="menu-item"
      href={hashOf({ kind: "history", of: "project", id: props.id })}
    >
      History
    </a>
  );
}

/** Whether the reader may archive or delete a project. */
export function mayEnd(state: WorkspaceState, project: Project): boolean {
  // A team's editors share the shelf; a project shared by itself is its owner's to end.
  return (
    !project.isInbox &&
    mayEdit(state, project.id) &&
    (isOwner(state, project.id) || (project.teamId ?? null) !== null)
  );
}

/** Everything under More for a project or the Inbox. */
function ProjectParts(
  props: ItemsProps & { readonly project: Project },
): ReactElement {
  const { project, state, close } = props;
  return (
    <>
      <div className="menu-part">
        {mayEdit(state, project.id) ? <ProjectItems {...props} /> : null}
        {project.isInbox ? null : <HistoryItem id={project.id} />}
      </div>
      <div className="menu-part">
        <ListItems
          project={project}
          state={state}
          close={close}
          onTemplate={props.onTemplate}
        />
      </div>
      {mayEnd(state, project) ? (
        <EndingItems project={project} close={close} />
      ) : null}
    </>
  );
}

/** Everything under More for a team. */
function TeamParts(
  props: ItemsProps & { readonly teamId: string },
): ReactElement {
  const { teamId, state, close } = props;
  return (
    <>
      <div className="menu-part">
        <TeamItems teamId={teamId} state={state} close={close} />
        <HistoryItem id={teamId} />
      </div>
      <DeleteTeam teamId={teamId} state={state} close={close} />
    </>
  );
}

/** Whether there is anything to do with a view besides reading it. */
export function hasMore(props: MoreProps): boolean {
  return (
    favoriteTarget(props) !== null ||
    canBeHome(props.state, props.viewRef) ||
    props.project !== null ||
    props.viewRef.kind === "team"
  );
}

/** Everything that can be done with a view, for its More button and for the menu of its link. */
export function MoreItems(props: ItemsProps): ReactElement {
  const { viewRef, state, project } = props;
  return (
    <>
      {favoriteTarget(props) !== null || canBeHome(state, viewRef) ? (
        <div className="menu-part">
          <PlaceItems {...props} />
        </div>
      ) : null}
      {viewRef.kind === "saved" ? (
        <FilterItems {...props} id={viewRef.id} />
      ) : null}
      {viewRef.kind === "label" ? (
        <LabelItems {...props} name={viewRef.name} />
      ) : null}
      {project === null ? null : <ProjectParts {...props} project={project} />}
      {viewRef.kind === "team" ? (
        <TeamParts {...props} teamId={viewRef.id} />
      ) : null}
    </>
  );
}
