/** @file The main pane: a view's title, its query, the capture line, and its grouped tasks (P1, P2). */

import { useMemo, useState, type ReactElement, type Ref } from "react";

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  addSection,
  addTask,
  addView,
  commentsOn,
  hashOf,
  homeView,
  isOwner,
  setArchived,
  setHomeView,
  toggleFavorite,
  lineContextFor,
  localDate,
  mayComment,
  mayEdit,
  rename,
  trash,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.js";
import { Calendar } from "./calendar.js";
import { CaptureLine } from "./capture-line.js";
import { Comments } from "./comments.js";
import { DisplayMenu } from "./display-menu.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { ListMenu } from "./list-menu.js";
import { ListText, type TextMode } from "./list-text.js";
import { emptyMessage, Groups } from "./groups.js";
import { ShareButton } from "./share-dialog.js";
import { TaskTable } from "./task-table.js";
import {
  OfferSelect,
  PlaceSelect,
  TeamActions,
  TeamFolders,
} from "./team-actions.js";

/** View pane settings. */
export interface ViewPaneProps {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  /** Where display options are saved, or null when the view cannot save them. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly selectedId: string | null;
  readonly marked: ReadonlySet<string>;
  readonly captureRef: Ref<HTMLInputElement>;
}

/** The query behind the view, editable for query-backed views. */
function QueryBar(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
}): ReactElement | null {
  const controller = useController();
  const { view, viewRef } = props;
  if (view.query === "") {
    return null;
  }
  return (
    <div className="query-bar">
      {view.editableQuery ? (
        <InlineInput
          className="query-chip"
          label={view.query}
          initial={view.query}
          placeholder="today & @home"
          onSubmit={(query) => {
            controller.navigate({ kind: "query", query });
          }}
        />
      ) : (
        <code className="query-chip static" title="This view's query">
          {view.query}
        </code>
      )}
      {viewRef.kind === "query" && view.error === null ? (
        <InlineInput
          label="Save as View"
          placeholder="View name"
          onSubmit={(name) => {
            controller.run(
              addView(controller.context(), name, view.query),
              "Saved view",
            );
          }}
        />
      ) : null}
      {view.error === null ? null : (
        <p className="query-error" role="alert">
          {view.error.message}
        </p>
      )}
    </div>
  );
}

/** The entity a view can mark as a favorite, if any. */
function favoriteTarget(
  state: WorkspaceState,
  ref: ViewRef,
): {
  kind: "project" | "label" | "view";
  id: string;
  favorite: boolean;
} | null {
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

/** Favorite and Set as Home buttons for the current view. */
function PlaceActions(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const target = favoriteTarget(props.state, props.viewRef);
  const hash = hashOf(props.viewRef);
  const canBeHome =
    props.viewRef.kind !== "query" && props.viewRef.kind !== "trash";
  return (
    <>
      {target === null ? null : (
        <button
          type="button"
          className="quiet small"
          aria-pressed={target.favorite}
          onClick={() => {
            controller.run(
              toggleFavorite(controller.context(), target.kind, target.id),
              target.favorite ? "Removed from favorites" : "Added to favorites",
              { silent: true },
            );
          }}
        >
          {target.favorite ? "Unfavorite" : "Favorite"}
        </button>
      )}
      {target === null || target.kind === "project" ? null : (
        <OfferSelect kind={target.kind} id={target.id} state={props.state} />
      )}
      {canBeHome && homeView(props.state) !== hash ? (
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            controller.run(
              setHomeView(controller.context(), hash),
              "Set as home view",
            );
          }}
        >
          Set as Home
        </button>
      ) : null}
    </>
  );
}

/** Archive or delete a project. */
function EndingActions(props: { readonly project: Project }): ReactElement {
  const controller = useController();
  const { project } = props;
  return (
    <>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          const archived = project.archivedAt === null;
          controller.run(
            setArchived(controller.context(), project.id, archived),
            archived ? `Archived ${project.name}` : `Restored ${project.name}`,
          );
        }}
      >
        {project.archivedAt === null ? "Archive" : "Unarchive"}
      </button>
      <button
        type="button"
        className="quiet small danger"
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
        Delete Project
      </button>
    </>
  );
}

/** Place, rename, or end a project other than the Inbox. */
function ProjectChanges(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { project, state } = props;
  // A team's editors share the shelf; a project shared by itself is its owner's to end.
  const mayEnd =
    isOwner(state, project.id) || (project.teamId ?? null) !== null;
  return (
    <>
      <PlaceSelect project={project} state={state} />
      <InlineInput
        label="Rename"
        className="quiet small"
        placeholder="Project name"
        initial={project.name}
        onSubmit={(name) => {
          controller.run(
            rename(controller.context(), "project", project.id, name),
            "Renamed project",
          );
        }}
      />
      {mayEnd ? <EndingActions project={project} /> : null}
    </>
  );
}

/** Share, add a section to, or change the project a view shows. */
function ProjectActions(props: {
  readonly projectId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const project = props.state.project.get(props.projectId);
  if (project === undefined) {
    return null;
  }
  const { id, name, isInbox } = project;
  const editable = mayEdit(props.state, id);
  return (
    <div className="project-actions">
      {isInbox || (project.teamId ?? null) !== null ? null : (
        <ShareButton
          space={{ kind: "project", id, name }}
          state={props.state}
        />
      )}
      {editable ? (
        <InlineInput
          label="Add Section"
          className="quiet small"
          placeholder="Section name"
          onSubmit={(text) => {
            controller.run(
              addSection(controller.context(), id, text),
              "Added section",
            );
          }}
        />
      ) : null}
      {isInbox || !editable ? null : (
        <ProjectChanges project={project} state={props.state} />
      )}
    </div>
  );
}

/** A project's comments, folded away until opened. */
function ProjectComments(props: {
  readonly projectId: string;
  readonly state: WorkspaceState;
}): ReactElement {
  const owner = { kind: "project", id: props.projectId } as const;
  const count = commentsOn(props.state, owner).length;
  return (
    <details className="project-comments">
      <summary>
        Project Comments <span className="count">{String(count)}</span>
      </summary>
      <Comments owner={owner} state={props.state} editable />
    </details>
  );
}

/** The More menu of a project or the Inbox. */
function ProjectMenu(props: ViewPaneProps): ReactElement | null {
  const { viewRef, view, state } = props;
  const isList =
    viewRef.kind === "project" ||
    (viewRef.kind === "builtin" && viewRef.id === "inbox");
  const project = state.project.get(view.defaults.projectId ?? "");
  return isList && project !== undefined ? (
    <ListMenu key={project.id} project={project} state={state} />
  ) : null;
}

/** The buttons in a view's header. */
function ViewActions(
  props: ViewPaneProps & { readonly onEditText: () => void },
): ReactElement {
  const { viewRef, state } = props;
  return (
    <div className="view-actions">
      <PlaceActions viewRef={viewRef} state={state} />
      {props.viewKey === null ? null : (
        <DisplayMenu viewKey={props.viewKey} options={props.display} />
      )}
      {(viewRef.kind === "project" && mayEdit(state, viewRef.id)) ||
      (viewRef.kind === "builtin" && viewRef.id === "inbox") ? (
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            props.onEditText();
          }}
        >
          Edit as Text
        </button>
      ) : null}
      <ProjectMenu {...props} />
      {viewRef.kind === "project" || viewRef.kind === "team" ? (
        <a
          className="button quiet small"
          href={hashOf({ kind: "history", of: "project", id: viewRef.id })}
        >
          History
        </a>
      ) : null}
      {viewRef.kind === "project" ? (
        <ProjectActions projectId={viewRef.id} state={state} />
      ) : null}
      {viewRef.kind === "team" ? (
        <TeamActions teamId={viewRef.id} state={state} />
      ) : null}
    </div>
  );
}

/** The view's tasks in its chosen layout. */
function ViewTasks(props: ViewPaneProps): ReactElement {
  const { view, viewRef, state, now, selectedId } = props;
  const { layout } = props.display;
  if (layout === "list" || layout === "board") {
    return (
      <Groups
        view={view}
        viewRef={viewRef}
        state={state}
        today={localDate(now)}
        selectedId={selectedId}
        marked={props.marked}
        layout={layout}
      />
    );
  }
  if (layout === "table") {
    return view.count === 0 ? (
      <p className="empty">{emptyMessage(viewRef)}</p>
    ) : (
      <TaskTable
        view={view}
        viewKey={props.viewKey}
        display={props.display}
        state={state}
        today={localDate(now)}
        selectedId={selectedId}
        marked={props.marked}
      />
    );
  }
  return (
    <Calendar
      key={hashOf(viewRef)}
      span={layout}
      view={view}
      viewRef={viewRef}
      state={state}
      now={now}
      selectedId={selectedId}
    />
  );
}

/** Says why a project cannot be changed, or why its tasks are missing elsewhere. */
function ProjectNotices(props: {
  readonly projectId: string;
  readonly state: WorkspaceState;
}): ReactElement {
  const { projectId, state } = props;
  const archived = state.project.get(projectId)?.archivedAt ?? null;
  return (
    <>
      {archived === null ? null : (
        <p className="notice">
          This project is archived. Its tasks are hidden from every view until
          you unarchive it.
        </p>
      )}
      {mayEdit(state, projectId) ? null : (
        <p className="notice">
          {mayComment(state, projectId)
            ? "You can read and comment in this project, but not change its tasks."
            : "You can read this project, but not change it."}
        </p>
      )}
    </>
  );
}

/** What a project or team shows above its tasks. */
function AboveTasks(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { viewRef, state } = props;
  if (viewRef.kind === "team") {
    return <TeamFolders teamId={viewRef.id} state={state} />;
  }
  return viewRef.kind === "project" ? (
    <>
      <ProjectNotices projectId={viewRef.id} state={state} />
      <ProjectComments projectId={viewRef.id} state={state} />
    </>
  ) : null;
}

/** Whether a view takes new tasks; a team's view does not say which project they would go to. */
function takesTasks(props: ViewPaneProps): boolean {
  const { view, viewRef, state } = props;
  return (
    !["trash", "completed", "team"].includes(viewRef.kind) &&
    mayEdit(state, view.defaults.projectId)
  );
}

/** The main pane. */
export function ViewPane(props: ViewPaneProps): ReactElement {
  const controller = useController();
  const { view, viewRef, state, now } = props;
  const projectId = view.defaults.projectId;
  const context = useMemo(
    () => lineContextFor(state, now, [], projectId),
    [state, now, projectId],
  );
  const [textMode, setTextMode] = useState<TextMode | null>(null);
  return (
    <main className="view" aria-label={view.title}>
      <header className="view-header">
        <h1>{view.title}</h1>
        <span className="count" aria-label={`${String(view.count)} tasks`}>
          {String(view.count)}
        </span>
        <ViewActions
          {...props}
          onEditText={() => {
            setTextMode({ kind: "edit" });
          }}
        />
      </header>
      <QueryBar view={view} viewRef={viewRef} />
      <AboveTasks viewRef={viewRef} state={state} />
      {!takesTasks(props) ? null : (
        <CaptureLine
          context={context}
          label="Add Task"
          placeholder="Add a task: Pay rent tomorrow 9am #Home p1 @bills"
          inputRef={props.captureRef}
          onPasteLines={(text) => {
            setTextMode({ kind: "add", text });
          }}
          onSubmit={(draft) =>
            controller.run(
              addTask(controller.context(), draft, view.defaults),
              "Added task",
              { silent: true },
            )
          }
        />
      )}
      <ViewTasks {...props} />
      {textMode === null ? null : (
        <ListText
          mode={textMode}
          view={view}
          viewRef={viewRef}
          state={state}
          now={now}
          onClose={() => {
            setTextMode(null);
          }}
        />
      )}
    </main>
  );
}
