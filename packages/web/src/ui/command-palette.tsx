/** @file The command palette: jump to any view, search tasks, run a query, or run a command (P5). */

import {
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import type { WorkspaceState } from "@waymark/sync";

import { quoteName, teamsOf, type ViewRef } from "../workspace/index.js";
import { useFocusOnMount } from "./focus.js";
import { Backdrop } from "./overlays.js";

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
  readonly onClose: () => void;
}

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
    go("history", "History", { kind: "history", of: "all", id: "" }),
    go("progress", "Progress", { kind: "progress" }),
    go("templates", "Templates", { kind: "templates" }),
    go("integrations", "Integrations", { kind: "integrations" }),
    go("help", "Help", { kind: "help" }),
    go("trash", "Trash", { kind: "trash" }),
  ];
}

/** Items for what the user typed: matches first, then search and query entries. */
function itemsFor(text: string, props: CommandPaletteProps): PaletteItem[] {
  const needle = text.trim().toLowerCase();
  const all = [...viewItems(props.state, props.navigate), ...props.commands];
  if (needle === "") {
    return all;
  }
  const matching = all.filter((item) =>
    item.title.toLowerCase().includes(needle),
  );
  const typed = text.trim();
  return [
    ...matching,
    {
      id: "search",
      title: `Search for "${typed}"`,
      hint: "Search",
      run: () => {
        props.navigate({ kind: "query", query: `search: ${quoteName(typed)}` });
      },
    },
    {
      id: "query",
      title: typed,
      hint: "Run as Query",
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

/** The palette dialog. */
export function CommandPalette(props: CommandPaletteProps): ReactElement {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useFocusOnMount<HTMLInputElement>();
  const items = useMemo(() => itemsFor(text, props), [text, props]);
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
    <Backdrop onClose={props.onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <input
          ref={input}
          aria-label="Search or Run a Command"
          placeholder="Go to a view, search tasks, or type a query"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul aria-label="Results">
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
    </Backdrop>
  );
}
