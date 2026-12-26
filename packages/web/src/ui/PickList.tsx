/** @file A list to pick from: the first few, and a field that finds the rest (P5). */

import { useState, type ReactElement, type ReactNode } from "react";

import { useFocusForKeys } from "./Focus.tsx";

/** Something to pick: what it is known by, and its name. */
export type PickItem = readonly [id: string, name: string];

/** List settings. */
export interface PickListProps {
  /** What the field is called: "Find a Project". */
  readonly label: string;
  readonly items: readonly PickItem[];
  /** Those that are chosen now; they keep their place in the list. */
  readonly chosen: readonly string[];
  readonly onChoose: (id: string) => void;
  /** What Enter does with what is typed, where that can be something new. */
  readonly onEnter?: ((typed: string) => void) | undefined;
  /** Whether the field shows however few there are. */
  readonly searchable?: boolean;
  /** What an item shows; its name when not said. */
  readonly face?: (name: string) => ReactNode;
}

/** Which items of a list to show. */
export class PickItems {
  /** How many are shown at once; the others are found by typing. */
  static readonly shown = 8;

  /** The items that hold what was typed: the one with that very name first, then those that begin with it. */
  static like(items: readonly PickItem[], typed: string): readonly PickItem[] {
    const needle = typed.trim().toLowerCase();
    if (needle === "") {
      return items;
    }
    const rank = ([, name]: PickItem): number => {
      const lower = name.toLowerCase();
      return lower === needle ? 0 : lower.startsWith(needle) ? 1 : 2;
    };
    return items
      .filter(([, name]) => name.toLowerCase().includes(needle))
      .sort((a, b) => rank(a) - rank(b));
  }

  /** The few that show at once, in the order they have: the first ones, and all that are chosen. */
  static fewOf(
    items: readonly PickItem[],
    chosen: readonly string[],
  ): readonly PickItem[] {
    // One more fits where the line about the rest would be.
    if (items.length <= PickItems.shown + 1) {
      return items;
    }
    const isChosen = ([id]: PickItem): boolean => chosen.includes(id);
    const all = items.filter(isChosen);
    const few = new Set(
      [...all, ...items.filter((item) => !isChosen(item))].slice(
        0,
        Math.max(PickItems.shown, all.length),
      ),
    );
    return items.filter((item) => few.has(item));
  }
}

/** Things to choose from, with a search when they are many. */
export function PickList(props: PickListProps): ReactElement {
  const { label, items, chosen, onChoose, onEnter } = props;
  const [typed, setTyped] = useState("");
  const isLong =
    props.searchable === true || items.length > PickItems.shown + 1;
  const input = useFocusForKeys<HTMLInputElement>();
  // In a short list the keys begin at what is chosen.
  const first = useFocusForKeys<HTMLButtonElement>();
  const found = PickItems.like(items, typed);
  // What was typed for comes best first, whatever is chosen.
  const shown = PickItems.fewOf(found, typed.trim() === "" ? chosen : []);
  const start = Math.max(
    shown.findIndex(([id]) => chosen.includes(id)),
    0,
  );
  const more = found.length - shown.length;
  const enter = (): void => {
    if (onEnter !== undefined) {
      onEnter(typed);
      setTyped("");
    } else if (shown[0] !== undefined) {
      onChoose(shown[0][0]);
    }
  };
  return (
    <div className="pick-list">
      {isLong ? (
        <input
          ref={input}
          aria-label={label}
          placeholder={`${label.charAt(0)}${label.slice(1).toLowerCase()}`}
          value={typed}
          autoComplete="off"
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return;
            }
            if (event.key === "Enter" && typed.trim() !== "") {
              event.preventDefault();
              enter();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              event.currentTarget.parentElement
                ?.querySelector<HTMLElement>("button")
                ?.focus();
            }
          }}
        />
      ) : null}
      {shown.map(([id, name], index) => (
        <button
          ref={index === start && !isLong ? first : undefined}
          key={id}
          type="button"
          className="menu-item"
          aria-pressed={chosen.includes(id)}
          onClick={() => {
            onChoose(id);
            setTyped("");
          }}
        >
          {props.face?.(name) ?? name}
        </button>
      ))}
      {more > 0 ? (
        <p className="hint">{String(more)} more. Type to find them.</p>
      ) : null}
      {found.length === 0 && onEnter === undefined ? (
        <p className="hint">Nothing has that name.</p>
      ) : null}
    </div>
  );
}
