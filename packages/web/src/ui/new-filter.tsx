/** @file Writing a filter in the sidebar: its name, and the query that says what it finds. */

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import type { Command } from "@waymark/sync";

import { addFilter, hashOf } from "../workspace/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { selectProblem } from "./marked-query.js";

/** The id of the filter some commands make. */
function idOf(commands: readonly Command[]): string | null {
  const [command] = commands;
  return command?.type === "put" ? command.target.value.id : null;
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
    const result = addFilter(controller.context(), name, query);
    if (!result.ok) {
      setProblem(result.error);
      if (result.query !== undefined) {
        selectProblem(second.current, result.query);
      }
      return;
    }
    props.onSave(result.commands);
    props.onClose();
    const id = idOf(result.commands);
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
        title="What the sidebar calls it."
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
        title="Which tasks it finds, such as today & @home."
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
        <a href={hashOf({ kind: "help", part: "finding" })}>Filter guide</a>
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
