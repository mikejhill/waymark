/** @file The main pane: a view's title, its query, the capture line, and its grouped tasks (P1, P2). */

import { useMemo, useState, type ReactElement, type Ref } from "react";

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  addTask,
  addView,
  commentsOn,
  hashOf,
  lineContextFor,
  localDate,
  mayComment,
  mayEdit,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.js";
import { Calendar } from "./calendar.js";
import { CaptureLine, type UnfinishedLine } from "./capture-line.js";
import { Comments } from "./comments.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { ListText, type TextMode } from "./list-text.js";
import { emptyMessage, Groups } from "./groups.js";
import { TaskTable } from "./task-table.js";
import { TeamFolders } from "./team-actions.js";
import { SyntaxLegend } from "./syntax.js";
import { ViewActions } from "./view-actions.js";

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
  /** What was left in the capture line when a view without one was opened. */
  readonly unfinished: UnfinishedLine;
  readonly onUnfinished: (line: UnfinishedLine) => void;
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
      <Comments owner={owner} state={props.state} editable headed={false} />
    </details>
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
    return view.groups.every((group) => group.nodes.length === 0) ? (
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

/** The project a view lists: one of its own, or the Inbox. */
function listedProject(props: ViewPaneProps): Project | null {
  const { viewRef, view, state } = props;
  const isList =
    viewRef.kind === "project" ||
    (viewRef.kind === "builtin" && viewRef.id === "inbox");
  return isList
    ? (state.project.get(view.defaults.projectId ?? "") ?? null)
    : null;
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
    <main
      className={props.display.layout === "list" ? "view" : "view wide"}
      aria-label={view.title}
    >
      <header className="view-header">
        <h1>{view.title}</h1>
        <span className="count" aria-label={`${String(view.count)} tasks`}>
          {String(view.count)}
        </span>
        <ViewActions
          viewRef={viewRef}
          viewKey={props.viewKey}
          display={props.display}
          state={state}
          project={listedProject(props)}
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
          unfinished={props.unfinished}
          onLeave={props.onUnfinished}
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
      {takesTasks(props) ? (
        <SyntaxLegend shared={state.member.size > 0} />
      ) : null}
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
