/** @file The main pane: a view's title, its query, the capture line, and its grouped tasks (P1, P2). */

import type { PlainDate, Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useState, type ReactElement } from "react";

import {
  AddPlaces,
  CommentLists,
  FilterActions,
  People,
  ProjectActions,
  ReadingContexts,
  Routes,
  ViewContents,
  type CalendarSpan,
  type DisplayOptions,
  type FilterResult,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import { AddLine, AddStop, AddToGroup, type AddLineProps } from "./AddLine.tsx";
import { useController } from "./Controller.tsx";
import { FocusOffer, PlannedTime } from "./DayFocus.tsx";
import { DescriptionField } from "./DescriptionField.tsx";
import type { UnfinishedText } from "./drafts.ts";
import { GroupLists } from "./group-lists.ts";
import { Groups } from "./Groups.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { Calendar } from "./LaterCalendar.tsx";
import {
  Comments,
  FromTemplate,
  ListText,
  TaskTable,
  TrashedThings,
} from "./LaterPanes.tsx";
import { ListStops } from "./list-stops.ts";
import { MarkedQuery } from "./MarkedQuery.tsx";
import { OverdueBar, useOverdue, type Overdue } from "./OverdueTools.tsx";
import { SubTaskInRow } from "./SubTaskLine.tsx";
import { TeamFolders } from "./TeamActions.tsx";
import { TextStarts } from "./text-starts.ts";
import { ViewActions } from "./ViewActions.tsx";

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
  /** The day whose page a calendar shows. */
  readonly anchor: PlainDate;
  readonly onTurn: (anchor: PlainDate) => void;
}

/** The query behind the view, editable for query-backed views. A filter keeps what is changed. */
function QueryBar(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
}): ReactElement | null {
  const controller = useController();
  const { view, viewRef } = props;
  if (view.query === "") {
    return null;
  }
  const run = (result: FilterResult, label: string): void => {
    if (result.ok) {
      controller.run(result.commands, label);
    } else {
      controller.notify(result.error);
    }
  };
  const change = (query: string): void => {
    const context = controller.context();
    if (
      viewRef.kind === "saved" &&
      FilterActions.ownFilter(context, viewRef.id) !== null
    ) {
      run(
        new FilterActions(context).change(viewRef.id, query),
        "Changed the filter",
      );
    } else {
      controller.navigate({ kind: "query", query });
    }
  };
  return (
    <div
      className={
        viewRef.kind === "saved" || viewRef.kind === "query"
          ? "query-bar"
          : "query-bar given"
      }
    >
      {view.editableQuery ? (
        <InlineInput
          // Going to another view leaves behind what was being typed for this one.
          key={`${Routes.hashOf(viewRef)} ${view.query}`}
          className="query-chip"
          label={view.query}
          face={
            view.error === null ? undefined : (
              <MarkedQuery query={view.query} problem={view.error} />
            )
          }
          wrong={view.error}
          field="Query"
          inUse
          problemOf={(query) =>
            viewRef.kind === "saved"
              ? new FilterActions(controller.context()).queryProblem(query)
              : null
          }
          initial={view.query}
          placeholder="today & @home"
          tip="What this view finds. Press to change it."
          onSubmit={change}
        />
      ) : (
        <code className="query-chip static" title="This view's query">
          {view.query}
        </code>
      )}
      {viewRef.kind === "query" && view.error === null ? (
        <InlineInput
          label="Save as Filter"
          placeholder="Filter name"
          onSubmit={(name) => {
            run(
              new FilterActions(controller.context()).add(name, view.query),
              "Saved filter",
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

/** What a project is about, at length; absent when there is nothing to read or write. */
function ProjectDescription(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { project, state } = props;
  const editable = new ViewContents(state).areTakenBy(project.id);
  if (!editable && project.description === "") {
    return null;
  }
  return (
    <div className="project-description">
      <DescriptionField
        draftKey={`about/${project.id}`}
        text={project.description}
        editable={editable}
        onSave={(description) =>
          controller.run(
            new ProjectActions(controller.context()).describe(
              project.id,
              description,
            ),
            "Edited description",
          )
        }
      />
    </div>
  );
}

/** Comments written on a project before it had a description: kept to read, edit, or delete. */
function EarlierComments(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { viewRef, state } = props;
  if (viewRef.kind !== "project") {
    return null;
  }
  const owner = { kind: "project", id: viewRef.id } as const;
  return new CommentLists(state).on(owner).length === 0 ? null : (
    <Comments owner={owner} state={state} editable open={false} />
  );
}

/** The view's tasks in its chosen layout, ending in a line that adds to them. */
function ViewTasks(
  props: ViewPaneProps & {
    readonly onPasteLines: AddLineProps["onPasteLines"];
  },
): ReactElement {
  const { view, viewRef, state, now, onPasteLines } = props;
  const { layout } = props.display;
  const overdue = useOverdue(view, viewRef, state);
  const lines = new AddPlaces(state).linesOf(viewRef, view, layout);
  const adding = { view, viewRef, state, now, onPasteLines };
  const addLine = lines.own ? (
    <AddStop stop={AddStops.own} title={view.title}>
      <AddLine {...adding} label="Add Task" />
    </AddStop>
  ) : null;
  // By project or priority, and beside a calendar, late tasks have no heading of their own.
  const bar =
    GroupLists.isByDay(viewRef) &&
    !view.groups.some((group) => GroupLists.isLate(group)) ? (
      <OverdueBar overdue={overdue} />
    ) : null;
  if (layout === "list" || layout === "board") {
    return (
      <>
        {bar}
        <Groups
          view={view}
          viewRef={viewRef}
          state={state}
          today={new ReadingContexts(state).localDate(now)}
          selectedId={props.selectedId}
          marked={props.marked}
          layout={layout}
          addLine={addLine}
          lines={lines}
          overdue={overdue}
          lineOf={({ key, title }, place) => (
            <AddStop stop={key} title={title ?? view.title}>
              <AddToGroup
                {...adding}
                place={place}
                title={title ?? view.title}
              />
            </AddStop>
          )}
        />
      </>
    );
  }
  return (
    <>
      {layout === "table" ? bar : null}
      <WideLayout {...props} layout={layout} overdue={overdue} />
      {addLine}
    </>
  );
}

/** The layouts that are not made of groups: a table, or a calendar. */
function WideLayout(
  props: ViewPaneProps & {
    readonly layout: "table" | CalendarSpan;
    readonly overdue: Overdue;
  },
): ReactElement {
  const { view, viewRef, state, now, selectedId, layout, overdue } = props;
  if (layout !== "table") {
    return (
      <Calendar
        key={Routes.hashOf(viewRef)}
        span={layout}
        view={view}
        viewRef={viewRef}
        state={state}
        now={now}
        selectedId={selectedId}
        marked={props.marked}
        anchor={props.anchor}
        onTurn={props.onTurn}
        overdue={overdue}
      />
    );
  }
  return !view.groups.some((group) =>
    ListStops.isGroupShown(group, "table"),
  ) ? (
    <p className="empty">
      {GroupLists.emptyMessage(
        viewRef,
        new ViewContents(state).canAdd(viewRef, view),
      )}
    </p>
  ) : (
    <TaskTable
      view={view}
      viewKey={props.viewKey}
      display={props.display}
      state={state}
      today={new ReadingContexts(state).localDate(now)}
      selectedId={selectedId}
      marked={props.marked}
      overdue={overdue}
      subTaskLine={(taskId) => <SubTaskInRow taskId={taskId} state={state} />}
    />
  );
}

/** Says why a project cannot be changed, or why its tasks are missing elsewhere. */
function ProjectNotices(props: {
  readonly projectId: string;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { projectId, state } = props;
  const project = state.project.get(projectId);
  return (
    <>
      {project === undefined || project.archivedAt === null ? null : (
        <p className="notice">
          This project is archived. Its tasks show only here, and none can be
          added until you unarchive it.
          {new People(state).mayEnd(project) ? (
            <button
              type="button"
              className="small"
              onClick={() => {
                controller.run(
                  new ProjectActions(controller.context()).setArchived(
                    projectId,
                    false,
                  ),
                  `Unarchived ${project.name}`,
                );
              }}
            >
              Unarchive
            </button>
          ) : null}
        </p>
      )}
      {new People(state).mayEdit(projectId) ? null : (
        <p className="notice">
          {new People(state).mayComment(projectId)
            ? "You can read and comment in this project, but not change its tasks."
            : "You can read this project, but not change it."}
        </p>
      )}
    </>
  );
}

/** What a project, a team, or the Trash shows above its tasks. */
function AboveTasks(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { viewRef, state } = props;
  if (viewRef.kind === "team") {
    return <TeamFolders teamId={viewRef.id} state={state} />;
  }
  if (viewRef.kind === "trash") {
    return <TrashedThings state={state} />;
  }
  const project =
    viewRef.kind === "project" ? state.project.get(viewRef.id) : undefined;
  return project === undefined ? null : (
    <>
      <ProjectNotices projectId={project.id} state={state} />
      <ProjectDescription key={project.id} project={project} state={state} />
    </>
  );
}

/** The project a view lists. */
class ShownProject {
  /** The project a view lists: one of its own, or the Inbox. */
  static of(props: ViewPaneProps): Project | null {
    const { viewRef, view, state } = props;
    const isList =
      viewRef.kind === "project" ||
      (viewRef.kind === "builtin" && viewRef.id === "inbox");
    return isList
      ? (state.project.get(view.defaults.projectId ?? "") ?? null)
      : null;
  }
}

/** Said when text is begun while other text is waiting. */
const UNFINISHED = "Finish or cancel the text below first.";

/** How much a view lists. */
function ViewCount(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
}): ReactElement {
  const count = String(props.view.count);
  const noun = props.viewRef.kind === "trash" ? "items" : "tasks";
  return (
    <span className="count" aria-label={`${count} ${noun}`}>
      {count}
    </span>
  );
}

/** The main pane. */
export function ViewPane(props: ViewPaneProps): ReactElement {
  const { view, viewRef, state } = props;
  const controller = useController();
  const { drafts } = controller;
  const here = Routes.hashOf(viewRef);
  const [unfinished, setUnfinished] = useState(() => drafts.textOf(here));
  const open = (text: UnfinishedText | null): void => {
    drafts.keepText(here, text);
    setUnfinished(text);
  };
  const [choosing, setChoosing] = useState(false);
  const project = ShownProject.of(props);
  // An archived project takes no changes, whatever was begun before it was put away.
  const archived =
    project !== null && !new ViewContents(state).areTakenBy(project.id);
  const text =
    unfinished === null || archived ? null : (
      <ListText
        unfinished={unfinished}
        onKeep={open}
        onClose={() => {
          open(null);
        }}
      />
    );
  return (
    <main
      className={props.display.layout === "list" ? "view" : "view wide"}
      aria-label={view.title}
    >
      <header className="view-header">
        <h1>{view.title}</h1>
        <ViewCount view={view} viewRef={viewRef} />
        <PlannedTime view={view} viewRef={viewRef} />
        <ViewActions
          viewRef={viewRef}
          viewKey={props.viewKey}
          display={props.display}
          state={state}
          project={project}
          onEditText={() => {
            if (unfinished === null) {
              open(TextStarts.ofList(controller.context(), viewRef));
            } else {
              controller.notify(UNFINISHED);
            }
          }}
          onTemplate={() => {
            setChoosing(true);
          }}
        />
      </header>
      <QueryBar view={view} viewRef={viewRef} />
      <AboveTasks viewRef={viewRef} state={state} />
      <FocusOffer viewRef={viewRef} state={state} now={props.now} />
      {choosing && project !== null ? (
        <FromTemplate
          project={project}
          state={state}
          onClose={() => {
            setChoosing(false);
          }}
        />
      ) : null}
      {/* Text takes the list's place while the list is written as text, and follows it to add to it. */}
      {text !== null && unfinished?.kind === "edit" ? null : (
        <ViewTasks
          {...props}
          onPasteLines={(pasted, place) => {
            if (unfinished === null) {
              open(TextStarts.toAdd(props, pasted, place));
            } else {
              controller.notify(UNFINISHED);
            }
          }}
        />
      )}
      {text}
      <EarlierComments viewRef={viewRef} state={state} />
    </main>
  );
}
