/** @file Writing a filter in the sidebar: its name, and the query that says what it finds. */

import type { Command } from "@waymark/sync";
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import "./lesser-panes.css";

import { FilterActions, Routes } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { QueryCursor } from "./MarkedQuery.tsx";

/** The filter that commands make. */
class MadeFilter {
  /** The id of the filter some commands make. */
  static idOf(commands: readonly Command[]): string | null {
    const [command] = commands;
    return command?.type === "put" ? command.target.value.id : null;
  }
}

/** The two fields. Enter saves, Escape leaves, and a query that cannot be read says why. */
export function NewFilter(props: {
  readonly onSave: (commands: readonly Command[]) => void;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const first = useFocusOnMount<HTMLInputElement>();
  const second = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();
  const save = (): void => {
    const result = new FilterActions(controller.context()).add(name, query);
    if (!result.ok) {
      setProblem(result.error);
      if (result.query !== undefined) {
        QueryCursor.selectProblem(second.current, result.query);
      }
      return;
    }
    props.onSave(result.commands);
    props.onClose();
    const id = MadeFilter.idOf(result.commands);
    if (id !== null) {
      controller.navigate({ kind: "saved", id });
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      props.onClose();
    }
  };
  return (
    <form
      className="new-filter"
      aria-label="New Filter"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <input
        ref={first}
        className="inline-input"
        aria-label="Filter Name"
        title="The name in the sidebar."
        placeholder="Filter name"
        value={name}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          setName(event.target.value);
          setProblem(null);
        }}
      />
      <input
        ref={second}
        className="inline-input query"
        aria-label="Query"
        title="The tasks to show, such as today & @home."
        aria-describedby={problem === null ? undefined : problemId}
        placeholder="today & @home"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          setQuery(event.target.value);
          setProblem(null);
        }}
      />
      {problem === null ? null : (
        <p id={problemId} className="query-error" role="alert">
          {problem}
        </p>
      )}
      <div className="new-filter-actions">
        <a href={Routes.hashOf({ kind: "help", part: "finding" })}>
          Filter guide
        </a>
        <button type="button" className="quiet small" onClick={props.onClose}>
          Cancel
        </button>
        <button type="submit" className="small">
          Save
        </button>
      </div>
    </form>
  );
}
