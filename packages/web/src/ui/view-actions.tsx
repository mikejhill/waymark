/** @file The buttons in a view's header: Share and Display, with everything used less often under More. */

import type { ReactElement } from "react";

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  addSection,
  hashOf,
  homeView,
  isOwner,
  mayEdit,
  ownFilter,
  rename,
  setArchived,
  setHomeView,
  toggleFavorite,
  trash,
  type DisplayOptions,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { DisplayMenu } from "./display-menu.js";
import { InlineInput } from "./inline-input.js";
import { ListItems } from "./list-menu.js";
import { Menu } from "./menu.js";
import { ShareMenu } from "./share-menu.js";
import {
  DeleteTeam,
  OfferSelect,
  PlaceSelect,
  TeamItems,
} from "./team-actions.js";

/** Header button settings. */
export interface ViewActionsProps {
  readonly viewRef: ViewRef;
  /** Where display options are saved, or null when the view cannot save them. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  readonly state: WorkspaceState;
  /** The project the view lists: a project of its own, or the Inbox. */
  readonly project: Project | null;
  readonly onEditText: () => void;
  readonly onTemplate: () => void;
}

/** What every group of menu items needs. */
interface ItemsProps extends ViewActionsProps {
  readonly close: () => void;
}

/** Something a view can mark as a favorite. */
interface FavoriteTarget {
  readonly kind: "project" | "label" | "view";
  readonly id: string;
  readonly favorite: boolean;
}

/** The entity a view can mark as a favorite, if any. */
function favoriteTarget(
  state: WorkspaceState,
  ref: ViewRef,
): FavoriteTarget | null {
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
    const label = [...state.label.values()].find(
      (candidate) =>
        candidate.name === ref.name && candidate.deletedAt === null,
    );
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
  const target = favoriteTarget(state, viewRef);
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
            controller.navigate({ kind: "builtin", id: "inbox" });
          }
        }}
      >
        Delete filter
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
      {open ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            close();
            props.onEditText();
          }}
        >
          Edit as text
        </button>
      ) : null}
      {isInbox ? null : <PlaceSelect project={project} state={state} />}
    </>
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
            controller.navigate({ kind: "builtin", id: "inbox" });
          }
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
      <DeleteTeam teamId={teamId} state={state} />
    </>
  );
}

/** The More button, absent when there is nothing under it. */
function MoreMenu(props: ViewActionsProps): ReactElement | null {
  const { viewRef, state, project } = props;
  const hasPlace =
    favoriteTarget(state, viewRef) !== null || canBeHome(state, viewRef);
  if (!hasPlace && project === null && viewRef.kind !== "team") {
    return null;
  }
  return (
    <Menu label="More" title="More">
      {(close) => (
        <>
          {hasPlace ? (
            <div className="menu-part">
              <PlaceItems {...props} close={close} />
            </div>
          ) : null}
          {viewRef.kind === "saved" ? (
            <FilterItems {...props} id={viewRef.id} close={close} />
          ) : null}
          {project === null ? null : (
            <ProjectParts {...props} project={project} close={close} />
          )}
          {viewRef.kind === "team" ? (
            <TeamParts {...props} teamId={viewRef.id} close={close} />
          ) : null}
        </>
      )}
    </Menu>
  );
}

/** Share a team, or a project outside teams. */
function Sharing(props: ViewActionsProps): ReactElement | null {
  const { viewRef, state, project } = props;
  if (viewRef.kind === "team") {
    const team = state.team.get(viewRef.id);
    return team === undefined ? null : (
      <ShareMenu
        space={{ kind: "team", id: team.id, name: team.name }}
        state={state}
      />
    );
  }
  return project === null ||
    project.isInbox ||
    (project.teamId ?? null) !== null ? null : (
    <ShareMenu
      space={{ kind: "project", id: project.id, name: project.name }}
      state={state}
    />
  );
}

/** The buttons in a view's header. */
export function ViewActions(props: ViewActionsProps): ReactElement {
  return (
    <div className="view-actions">
      <Sharing {...props} />
      {props.viewKey === null ? null : (
        <DisplayMenu viewKey={props.viewKey} options={props.display} />
      )}
      {/* A menu left open does not follow the reader to another view. */}
      <MoreMenu key={hashOf(props.viewRef)} {...props} />
    </div>
  );
}
