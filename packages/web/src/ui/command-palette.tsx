/** @file The search: find a task or place, or run a command, from one field (P5). */

import type { WorkspaceState } from "@waymark/sync";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  find,
  FIND_SCOPES,
  markedParts,
  scopeOf,
  searchQuery,
  type Findable,
  type FindCommand,
  type FoundGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { useFocusOnMount } from "./focus.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Overlay } from "./overlays.tsx";
import { COMMAND_ICONS, iconOf } from "./place-icons.ts";

/** What the search can do, by the names its commands have. */
export type Commands = Readonly<Record<FindCommand, () => void>>;

/** Palette settings. */
export interface CommandPaletteProps {
  readonly state: WorkspaceState;
  readonly commands: Commands;
  /** What was opened before, the latest first, without what is open now. */
  readonly recent: readonly string[];
  readonly navigate: (ref: ViewRef) => void;
  readonly openTask: (taskId: string) => void;
  readonly onClose: () => void;
}

/** One row: a result, or a way to go on. */
interface PaletteRow {
  readonly key: string;
  readonly face: ReactElement;
  /** Whether choosing it leaves the search open. */
  readonly stays: boolean;
  readonly run: () => void;
}

/** Rows under a heading, or without one. */
interface PaletteGroup {
  readonly title: string | null;
  readonly rows: readonly PaletteRow[];
}

/** The icon of a result: that of the place or command itself, and a plus for what adds something. */
function iconFor({ kind, target }: Findable): IconName {
  switch (target.type) {
    case "place":
      return kind === "command" ? "plus" : iconOf(target.ref);
    case "command":
      return COMMAND_ICONS[target.id];
    case "task":
      return "check";
  }
}

/** What stands in front of a result. */
function Mark(props: { readonly item: Findable }): ReactElement {
  const { kind, priority = 4 } = props.item;
  if (kind === "task") {
    return (
      <span className="find-mark" aria-hidden="true">
        <span className={`find-box p${String(priority)}`} />
      </span>
    );
  }
  return (
    <span className="find-mark" aria-hidden="true">
      <Icon name={iconFor(props.item)} />
    </span>
  );
}

/** Keys, each on its own cap: "G then I". */
function Keys(props: { readonly keys: string }): ReactElement {
  return (
    <span className="find-keys" aria-hidden="true">
      {props.keys.split(" ").map((part, index) => (
        <Fragment key={index}>
          {part === "then" ? <span>then</span> : <kbd>{part}</kbd>}
        </Fragment>
      ))}
    </span>
  );
}

/** A result, with the part of its title that fits set off. */
function Face(props: {
  readonly item: Findable;
  readonly typed: string;
  /** What it stands under, which need not be said again. */
  readonly heading: string;
}): ReactElement {
  const { item, typed, heading } = props;
  return (
    <>
      <Mark item={item} />
      <span className="find-title">
        {markedParts(item.title, typed).map(({ text, found }, index) =>
          found ? (
            <b key={index}>{text}</b>
          ) : (
            <Fragment key={index}>{text}</Fragment>
          ),
        )}
      </span>
      {item.context === undefined || item.context === heading ? null : (
        <span className="hint">{item.context}</span>
      )}
      {item.keys === undefined ? null : <Keys keys={item.keys} />}
    </>
  );
}

/** Do what a result stands for. */
function choose({ target }: Findable, props: CommandPaletteProps): void {
  switch (target.type) {
    case "place":
      props.navigate(target.ref);
      return;
    case "task":
      props.openTask(target.id);
      return;
    case "command":
      props.commands[target.id]();
  }
}

/** A row that is not a result: an icon and what it does. */
function plainRow(
  key: string,
  icon: IconName,
  text: string,
  run: () => void,
  more: { readonly hint?: string; readonly stays?: boolean } = {},
): PaletteRow {
  const { hint, stays = false } = more;
  return {
    key,
    stays,
    run,
    face: (
      <>
        <span className="find-mark" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <span className="find-title">{text}</span>
        {hint === undefined ? null : <span className="hint">{hint}</span>}
      </>
    ),
  };
}

/** The rows of a heading, with one for the results that are left out. */
function groupRows(
  { title, items, total }: FoundGroup,
  typed: string,
  props: CommandPaletteProps,
  showAll: (title: string) => void,
): PaletteGroup {
  return {
    title,
    rows: [
      ...items.map((item): PaletteRow => ({
        key: `${title}/${item.key}`,
        stays: false,
        run: () => {
          choose(item, props);
        },
        face: <Face item={item} typed={typed} heading={title} />,
      })),
      ...(items.length === total
        ? []
        : [
            plainRow(
              `${title}/all`,
              "dots",
              `Show all ${String(total)}`,
              () => {
                showAll(title);
              },
              { stays: true },
            ),
          ]),
    ],
  };
}

/** The ways to go on with what is typed: through everything, or as a filter. */
function searches(
  typed: string,
  navigate: CommandPaletteProps["navigate"],
): PaletteGroup[] {
  const { scope, text } = scopeOf(typed);
  if (text === "" || scope?.sign === ">") {
    return [];
  }
  const query = typed.trim();
  return [
    {
      title: null,
      rows: [
        plainRow(
          "search",
          "search",
          `Search everything for "${text}"`,
          () => {
            navigate({ kind: "query", query: searchQuery(text) });
          },
          { hint: "Titles, Notes, and Comments" },
        ),
        plainRow(
          "query",
          "filter",
          query,
          () => {
            navigate({ kind: "query", query });
          },
          { hint: "Run as Filter" },
        ),
      ],
    },
  ];
}

const MOVES = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
]);

const PAGES = new Map([
  ["PageDown", 1],
  ["PageUp", -1],
]);

/** The row a page further on or back from one, by what is in sight of the list; at an end, the last one there. */
function pageFrom(list: HTMLElement | null, at: number, step: number): number {
  const rows = [...(list?.querySelectorAll("li") ?? [])];
  const from = rows[at];
  if (list === null || from === undefined) {
    return at;
  }
  const { top, height } = from.getBoundingClientRect();
  // A row of the page before stays in sight.
  const reach = Math.max(list.clientHeight - height, height);
  const isWithin = (row: Element): boolean =>
    Math.abs(row.getBoundingClientRect().top - top) <= reach;
  // A heading between two rows can be as high as the list; then it is one row on.
  return step === 1
    ? Math.min(Math.max(rows.findLastIndex(isWithin), at + 1), rows.length - 1)
    : Math.max(Math.min(rows.findIndex(isWithin), at - 1), 0);
}

/** The signs that keep the search to one kind, to press or to type. */
function Scopes(props: {
  readonly typed: string;
  readonly onChange: (typed: string) => void;
}): ReactElement {
  const { scope, text } = scopeOf(props.typed);
  return (
    <div className="find-scopes" role="group" aria-label="Search Only">
      {FIND_SCOPES.map(({ sign, title }) => {
        const isOn = scope?.sign === sign;
        return (
          <button
            key={sign}
            type="button"
            aria-pressed={isOn}
            title={`Type ${sign} first for the same`}
            onClick={() => {
              props.onChange(isOn ? text : `${sign}${text}`);
            }}
          >
            <span className="sign" aria-hidden="true">
              {sign}
            </span>
            {title}
          </button>
        );
      })}
    </div>
  );
}

/** The palette. */
export function CommandPalette(props: CommandPaletteProps): ReactElement {
  const { state, recent } = props;
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const input = useFocusOnMount<HTMLInputElement>();
  const found = useMemo(
    () => find({ state, typed, recent, whole }),
    [state, typed, recent, whole],
  );
  const groups = [
    ...found.map((group) =>
      groupRows(group, typed, props, (title) => {
        setWhole(new Set([...whole, title]));
      }),
    ),
    ...searches(typed, props.navigate),
  ];
  const rows = groups.flatMap((group) => group.rows);
  const places = new Map(rows.map((row, index) => [row, index]));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector("[aria-current=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, found]);
  const change = (next: string): void => {
    setTyped(next);
    setActive(0);
    setWhole(new Set());
    if (list.current !== null) {
      list.current.scrollTop = 0;
    }
  };
  const run = (row: PaletteRow | undefined): void => {
    if (row?.stays === false) {
      props.onClose();
    } else {
      input.current?.focus();
    }
    row?.run();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const move = MOVES.get(event.key);
    const page = PAGES.get(event.key);
    if (move !== undefined) {
      event.preventDefault();
      setActive(
        (current) => (current + move + rows.length) % Math.max(rows.length, 1),
      );
    } else if (page !== undefined) {
      event.preventDefault();
      setActive((current) => pageFrom(list.current, current, page));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(rows[active]);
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
          value={typed}
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            change(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        <Scopes
          typed={typed}
          onChange={(next) => {
            change(next);
            input.current?.focus();
          }}
        />
        <div className="found" role="group" aria-label="Results" ref={list}>
          {rows.length === 0 ? (
            <p className="empty">Nothing here has that name.</p>
          ) : null}
          {groups.map(({ title, rows: own }) => (
            <section key={title ?? ""} aria-label={title ?? "Go On"}>
              {title === null ? null : <h2>{title}</h2>}
              <ul>
                {own.map((row) => {
                  const index = places.get(row) ?? 0;
                  return (
                    <li key={row.key}>
                      <button
                        type="button"
                        tabIndex={-1}
                        className={index === active ? "active" : ""}
                        aria-current={index === active}
                        // Only a pointer that moves chooses, not one at rest while the list scrolls.
                        onMouseMove={() => {
                          setActive(index);
                        }}
                        onClick={() => {
                          run(row);
                        }}
                      >
                        {row.face}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
