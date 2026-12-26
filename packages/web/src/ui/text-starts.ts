/** @file Beginning to write a list as text: what is kept from then on, until it is saved or put away. */

import { WorkspaceStates, type WorkspaceState } from "@waymark/sync";

import {
  ViewResolver,
  type ActionContext,
  type ListTarget,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import type { UnfinishedText } from "./drafts.ts";

/** What a text about a list begins with. */
export class TextStarts {
  /** A project as text, in its own order and sections whatever the display options. */
  static ofList(
    { state, now }: Pick<ActionContext, "state" | "now">,
    viewRef: ViewRef,
  ): UnfinishedText {
    const source = new ViewResolver(state).resolve(viewRef, now);
    return {
      kind: "edit",
      list: source.title,
      text: null,
      viewRef,
      target: TextStarts.#targetOf(source, state),
      opened: state,
      openedAt: now,
    };
  }

  /** Pasted lines to add to a view, or to the section they were pasted into. */
  static toAdd(
    {
      state,
      view,
      viewRef,
      now,
    }: {
      readonly state: WorkspaceState;
      readonly view: ResolvedView;
      readonly viewRef: ViewRef;
      readonly now: Date;
    },
    text: string,
    sectionId: string | null,
  ): UnfinishedText {
    const usual = TextStarts.#targetOf(view, state);
    const section = state.section.get(sectionId ?? "");
    return {
      kind: "add",
      list: view.title,
      text,
      viewRef,
      target:
        section === undefined
          ? usual
          : { ...usual, projectId: section.projectId, sectionId },
      opened: state,
      openedAt: now,
    };
  }

  /** Where new rows go for a view: its defaults, or the Inbox. */
  static #targetOf(view: ResolvedView, state: WorkspaceState): ListTarget {
    return {
      projectId:
        view.defaults.projectId ?? WorkspaceStates.inboxOf(state)?.id ?? "",
      sectionId: view.defaults.sectionId,
      dueToday: view.defaults.due === "today",
      labels: view.defaults.labels,
    };
  }
}
