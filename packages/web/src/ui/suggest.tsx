/** @file The list of names under a task line while `#`, `/`, `@`, or `+` is being typed. */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";

import {
  suggestionsAt,
  withSuggestion,
  type LineContext,
  type LineEdit,
  type SuggestedKind,
  type Suggestions,
} from "@waymark/core";

import { addProject } from "../workspace/index.js";
import { useController } from "./controller.js";

/** What each kind is called, its sigil, and its list. */
const KINDS: Readonly<
  Record<SuggestedKind, { sigil: string; noun: string; list: string }>
> = {
  project: { sigil: "#", noun: "project", list: "Projects" },
  section: { sigil: "/", noun: "section", list: "Sections" },
  label: { sigil: "@", noun: "label", list: "Labels" },
  assignee: { sigil: "+", noun: "person", list: "People" },
};

/** One row of the list. */
interface Choice {
  readonly name: string;
  readonly isNew: boolean;
}

/** The rows for some suggestions: known names, then the new one. */
function choicesOf(suggestions: Suggestions | null): readonly Choice[] {
  if (suggestions === null) {
    return [];
  }
  const { names, create } = suggestions;
  return [
    ...names.map((name) => ({ name, isNew: false })),
    ...(create === null ? [] : [{ name: create, isNew: true }]),
  ];
}

/** The list; the field keeps the focus, and names the active row. */
function SuggestionList(props: {
  readonly id: string;
  readonly kind: SuggestedKind;
  readonly choices: readonly Choice[];
  /** The active row, or -1. */
  readonly active: number;
  readonly onChoose: (choice: Choice) => void;
}): ReactElement {
  const { id, choices, active, onChoose } = props;
  const { sigil, noun, list } = KINDS[props.kind];
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector("[aria-selected='true']")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, choices]);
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
    </div>
  );
}

/** A task line that names can be picked for. */
export interface SuggestingLine {
  readonly text: string;
  readonly context: LineContext;
  readonly onEdit: (edit: LineEdit) => void;
  /** The element around the field. */
  readonly root: RefObject<HTMLElement | null>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace: boolean;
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

/** The row a key moves to from the active one, around the ends. */
function rowAfter(key: string, active: number, count: number): number {
  if (key === "ArrowDown") {
    return (active + 1) % count;
  }
  return (Math.max(active, 0) - 1 + count) % count;
}

/** What to offer, without places a task cannot go. */
function offered(
  text: string,
  caret: number | null,
  context: LineContext,
  fixedPlace: boolean,
): Suggestions | null {
  const found = caret === null ? null : suggestionsAt(text, caret, context);
  const isPlace = found?.kind === "project" || found?.kind === "section";
  return fixedPlace && isPlace ? null : found;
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
  const suggestions = useMemo(
    () => offered(text, caret, context, line.fixedPlace),
    [text, caret, context, line.fixedPlace],
  );
  const choices = useMemo(() => choicesOf(suggestions), [suggestions]);
  useLayoutEffect(() => {
    const at = caretAfter.current;
    if (at !== null) {
      caretAfter.current = null;
      root.current?.querySelector("input")?.setSelectionRange(at, at);
    }
  }, [text, root]);
  const offerAt = (next: number | null): void => {
    setCaret(next);
    setMoved(null);
  };

  const created = ({ name, isNew }: Choice): boolean =>
    !isNew ||
    suggestions?.kind !== "project" ||
    controller.run(
      addProject(controller.context(), name, null),
      `Added project ${name}`,
    );
  const choose = (choice: Choice): void => {
    if (suggestions !== null && created(choice)) {
      const next = withSuggestion(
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
      setMoved(rowAfter(key, active, choices.length));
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
