/** @file Picking labels: press those there are, or type one to find or make it. */

import { useState, type ReactElement } from "react";

import { compareKeys } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { labelName } from "../workspace/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";

/** The names of labels that hold what was typed, in the account's order. */
function labelsLike(state: WorkspaceState, typed: string): string[] {
  const needle = typed.trim().replace(/^@/, "").toLowerCase();
  return [...state.label.values()]
    .filter(
      (label) =>
        label.deletedAt === null && label.name.toLowerCase().includes(needle),
    )
    .sort((a, b) => compareKeys(a.order, b.order))
    .map((label) => label.name);
}

/** The picker. */
export function LabelPicker(props: {
  readonly state: WorkspaceState;
  /** The labels already there. */
  readonly chosen: readonly string[];
  readonly onToggle: (name: string) => void;
}): ReactElement {
  const controller = useController();
  const input = useFocusOnMount<HTMLInputElement>();
  const [text, setText] = useState("");
  const found = labelsLike(props.state, text);
  const choose = (typed: string): void => {
    const name = labelName(typed);
    if (name === null) {
      controller.notify("A label is one word without spaces.");
      return;
    }
    props.onToggle(
      found.find((label) => label.toLowerCase() === name.toLowerCase()) ?? name,
    );
    setText("");
  };
  return (
    <div className="label-picker">
      <input
        ref={input}
        aria-label="Find or Make a Label"
        placeholder="Find or make a label"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && text.trim() !== "") {
            event.preventDefault();
            choose(text);
          }
        }}
      />
      {found.map((name) => (
        <button
          key={name}
          type="button"
          className="menu-item"
          aria-pressed={props.chosen.includes(name)}
          onClick={() => {
            choose(name);
          }}
        >
          @{name}
        </button>
      ))}
    </div>
  );
}
