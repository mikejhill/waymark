/** @file The command palette: jump to any view, search tasks, run a query, or run a command (P5). */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import type { WorkspaceState } from "@waymark/sync";

import {
  findTasks,
  manageParts,
  searchQuery,
  SETTINGS_SECTIONS,
  teamsOf,
  type ViewRef,
} from "../workspace/index.js";
import { useFocusOnMount } from "./focus.js";
import { Overlay } from "./overlays.js";

/** One palette entry. */
export interface PaletteItem {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly run: () => void;
}

/** Palette settings. */
export interface CommandPaletteProps {
  readonly state: WorkspaceState;
  readonly commands: readonly PaletteItem[];
  readonly navigate: (ref: ViewRef) => void;
  readonly openTask: (taskId: string) => void;
  readonly onClose: () => void;
}

/** What can be added on the Manage page, and the list it is added to. */
const NEW_PLACES = [
  ["projects", "New Project"],
  ["filters", "New Filter"],
  ["labels", "New Label"],
] as const;

/** Every view the user can jump to. */
function viewItems(
  state: WorkspaceState,
  navigate: (ref: ViewRef) => void,
): PaletteItem[] {
  const go = (id: string, title: string, ref: ViewRef): PaletteItem => ({
    id,
    title,
    hint: "Go To",
    run: () => {
      navigate(ref);
    },
  });
  return [
    go("inbox", "Inbox", { kind: "builtin", id: "inbox" }),
    go("today", "Today", { kind: "builtin", id: "today" }),
    go("upcoming", "Upcoming", { kind: "builtin", id: "upcoming" }),
    go("everything", "Everything", { kind: "builtin", id: "everything" }),
    ...[...state.project.values()]
      .filter((project) => project.deletedAt === null && !project.isInbox)
      .map((project) =>
        go(project.id, project.name, { kind: "project", id: project.id }),
      ),
    ...teamsOf(state).map((team) =>
      go(team.id, team.name, { kind: "team", id: team.id }),
    ),
    ...[...state.label.values()]
      .filter((label) => label.deletedAt === null)
      .map((label) =>
        go(label.id, `@${label.name}`, { kind: "label", name: label.name }),
      ),
    ...[...state.view.values()]
      .filter((view) => view.deletedAt === null)
      .map((view) => go(view.id, view.name, { kind: "saved", id: view.id })),
    go("manage", "Manage", { kind: "manage" }),
    ...manageParts(state).map(([part, name]) =>
      go(`manage-${part}`, `Manage: ${name}`, { kind: "manage", part }),
    ),
    go("completed", "Completed", { kind: "completed" }),
    go("history", "History", { kind: "history", of: "all", id: "" }),
    go("progress", "Progress", { kind: "progress" }),
    go("templates", "Templates", { kind: "templates" }),
    go("notifications", "Notifications", { kind: "notifications" }),
    ...SETTINGS_SECTIONS.map(([section, name]) =>
      go(`settings-${section}`, `Settings: ${name}`, {
        kind: "settings",
        section,
      }),
    ),
    go("help", "Help", { kind: "help" }),
    go("changes", "What Is New", { kind: "changes" }),
    go("trash", "Trash", { kind: "trash" }),
    ...NEW_PLACES.map(([part, title]) => ({
      ...go(`new-${part}`, title, { kind: "manage", part, adding: true }),
      hint: "Command",
    })),
  ];
}

/** How many tasks to offer; the rest are behind Search. */
const TASKS_SHOWN = 8;

/** Open tasks that fit what was typed, each opening where the reader is. */
function taskItems(typed: string, props: CommandPaletteProps): PaletteItem[] {
  return findTasks(props.state, typed, TASKS_SHOWN).map((task) => ({
    id: task.id,
    title: task.title,
    hint: props.state.project.get(task.projectId)?.name ?? "",
    run: () => {
      props.openTask(task.id);
    },
  }));
}

/** Items for what the user typed: what matches, then a search of everything and a query. */
function itemsFor(text: string, props: CommandPaletteProps): PaletteItem[] {
  const needle = text.trim().toLowerCase();
  const all = [...viewItems(props.state, props.navigate), ...props.commands];
  if (needle === "") {
    return all;
  }
  const matching = all.filter((item) =>
    item.title.toLowerCase().includes(needle),
  );
  // A place typed in full is meant; otherwise tasks come first, as there are most of them.
  const exact = matching.filter((item) => item.title.toLowerCase() === needle);
  const typed = text.trim();
  return [
    ...exact,
    ...taskItems(typed, props),
    ...matching.filter((item) => !exact.includes(item)),
    {
      id: "search",
      title: `Search everything for "${typed}"`,
      hint: "Titles, Notes, and Comments",
      run: () => {
        props.navigate({ kind: "query", query: searchQuery(typed) });
      },
    },
    {
      id: "query",
      title: typed,
      hint: "Run as Filter",
      run: () => {
        props.navigate({ kind: "query", query: typed });
      },
    },
  ];
}

const MOVES = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
]);

/** The palette. */
export function CommandPalette(props: CommandPaletteProps): ReactElement {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useFocusOnMount<HTMLInputElement>();
  const items = useMemo(() => itemsFor(text, props), [text, props]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector("[aria-current=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, items]);
  const choose = (item: PaletteItem | undefined): void => {
    if (item !== undefined) {
      props.onClose();
      item.run();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const move = MOVES.get(event.key);
    if (move !== undefined) {
      event.preventDefault();
      setActive(
        (current) =>
          (current + move + items.length) % Math.max(items.length, 1),
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(items[active]);
    } else if (event.key === "Escape") {
      props.onClose();
    }
  };
  return (
    <Overlay onClose={props.onClose}>
      <div className="palette" role="dialog" aria-label="Search">
        <input
          ref={input}
          aria-label="Search or Run a Command"
          placeholder="Find a task or place, or run a command"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul aria-label="Results" ref={list}>
          {items.map((item, index) => (
            <li key={`${item.hint}:${item.id}`}>
              <button
                type="button"
                tabIndex={-1}
                className={index === active ? "active" : ""}
                aria-current={index === active}
                onMouseEnter={() => {
                  setActive(index);
                }}
                onClick={() => {
                  choose(item);
                }}
              >
                <span>{item.title}</span>
                <span className="hint">{item.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Overlay>
  );
}
