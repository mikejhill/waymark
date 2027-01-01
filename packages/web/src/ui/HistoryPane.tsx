/** @file The history screen: what happened, by day, narrowed by project, person, and kind of change. */

import {
  ActivityText,
  type Activity,
  type ActivityEvent,
  type HistoryFilter,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useMemo, useState, type ReactElement } from "react";

import {
  DateFormats,
  HistoryText,
  ReadingContexts,
  Routes,
  type HistoryLine,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { GroupLists } from "./group-lists.ts";
import { Icon } from "./Icons.tsx";
import { TitleText } from "./TitleText.tsx";

/** The view this screen shows. */
type HistoryRef = Extract<ViewRef, { kind: "history" }>;

/** Screen settings. */
interface HistoryPaneProps {
  readonly viewRef: HistoryRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  /** Leads back to the task that this is in front of, if it is. */
  readonly onClose?: (() => void) | undefined;
}

/** Entries read so far. */
interface Loaded {
  readonly entries: readonly Activity[];
  readonly more: boolean;
}

/** What reading the history has come to. */
interface Reading {
  /** Null until the first page is here. */
  readonly loaded: Loaded | null;
  readonly failed: boolean;
  /** Read the next page, or the first again after a failure. */
  readonly next: () => void;
}

/** Read the history a page at a time. Give the component a new key to start over with another filter. */
function useHistory(filter: Omit<HistoryFilter, "before">): Reading {
  const { history } = useController();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    let current = true;
    const last = loaded?.entries.at(-1);
    const before = last === undefined ? null : { at: last.at, seq: last.seq };
    history({ ...filter, before }).then(
      ({ entries, more }) => {
        if (current) {
          setFailed(false);
          setLoaded((known) => ({
            entries: [...(known?.entries ?? []), ...entries],
            more,
          }));
        }
      },
      () => {
        if (current) {
          setFailed(true);
        }
      },
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only asking for a page reads one: what is loaded and the filter do not change on their own
  }, [history, page]);
  return {
    loaded,
    failed,
    next: () => {
      setPage((count) => count + 1);
    },
  };
}

/** A choice that narrows the history. */
function Narrow(props: {
  readonly label: string;
  readonly all: string;
  readonly value: string;
  readonly options: readonly (readonly [value: string, name: string])[];
  readonly onChange: (value: string) => void;
}): ReactElement {
  return (
    <select
      className="place"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => {
        props.onChange(event.target.value);
      }}
    >
      <option value="">{props.all}</option>
      {props.options.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** The thing an entry is about: opens the task, goes to the project, or is plain text when it is gone. */
function Subject(props: {
  readonly entry: Activity;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { entry, state } = props;
  const { taskId, projectId, title } = entry;
  const shown = taskId === null ? title : <TitleText text={title} />;
  if (taskId !== null) {
    return state.task.has(taskId) ? (
      <button
        type="button"
        className="history-title"
        onClick={() => {
          controller.openTask(taskId);
        }}
      >
        {shown}
      </button>
    ) : (
      <strong>{shown}</strong>
    );
  }
  const kind = state.team.has(projectId) ? "team" : "project";
  return (
    <a className="history-title" href={Routes.hashOf({ kind, id: projectId })}>
      {title}
    </a>
  );
}

/** One entry. */
function Line(props: {
  readonly line: HistoryLine;
  readonly state: WorkspaceState;
  /** Name the project, when the entries may be from several. */
  readonly withProject: boolean;
}): ReactElement {
  const { line, state } = props;
  const { entry } = line;
  const project = state.project.get(entry.projectId)?.name;
  return (
    <li className={`history-${entry.event}`}>
      <time dateTime={entry.at}>{line.time}</time>
      <span>
        {line.who} {line.before} <Subject entry={entry} state={state} />
        {line.after}
      </span>
      {!props.withProject || project === undefined ? null : (
        <span className="hint">#{project}</span>
      )}
    </li>
  );
}

/** What the filters let through, by day. */
function Entries(
  props: HistoryPaneProps & {
    readonly title: string;
    readonly filter: Omit<HistoryFilter, "before">;
  },
): ReactElement {
  const { user, notify } = useController();
  const { state, title } = props;
  const { loaded, failed, next } = useHistory(props.filter);
  const today = new ReadingContexts(state).localDate(props.now);
  const days = HistoryText.days(
    loaded?.entries ?? [],
    user.id,
    today,
    DateFormats.textOf(props.state),
  );
  const copy = (): void => {
    // Browsers offer the clipboard only over HTTPS or on localhost.
    if (!("clipboard" in navigator)) {
      notify("The browser allows copying only over HTTPS.");
      return;
    }
    navigator.clipboard
      .writeText(HistoryText.markdown(title, days, state))
      .then(
        () => {
          notify("Copied what is shown as Markdown");
        },
        () => {
          notify("The browser did not allow copying.");
        },
      );
  };
  return (
    <>
      {days.map((day) => (
        <section key={day.key} className="group" aria-label={day.title}>
          <h2 className="group-heading">
            <span>{day.title}</span>
          </h2>
          <ul className="history">
            {day.lines.map((line) => (
              <Line
                key={line.entry.seq}
                line={line}
                state={state}
                withProject={
                  props.viewRef.of !== "project" && line.entry.taskId !== null
                }
              />
            ))}
          </ul>
        </section>
      ))}
      {failed ? (
        <p className="notice" role="alert">
          The audit trail comes from the server, which can&rsquo;t be reached
          right now.{" "}
          <button type="button" className="small" onClick={next}>
            Try Again
          </button>
        </p>
      ) : null}
      {loaded !== null && days.length === 0 ? (
        <p className="empty">{GroupLists.emptyMessage(props.viewRef, false)}</p>
      ) : null}
      <div className="history-more">
        {loaded?.more === true && !failed ? (
          <button type="button" onClick={next}>
            Show Older
          </button>
        ) : null}
        {days.length === 0 ? null : (
          <button type="button" className="small" onClick={copy}>
            Copy as Markdown
          </button>
        )}
      </div>
    </>
  );
}

/** What the history can be of. */
class HistoryPlaces {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Projects and teams by name, for the filter. */
  all(): (readonly [string, string])[] {
    return [...this.#state.project.values(), ...this.#state.team.values()]
      .filter(({ deletedAt }) => deletedAt === null)
      .map(({ id, name }) => [id, name] as const)
      .sort(([, a], [, b]) => a.localeCompare(b));
  }

  /** The name of what the history is of, or null for everything. */
  nameOf({ of, id }: HistoryRef): string | null {
    if (of === "task") {
      return this.#state.task.get(id)?.title ?? "a deleted task";
    }
    return of === "all"
      ? null
      : ((this.#state.project.get(id) ?? this.#state.team.get(id))?.name ??
          "a deleted project");
  }
}

/** What a list of many things is narrowed to. */
interface Narrowed {
  readonly actorId: string | null;
  readonly event: ActivityEvent | null;
}

/** The choices that narrow the entries of everything, or of a project. */
function Narrowing(props: {
  readonly viewRef: HistoryRef;
  readonly state: WorkspaceState;
  readonly chosen: Narrowed;
  readonly onChoose: (chosen: Narrowed) => void;
}): ReactElement {
  const { navigate, user } = useController();
  const { viewRef, state, chosen, onChoose } = props;
  const people = useMemo(
    () => HistoryText.peopleIn(state, user),
    [state, user],
  );
  return (
    <div className="view-actions">
      <Narrow
        label="Project"
        all="Everything"
        value={viewRef.of === "project" ? viewRef.id : ""}
        options={new HistoryPlaces(state).all()}
        onChange={(id) => {
          navigate({
            kind: "history",
            of: id === "" ? "all" : "project",
            id,
          });
        }}
      />
      {people.length < 2 ? null : (
        <Narrow
          label="Person"
          all="Everyone"
          value={chosen.actorId ?? ""}
          options={people.map((person) => [person.userId, person.name])}
          onChange={(id) => {
            onChoose({ ...chosen, actorId: id === "" ? null : id });
          }}
        />
      )}
      <Narrow
        label="Kind"
        all="Every Kind"
        value={chosen.event ?? ""}
        options={HistoryText.eventNames}
        onChange={(value) => {
          onChoose({
            ...chosen,
            event: ActivityText.isEvent(value) ? value : null,
          });
        }}
      />
    </div>
  );
}

/** The screen. */
export function HistoryPane(props: HistoryPaneProps): ReactElement {
  const { viewRef, state } = props;
  const [chosen, setChosen] = useState<Narrowed>({
    actorId: null,
    event: null,
  });
  // One task has few entries, all of its own: there is nothing to narrow.
  const isOfTask = viewRef.of === "task";
  const { actorId, event } = isOfTask ? { actorId: null, event: null } : chosen;
  const name = new HistoryPlaces(state).nameOf(viewRef);
  const title = name === null ? "Audit trail" : `Audit trail of ${name}`;
  return (
    <main className="view" aria-label={title}>
      <header className="view-header">
        <h1>{title}</h1>
        {isOfTask ? null : (
          <Narrowing
            viewRef={viewRef}
            state={state}
            chosen={chosen}
            onChoose={setChosen}
          />
        )}
        {props.onClose === undefined || !isOfTask ? null : (
          <button
            type="button"
            className="icon-button trail-close"
            aria-label="Close"
            title="Close"
            onClick={props.onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </header>
      <Entries
        key={[Routes.hashOf(viewRef), actorId ?? "", event ?? ""].join(" ")}
        {...props}
        title={title}
        filter={{
          projectId: viewRef.of === "project" ? viewRef.id : null,
          taskId: isOfTask ? viewRef.id : null,
          actorId,
          event,
        }}
      />
    </main>
  );
}
