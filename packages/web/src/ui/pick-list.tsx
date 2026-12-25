/** @file A list to pick from: the first few, and a field that finds the rest (P5). */

import { useState, type ReactElement, type ReactNode } from "react";

import { useFocusForKeys } from "./focus.js";

/** How many are shown at once; the others are found by typing. */
export const SHOWN = 8;

/** Something to pick: what it is known by, and its name. */
export type PickItem = readonly [id: string, name: string];

/** List settings. */
export interface PickListProps {
  /** What the field is called: "Find a Project". */
  readonly label: string;
  readonly items: readonly PickItem[];
  /** Those that are chosen now, which come first. */
  readonly chosen: readonly string[];
  readonly onChoose: (id: string) => void;
  /** What Enter does with what is typed, where that can be something new. */
  readonly onEnter?: ((typed: string) => void) | undefined;
  /** Whether the field shows however few there are. */
  readonly searchable?: boolean;
  /** What an item shows; its name when not said. */
  readonly face?: (name: string) => ReactNode;
}

/** The items that hold what was typed: the one with that very name first, then those that begin with it. */
export function itemsLike(
  items: readonly PickItem[],
  typed: string,
  chosen: readonly string[],
): readonly PickItem[] {
  const needle = typed.trim().toLowerCase();
  const rank = ([id, name]: PickItem): number => {
    if (needle === "") {
      return chosen.includes(id) ? 0 : 1;
    }
    const lower = name.toLowerCase();
    return lower === needle ? 0 : lower.startsWith(needle) ? 1 : 2;
  };
  return items
    .filter(([, name]) => name.toLowerCase().includes(needle))
    .sort((a, b) => rank(a) - rank(b));
}

/** The list. */
export function PickList(props: PickListProps): ReactElement {
  const { label, items, chosen, onChoose, onEnter } = props;
  const [typed, setTyped] = useState("");
  const isLong = props.searchable === true || items.length > SHOWN + 1;
  const input = useFocusForKeys<HTMLInputElement>();
  // In a short list the keys begin at what is chosen.
  const first = useFocusForKeys<HTMLButtonElement>();
  const found = itemsLike(items, typed, chosen);
  // One more fits where the line about the rest would be.
  const shown = found.length === SHOWN + 1 ? found : found.slice(0, SHOWN);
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
          ref={index === 0 && !isLong ? first : undefined}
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
