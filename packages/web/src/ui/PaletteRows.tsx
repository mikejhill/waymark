/** @file The rows of the search. */

import type { WorkspaceState } from "@waymark/sync";
import { Fragment, type ReactElement } from "react";

import {
  Findables,
  FindText,
  Views,
  type Findable,
  type FindCommand,
  type FoundGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { Icon, type IconName } from "./Icons.tsx";
import { PlaceIcons } from "./place-icons.ts";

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
      <Icon name={PaletteRows.iconFor(props.item)} />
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
        {FindText.markedParts(item.title, typed).map(
          ({ text, found }, index) =>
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

/** What the search can do, by the names its commands have. */
type Commands = Readonly<Record<FindCommand, () => void>>;

/** Those that the page gives the search; the others it does by itself. */
export type GivenCommands = Omit<Commands, "team">;

/** One row: a result, or a way to go on. */
export interface PaletteRow {
  readonly key: string;
  readonly face: ReactElement;
  /** Whether choosing it leaves the search open. */
  readonly stays: boolean;
  readonly run: () => void;
}

/** Rows under a heading, or without one. */
export interface PaletteGroup {
  readonly title: string | null;
  readonly rows: readonly PaletteRow[];
}

/** What the search can do with a result. */
export interface PaletteActions {
  readonly commands: Commands;
  readonly navigate: (ref: ViewRef) => void;
  readonly openTask: (taskId: string) => void;
}

/** The rows of the search, and what they do. */
export class PaletteRows {
  static readonly pages = new Map([
    ["PageDown", 1],
    ["PageUp", -1],
  ]);

  /** The icon of a result: that of the place or command itself, and a plus for what adds something. */
  static iconFor({ kind, target }: Findable): IconName {
    switch (target.type) {
      case "place":
        return kind === "command" ? "plus" : PlaceIcons.of(target.ref);
      case "command":
        return PlaceIcons.commands[target.id];
      case "task":
        return "check";
    }
  }

  /** The rows of a heading, with one for the results that are left out. */
  static groupRows(
    { title, items, total }: FoundGroup,
    typed: string,
    props: PaletteActions,
    showAll: (title: string) => void,
  ): PaletteGroup {
    return {
      title,
      rows: [
        ...items.map((item): PaletteRow => ({
          key: `${title}/${item.key}`,
          stays: false,
          run: () => {
            PaletteRows.#choose(item, props);
          },
          face: <Face item={item} typed={typed} heading={title} />,
        })),
        ...(items.length === total
          ? []
          : [
              PaletteRows.#plainRow(
                `${title}/all`,
                "dots",
                { text: `Show all ${String(total)}` },
                {
                  stays: true,
                  run: () => {
                    showAll(title);
                  },
                },
              ),
            ]),
      ],
    };
  }

  /** Tasks that mean something like what is typed, last, so that nothing above moves when they come. */
  static similar(
    ids: readonly string[],
    found: readonly FoundGroup[],
    state: WorkspaceState,
    props: PaletteActions,
  ): PaletteGroup[] {
    const shown = new Set(
      found.flatMap(({ items }) => items.map(({ key }) => key)),
    );
    const items = ids
      .map((id) => new Findables(state).taskResult(id))
      .filter((item) => item !== null)
      .filter(({ key }) => !shown.has(key));
    return items.length === 0
      ? []
      : [
          PaletteRows.groupRows(
            { title: "Similar Tasks", items, total: items.length },
            "",
            props,
            () => undefined,
          ),
        ];
  }

  /** The ways to go on with what is typed: through everything, or as a filter. */
  static searches(
    typed: string,
    navigate: PaletteActions["navigate"],
  ): PaletteGroup[] {
    const { scope, text } = FindText.scopeOf(typed);
    if (text === "" || scope?.sign === ">") {
      return [];
    }
    const query = typed.trim();
    return [
      {
        title: null,
        rows: [
          PaletteRows.#plainRow(
            "search",
            "search",
            {
              text: `Search everything for "${text}"`,
              hint: "Titles, Descriptions, and Comments",
            },
            {
              run: () => {
                navigate({ kind: "query", query: Views.searchQuery(text) });
              },
            },
          ),
          PaletteRows.#plainRow(
            "query",
            "filter",
            { text: query, hint: "Run as Filter" },
            {
              run: () => {
                navigate({ kind: "query", query });
              },
            },
          ),
        ],
      },
    ];
  }

  /** The row a page further on or back from one, by what is in sight of the list; at an end, the last one there. */
  static pageFrom(list: HTMLElement | null, at: number, step: number): number {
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
      ? Math.min(
          Math.max(rows.findLastIndex(isWithin), at + 1),
          rows.length - 1,
        )
      : Math.max(Math.min(rows.findIndex(isWithin), at - 1), 0);
  }

  /** Do what a result stands for. */
  static #choose({ target }: Findable, props: PaletteActions): void {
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
  static #plainRow(
    key: string,
    icon: IconName,
    { text, hint }: { readonly text: string; readonly hint?: string },
    { run, stays = false }: Pick<PaletteRow, "run"> & Partial<PaletteRow>,
  ): PaletteRow {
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
}
