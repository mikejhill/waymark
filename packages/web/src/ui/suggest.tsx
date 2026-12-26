/** @file The list of names under a task line while `#`, `/`, `@`, or `+` is being typed. */

import {
  TaskLineParser,
  NameSuggestions,
  LineEdits,
  type LineContext,
  type LineEdit,
  type SuggestedKind,
  type Suggestions,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";

import {
  acceptsTasks,
  ProjectActions,
  Destinations,
} from "../workspace/index.ts";
import { useController, type Controller } from "./controller.ts";
import { SHOWN } from "./pick-list.tsx";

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
    ...names.slice(0, SHOWN).map((name) => ({ name, isNew: false })),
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
  /** How many names there are besides these. */
  readonly more: number;
  readonly onChoose: (choice: Choice) => void;
}): ReactElement {
  const { id, choices, active, onChoose } = props;
  const { sigil, noun, list } = KINDS[props.kind];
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

/** A task line that names can be picked for. */
export interface SuggestingLine {
  readonly text: string;
  readonly context: LineContext;
  readonly onEdit: (edit: LineEdit) => void;
  /** The element around the field. */
  readonly root: RefObject<HTMLElement | null>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace: boolean;
  /** The project of a task whose line names none; the Inbox when there is none. */
  readonly projectId: string | null | undefined;
  /** The project meant when several have the name in the line. */
  readonly atHand: string | undefined;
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

/** The project the task in a line goes to. */
function projectOf(line: SuggestingLine, state: WorkspaceState): string {
  const { projectName } = TaskLineParser.parse(line.text, line.context);
  const projectId = line.projectId ?? null;
  return new Destinations(state).projectIdFor(
    projectName,
    projectId,
    line.atHand ?? projectId,
  );
}

/** Whether a suggestion is for a place the task can go to. */
function isPlace(kind: SuggestedKind): boolean {
  return kind === "project" || kind === "section";
}

/** What to offer, without places a task cannot go or that the reader cannot make. */
function offered(
  line: SuggestingLine,
  caret: number | null,
  state: WorkspaceState,
): Suggestions | null {
  const found =
    caret === null ? null : NameSuggestions.at(line.text, caret, line.context);
  if (found === null || (line.fixedPlace && isPlace(found.kind))) {
    return null;
  }
  return found.kind === "section" && found.create !== null
    ? withMakeable(found, acceptsTasks(state, projectOf(line, state)))
    : found;
}

/** Sections to offer, with a new one only where the reader may add it. */
function withMakeable(
  found: Suggestions,
  mayMake: boolean,
): Suggestions | null {
  if (mayMake) {
    return found;
  }
  return found.names.length === 0 ? null : { ...found, create: null };
}

/** Make the project or section that was picked; a label is made with its task. Returns whether the line can name it. */
function make(
  controller: Controller,
  line: SuggestingLine,
  kind: SuggestedKind,
  name: string,
): boolean {
  const context = controller.context();
  switch (kind) {
    case "project":
      return controller.run(
        new ProjectActions(context).add(name, null),
        `Added project ${name}`,
      );
    case "section":
      return controller.run(
        new ProjectActions(context).addSection(
          projectOf(line, context.state),
          name,
        ),
        `Added section ${name}`,
      );
    case "label":
    case "assignee":
      return true;
  }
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
  const suggestions = offered(line, caret, controller.context().state);
  const choices = choicesOf(suggestions);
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

  const choose = (choice: Choice): void => {
    if (
      suggestions !== null &&
      (!choice.isNew || make(controller, line, suggestions.kind, choice.name))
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
        more={Math.max(0, suggestions.names.length - SHOWN)}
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
