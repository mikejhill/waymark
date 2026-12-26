/** @file What a line offers while it is typed. */

import {
  NameSuggestions,
  TaskLineParser,
  type LineContext,
  type LineEdit,
  type SuggestedKind,
  type Suggestions,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { RefObject } from "react";

import {
  Destinations,
  ProjectActions,
  ViewContents,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { PickItems } from "./PickList.tsx";

/** One row of the list. */
export interface Choice {
  readonly name: string;
  readonly isNew: boolean;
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

/** What a line offers while it is typed, and what picking it does. */
export class Offers {
  /** What each kind is called, its sigil, and its list. */
  static readonly kinds: Readonly<
    Record<SuggestedKind, { sigil: string; noun: string; list: string }>
  > = {
    project: { sigil: "#", noun: "project", list: "Projects" },
    section: { sigil: "/", noun: "section", list: "Sections" },
    label: { sigil: "@", noun: "label", list: "Labels" },
    assignee: { sigil: "+", noun: "person", list: "People" },
  };

  /** The rows for some suggestions: known names, then the new one. */
  static choicesOf(suggestions: Suggestions | null): readonly Choice[] {
    if (suggestions === null) {
      return [];
    }
    const { names, create } = suggestions;
    return [
      ...names
        .slice(0, PickItems.shown)
        .map((name) => ({ name, isNew: false })),
      ...(create === null ? [] : [{ name: create, isNew: true }]),
    ];
  }

  /** The row a key moves to from the active one, around the ends. */
  static rowAfter(key: string, active: number, count: number): number {
    if (key === "ArrowDown") {
      return (active + 1) % count;
    }
    return (Math.max(active, 0) - 1 + count) % count;
  }

  /** What to offer, without places a task cannot go or that the reader cannot make. */
  static of(
    line: SuggestingLine,
    caret: number | null,
    state: WorkspaceState,
  ): Suggestions | null {
    const found =
      caret === null
        ? null
        : NameSuggestions.at(line.text, caret, line.context);
    if (found === null || (line.fixedPlace && Offers.#isPlace(found.kind))) {
      return null;
    }
    return found.kind === "section" && found.create !== null
      ? Offers.#withMakeable(
          found,
          new ViewContents(state).areTakenBy(Offers.#projectOf(line, state)),
        )
      : found;
  }

  /** Make the project or section that was picked; a label is made with its task. Returns whether the line can name it. */
  static make(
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
            Offers.#projectOf(line, context.state),
            name,
          ),
          `Added section ${name}`,
        );
      case "label":
      case "assignee":
        return true;
    }
  }

  /** The project the task in a line goes to. */
  static #projectOf(line: SuggestingLine, state: WorkspaceState): string {
    const { projectName } = TaskLineParser.parse(line.text, line.context);
    const projectId = line.projectId ?? null;
    return new Destinations(state).projectIdFor(
      projectName,
      projectId,
      line.atHand ?? projectId,
    );
  }

  /** Whether a suggestion is for a place the task can go to. */
  static #isPlace(kind: SuggestedKind): boolean {
    return kind === "project" || kind === "section";
  }

  /** Sections to offer, with a new one only where the reader may add it. */
  static #withMakeable(
    found: Suggestions,
    mayMake: boolean,
  ): Suggestions | null {
    if (mayMake) {
      return found;
    }
    return found.names.length === 0 ? null : { ...found, create: null };
  }
}
