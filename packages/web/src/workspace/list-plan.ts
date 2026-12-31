/** @file What the text of a list says, line by line. */

import { TaskLineParser, type Task, type TaskDraft } from "@waymark/core";
import type { ActionContext, AddDefaults, Command } from "@waymark/sync";

import { ListEntries, type ListEntry, type TaskPlace } from "./list-entries.ts";
import type { LineProblem, NumberedLine } from "./list-lines.ts";

/** Where new rows go and what they start with. */
export interface ListTarget {
  readonly projectId: string;
  readonly sectionId: string | null;
  /** The day of a new task that says none. */
  readonly due: AddDefaults["due"];
  readonly labels: readonly string[];
}

/** One thing that saving the text does, to be read before it is done. */
export interface ListEdit {
  readonly kind: "added" | "changed" | "moved" | "deleted";
  readonly name: string;
  /** What changes, where it goes, or what goes with it. */
  readonly detail: string;
}

/** An entry for a task. */
export type TaskEntry = Extract<ListEntry, { kind: "task" }>;

/** An entry for a section. */
export type SectionEntry = Extract<ListEntry, { kind: "section" }>;

/** A section as written: one that is there, or a new one. */
export interface PlannedSection {
  readonly line: Extract<NumberedLine, { kind: "section" }>;
  readonly entry: SectionEntry | undefined;
  readonly id: string;
}

/** A task as written. */
export interface PlannedTask {
  readonly line: Extract<NumberedLine, { kind: "task" }>;
  readonly entry: TaskEntry | undefined;
  readonly current: Task | undefined;
  readonly id: string;
  readonly place: TaskPlace;
  readonly draft: TaskDraft;
  /** Someone else moved it meanwhile, and the text did not: it stays where they put it. */
  readonly away: boolean;
}

/** What the lines of a text say, and what they change. */
export class ListPlan {
  readonly context: ActionContext;
  readonly target: ListTarget;
  readonly entries: readonly ListEntry[];
  readonly commands: Command[] = [];
  readonly edits: ListEdit[] = [];
  readonly problems: LineProblem[] = [];
  readonly sections: PlannedSection[] = [];
  readonly tasks: PlannedTask[] = [];
  /** What no line has the number of, by id. */
  readonly gone = new Set<string>();

  constructor(
    context: ActionContext,
    target: ListTarget,
    entries: readonly ListEntry[],
  ) {
    this.context = context;
    this.target = target;
    this.entries = entries;
  }

  /** What a line says of its task. */
  draftOf(text: string, depth: number): TaskDraft {
    return TaskLineParser.parse(
      text,
      ListEntries.rowContext(this.context, this.target.projectId, depth),
    );
  }

  /** What a section is called above a line, or was before. */
  #sectionName(sectionId: string | null, at: number): string | undefined {
    const written = this.sections.findLast(
      ({ id, line }) => id === sectionId && line.at < at,
    );
    return (
      written?.line.name ??
      this.context.state.section.get(sectionId ?? "")?.name
    );
  }

  /** Where a task goes, in words. */
  nameOf({ parentId, projectId, sectionId }: TaskPlace, at: number): string {
    if (parentId !== null) {
      const parent = this.tasks.find(({ id }) => id === parentId);
      return `under ${parent?.draft.title ?? "another task"}`;
    }
    const { state } = this.context;
    if (projectId !== this.target.projectId) {
      return `to ${state.project.get(projectId)?.name ?? "another project"}`;
    }
    const name = this.#sectionName(sectionId, at);
    return name === undefined ? "above the sections" : `to ${name}`;
  }

  /** The section of a place, when the text deletes it. */
  sectionLost({ parentId, sectionId }: TaskPlace): string | null {
    return parentId === null && sectionId !== null && this.gone.has(sectionId)
      ? (this.context.state.section.get(sectionId)?.name ?? null)
      : null;
  }

  /**
   * The task or section that takes along what is in a place when it is deleted, or null. What the
   * text keeps takes nothing along, whatever it is in now.
   */
  holderGone(place: TaskPlace): string | null {
    const kept = new Map(this.tasks.map((task) => [task.id, task.place]));
    const seen = new Set<string>();
    let { parentId, sectionId } = place;
    while (parentId !== null && !seen.has(parentId)) {
      if (this.gone.has(parentId)) {
        return parentId;
      }
      seen.add(parentId);
      const next = kept.get(parentId) ?? this.context.state.task.get(parentId);
      ({ parentId, sectionId } = next ?? { parentId: null, sectionId });
    }
    return sectionId !== null && this.gone.has(sectionId) ? sectionId : null;
  }
}
