/** @file The main pane: a view's title, its query, the capture line, and its grouped tasks (P1, P2). */

import { useMemo, useState, type ReactElement, type Ref } from "react";

import type { PlainDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  addSection,
  addTask,
  addView,
  hashOf,
  homeView,
  setArchived,
  setHomeView,
  toggleFavorite,
  lineContextFor,
  localDate,
  rename,
  trash,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.js";
import { CaptureLine } from "./capture-line.js";
import { DisplayMenu } from "./display-menu.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { ListText, type TextMode } from "./list-text.js";
import { TaskRow } from "./task-row.js";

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

/** Rename, add a section, or delete the project a view shows. */
function ProjectActions(props: {
  readonly projectId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const project = props.state.project.get(props.projectId);
  if (project === undefined) {
    return null;
  }
  return (
    <div className="project-actions">
      <InlineInput
        label="Add Section"
        placeholder="Section name"
        onSubmit={(name) => {
          controller.run(
            addSection(controller.context(), project.id, name),
            "Added section",
          );
        }}
      />
      {project.isInbox ? null : (
        <>
          <InlineInput
            label="Rename"
            placeholder="Project name"
            initial={project.name}
            onSubmit={(name) => {
              controller.run(
                rename(controller.context(), "project", project.id, name),
                "Renamed project",
              );
            }}
          />
          <button
            type="button"
            className="quiet small"
            onClick={() => {
              const archived = project.archivedAt === null;
              controller.run(
                setArchived(controller.context(), project.id, archived),
                archived
                  ? `Archived ${project.name}`
                  : `Restored ${project.name}`,
              );
            }}
          >
            {project.archivedAt === null ? "Archive" : "Unarchive"}
          </button>
          <button
            type="button"
            className="quiet danger"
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
      )}
    </div>
  );
}

/** A group heading, with section actions for project sections. */
function GroupHeading(props: {
  readonly group: TaskGroup;
}): ReactElement | null {
  const controller = useController();
  const { group } = props;
  if (group.title === null) {
    return null;
  }
  const sectionId = group.sectionId;
  return (
    <h2 className="group-heading">
      <span className="waypoint" aria-hidden="true" />
      <span>{group.title}</span>
      <span className="count">{String(group.nodes.length)}</span>
      {sectionId === null ? null : (
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            controller.run(
              trash(controller.context(), "section", sectionId),
              `Deleted ${group.title ?? "section"}`,
            );
          }}
        >
          Delete Section
        </button>
      )}
    </h2>
  );
}

/** What an empty view says, so it never looks broken. */
function emptyMessage(ref: ViewRef): string {
  switch (ref.kind) {
    case "builtin":
      return ref.id === "today"
        ? "Nothing due today. The trail is clear."
        : "Nothing here yet. Type a task above to add one.";
    case "trash":
      return "The trash is empty. Deleted items stay here for 30 days.";
    case "completed":
      return "Nothing completed yet. Finished tasks gather here.";
    case "project":
    case "label":
    case "saved":
    case "query":
      return "No tasks match.";
  }
}

/** The task groups of a view. */
function Groups(
  props: ViewPaneProps & { readonly today: PlainDate },
): ReactElement {
  const { view } = props;
  if (view.count === 0) {
    return <p className="empty">{emptyMessage(props.viewRef)}</p>;
  }
  const showProject = props.viewRef.kind !== "project";
  return (
    <>
      {view.groups
        .filter((group) => group.nodes.length > 0 || group.sectionId !== null)
        .map((group) => (
          <section
            key={group.key}
            className="group"
            data-leg={group.key}
            aria-label={group.title ?? view.title}
          >
            <GroupHeading group={group} />
            <ul className="tasks">
              {group.nodes.map((node) => (
                <TaskRow
                  key={node.task.id}
                  task={node.task}
                  depth={node.depth}
                  state={props.state}
                  today={props.today}
                  selected={node.task.id === props.selectedId}
                  marked={props.marked.has(node.task.id)}
                  showProject={showProject}
                  trashed={props.viewRef.kind === "trash"}
                />
              ))}
            </ul>
          </section>
        ))}
    </>
  );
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
      {viewRef.kind === "project" ||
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
      {viewRef.kind === "project" ? (
        <ProjectActions projectId={viewRef.id} state={state} />
      ) : null}
    </div>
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
  const today = localDate(now);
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
      {viewRef.kind === "project" &&
      (state.project.get(viewRef.id)?.archivedAt ?? null) !== null ? (
        <p className="notice">
          This project is archived. Its tasks are hidden from every view until
          you unarchive it.
        </p>
      ) : null}
      {viewRef.kind === "trash" || viewRef.kind === "completed" ? null : (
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
      <Groups {...props} today={today} />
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
