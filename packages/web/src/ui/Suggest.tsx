/** @file The list of names under a task line while `#`, `/`, `@`, or `+` is being typed. */

import { LineEdits, type SuggestedKind } from "@waymark/core";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { useController } from "./Controller.tsx";
import { Offers, type Choice, type SuggestingLine } from "./offers.ts";
import { PickItems } from "./PickList.tsx";

/** The list; the field keeps the focus, and names the active row. */
function SuggestionList(props: {
  readonly id: string;
  readonly kind: SuggestedKind;
  readonly choices: readonly Choice[];
  /** The active row, or -1. */
  readonly active: number;
  /** How many names there are besides these. */
  readonly more: number;
  readonly onChoose: (choice: Choice) => void;
}): ReactElement {
  const { id, choices, active, onChoose } = props;
  const { sigil, noun, list } = Offers.kinds[props.kind];
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector("[aria-selected='true']")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, choices.length]);
  return (
    <div
      ref={root}
      id={id}
      className="suggestions"
      role="listbox"
      aria-label={list}
    >
      {choices.map((choice, index) => (
        <button
          key={`${String(choice.isNew)}-${choice.name}`}
          id={`${id}-${String(index)}`}
          type="button"
          role="option"
          className="suggestion"
          aria-selected={index === active}
          tabIndex={-1}
          // Pressing a row must not take the focus, which would close the list.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            onChoose(choice);
          }}
        >
          <span className="sigil" aria-hidden="true">
            {choice.isNew ? "+" : sigil}
          </span>
          <span>
            {choice.isNew ? `Create ${noun} “${choice.name}”` : choice.name}
          </span>
        </button>
      ))}
      {props.more > 0 ? (
        <p className="hint">{String(props.more)} more. Type to find them.</p>
      ) : null}
    </div>
  );
}

/** What a field needs to offer names. */
export interface Suggesting {
  readonly list: ReactElement | null;
  /** What ties the field to the list for assistive technology. */
  readonly aria: {
    readonly "aria-controls"?: string;
    readonly "aria-activedescendant"?: string;
  };
  /** Offer names at the caret, or with null, close the list. */
  readonly offerAt: (caret: number | null) => void;
  /** Handle a key; true when the list took it. */
  readonly takesKey: (key: string) => boolean;
}

/** The names to offer at the caret, which one is active, and what picking one does. */
export function useSuggesting(line: SuggestingLine): Suggesting {
  const { text, context, onEdit, root } = line;
  const controller = useController();
  const id = useId();
  // Null while the list is closed: before typing, after a choice, and after Escape.
  const [caret, setCaret] = useState<number | null>(null);
  const [moved, setMoved] = useState<number | null>(null);
  const caretAfter = useRef<number | null>(null);
  const suggestions = Offers.of(line, caret, controller.context().state);
  const choices = Offers.choicesOf(suggestions);
  useLayoutEffect(() => {
    const at = caretAfter.current;
    if (at !== null) {
      caretAfter.current = null;
      root.current?.querySelector("textarea")?.setSelectionRange(at, at);
    }
  }, [text, root]);
  const offerAt = (next: number | null): void => {
    setCaret(next);
    setMoved(null);
  };

  const choose = (choice: Choice): void => {
    if (
      suggestions !== null &&
      (!choice.isNew ||
        Offers.make(controller, line, suggestions.kind, choice.name))
    ) {
      const next = LineEdits.pick(
        text,
        suggestions,
        choice.name,
        context.disabled,
      );
      caretAfter.current = next.caret;
      onEdit(next);
      offerAt(null);
    }
  };

  const active = Math.min(
    moved ?? (suggestions?.eager === true ? 0 : -1),
    choices.length - 1,
  );
  const takesKey = (key: string): boolean => {
    if (choices.length === 0) {
      return false;
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      setMoved(Offers.rowAfter(key, active, choices.length));
      return true;
    }
    if (key === "Escape") {
      offerAt(null);
      return true;
    }
    const choice = choices[active];
    if ((key === "Enter" || key === "Tab") && choice !== undefined) {
      choose(choice);
      return true;
    }
    return false;
  };

  if (suggestions === null) {
    return { list: null, aria: {}, offerAt, takesKey };
  }
  return {
    list: (
      <SuggestionList
        id={id}
        kind={suggestions.kind}
        choices={choices}
        active={active}
        more={Math.max(0, suggestions.names.length - PickItems.shown)}
        onChoose={choose}
      />
    ),
    aria: {
      "aria-controls": id,
      ...(active === -1
        ? {}
        : { "aria-activedescendant": `${id}-${String(active)}` }),
    },
    offerAt,
    takesKey,
  };
}
