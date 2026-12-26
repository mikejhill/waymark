/** @file The lines that the text of a view starts with. */

import { TaskLineText, type LineContext, type Task } from "@waymark/core";
import {
  ReadingContexts,
  type ActionContext,
  type WorkspaceState,
} from "@waymark/sync";

import { People } from "./people.ts";
import { ViewResolver } from "./view-resolver.ts";
import type { ViewRef } from "./views.ts";

/** Where a task is: under which other, and in what project and section. */
export interface TaskPlace {
  readonly parentId: string | null;
  readonly projectId: string;
  readonly sectionId: string | null;
}

/** Something in a list when its text was opened: a section, or a task and where it was. */
export type ListEntry = {
  /** What its line begins with. */
  readonly number: number;
} & (
  | { readonly kind: "section"; readonly id: string; readonly name: string }
  | {
      readonly kind: "task";
      readonly id: string;
      readonly depth: number;
      readonly text: string;
      readonly description: string;
      readonly place: TaskPlace;
    }
);

/** The lines a view's text starts with. */
export class ListEntries {
  /** What a task is read in: a sub-task goes where its task is, so a place is only text in it. */
  static rowContext(
    { state, now }: Pick<ActionContext, "state" | "now">,
    projectId: string | null,
    depth: number,
  ): LineContext {
    const context = new ReadingContexts(state).forLine(now, [], projectId);
    return depth === 0
      ? context
      : { ...context, projects: [], sections: new Map() };
  }

  /**
   * What is in a project, in the order shown, numbered from 1. Sub-tasks that are folded away are
   * there too: what a text leaves out is deleted, so nothing may be left out of it unseen.
   */
  static of(
    ref: ViewRef,
    context: Pick<ActionContext, "state" | "now">,
  ): ListEntry[] {
    const view = new ViewResolver(context.state).resolve(ref, context.now);
    const { projectId } = view.defaults;
    const contexts = [0, 1].map((depth) =>
      ListEntries.rowContext(context, projectId, depth),
    );
    const entries: ListEntry[] = [];
    for (const { sectionId, title, nodes } of view.groups) {
      if (sectionId !== null) {
        entries.push({
          kind: "section",
          number: entries.length + 1,
          id: sectionId,
          name: title ?? "",
        });
      }
      for (const { task, depth } of nodes) {
        const reading = contexts[Math.min(depth, 1)];
        const { parentId, projectId: inProject, sectionId: inSection } = task;
        entries.push({
          kind: "task",
          number: entries.length + 1,
          id: task.id,
          depth,
          text:
            reading === undefined
              ? task.title
              : ListEntries.#taskText(task, context.state, reading),
          description: task.description,
          place: { parentId, projectId: inProject, sectionId: inSection },
        });
      }
    }
    return entries;
  }

  /** A task as its line, without the project and section, which the list implies. */
  static #taskText(
    task: Task,
    state: WorkspaceState,
    context: LineContext,
  ): string {
    return TaskLineText.format(
      {
        title: task.title,
        priority: task.priority,
        projectName: null,
        sectionName: null,
        labels: task.labels,
        assigneeName: new People(state).assigneeName(task),
        due: task.due,
        deadline: task.deadline,
        durationMinutes: task.durationMinutes,
        reminders: task.reminders ?? [],
        uncompletable: task.uncompletable,
      },
      context,
    );
  }
}
