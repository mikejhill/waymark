/** @file Picking labels: press those there are, or type one to find or make it. */

import { OrderKeys } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { labelName } from "../workspace/index.ts";
import { useController } from "./controller.ts";
import { PickList } from "./pick-list.tsx";

/** The names of the labels, in the account's order. */
function labelNames(state: WorkspaceState): string[] {
  return [...state.label.values()]
    .filter((label) => label.deletedAt === null)
    .sort((a, b) => OrderKeys.compare(a.order, b.order))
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
  const names = labelNames(props.state);
  const choose = (typed: string): void => {
    const name = labelName(typed);
    if (name === null) {
      controller.notify("A label is one word without spaces.");
      return;
    }
    props.onToggle(
      names.find((label) => label.toLowerCase() === name.toLowerCase()) ?? name,
    );
  };
  return (
    <PickList
      label="Find or Make a Label"
      items={names.map((name) => [name, `@${name}`])}
      chosen={props.chosen}
      searchable
      onChoose={choose}
      onEnter={choose}
    />
  );
}
