/**
 * @file A list as plain text, and text read as a list (P8). Every line says by itself what it is:
 * `##` begins a section, `>` a line of the description of the task above it, and anything else is
 * a task, as far in as it is indented. The `[3]` in front of what is already in the list names it,
 * so that what a line stands for is never guessed.
 */

import { formatTaskLine, type Task } from "@waymark/core";
import {
  lineContextFor,
  type ActionContext,
  type WorkspaceState,
} from "@waymark/sync";

import { assigneeName } from "./people.js";
import { resolveView, type ViewRef } from "./views.js";

/** One row of list text. */
export type ListLine =
  | {
      readonly kind: "task";
      readonly depth: number;
      readonly text: string;
      readonly description: string;
    }
  | { readonly kind: "section"; readonly name: string };

/** A row as it was read, with the number in front of it. */
export type NumberedLine = ListLine & {
  /** The line of the text it is on, from 1. */
  readonly at: number;
  /** What it stands for, or null for something new. */
  readonly number: number | null;
};

/** What is wrong with a line. */
export interface LineProblem {
  readonly at: number;
  readonly message: string;
}

/** A text as rows, and what could not be read in it. */
export interface ReadList {
  readonly lines: readonly NumberedLine[];
  readonly problems: readonly LineProblem[];
}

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

const SECTION = /^\s*#{1,6}(?:\s+(.*))?$/;
const DESCRIPTION = /^\s*>(?: (.*)|(.*))$/;
const NUMBER = /^\[(\d{1,6})\](?:\s+|$)/;
const BULLET = /^(?:[-+*] |\[[ xX]\] )+/;
/** What a new line cannot begin with and still be that task. */
const NEEDS_ESCAPE = /^(?:#{1,6}(?:\s|$)|>|\[\d{1,6}\]|[-+] |\[[ xX]\] )/;

/** Leading indentation in levels: a tab or two spaces is one level. */
function indentOf(raw: string): number {
  const lead = /^[\t ]*/.exec(raw)?.[0] ?? "";
  const tabs = lead.length - lead.replaceAll("\t", "").length;
  return Math.floor((lead.length + tabs) / 2);
}

/** The number in front of a line, and the rest of it. */
function numbered(text: string): {
  readonly number: number | null;
  readonly rest: string;
} {
  const found = NUMBER.exec(text);
  return found === null
    ? { number: null, rest: text }
    : { number: Number(found[1]), rest: text.slice(found[0].length).trim() };
}

/** A new task's text without the bullet or box a pasted list has. */
function withoutBullet(text: string): string {
  // A star makes a task that is only a note, so it is a bullet only in front of a box.
  const bullet = BULLET.exec(text)?.[0] ?? "";
  return bullet === "* " ? text : text.slice(bullet.length).trim();
}

/** Collects the rows of a text. */
class ListReader {
  readonly lines: NumberedLine[] = [];
  readonly problems: LineProblem[] = [];
  /** The lines of the description of the last task. */
  readonly #about: string[][] = [];

  /** Read one line. */
  read(raw: string, at: number): void {
    if (raw.trim() === "") {
      return;
    }
    const section = SECTION.exec(raw);
    const about = DESCRIPTION.exec(raw);
    if (section !== null) {
      this.#section((section[1] ?? "").trim(), at);
    } else if (about !== null) {
      this.#describe(about[1] ?? about[2] ?? "", at);
    } else {
      this.#task(raw, at);
    }
  }

  /** The rows, each task with its description. */
  done(): ReadList {
    return {
      lines: this.lines.map((line, index) =>
        line.kind === "section"
          ? line
          : { ...line, description: (this.#about[index] ?? []).join("\n") },
      ),
      problems: this.problems,
    };
  }

  /** Read the line of a section. */
  #section(text: string, at: number): void {
    const { number, rest } = numbered(text);
    const name = number === null ? rest.replace(/^\\(?=\[\d)/, "") : rest;
    if (name === "") {
      this.problems.push({ at, message: "This section has no name." });
    }
    this.lines.push({ kind: "section", name, at, number });
  }

  /** Read a line of a description. */
  #describe(text: string, at: number): void {
    const index = this.lines.length - 1;
    if (this.lines[index]?.kind !== "task") {
      this.problems.push({
        at,
        message: "A description goes under its task, and there is none above.",
      });
      return;
    }
    (this.#about[index] ??= []).push(text);
  }

  /** Read the line of a task. */
  #task(raw: string, at: number): void {
    const { number, rest } = numbered(raw.trim());
    const above = this.lines.at(-1);
    const deepest = above?.kind === "task" ? above.depth + 1 : 0;
    this.lines.push({
      kind: "task",
      depth: Math.min(indentOf(raw), deepest),
      text: number === null ? withoutBullet(rest) : rest,
      description: "",
      at,
      number,
    });
  }
}

/** Read list text. Blank lines are skipped, and indentation never jumps a level. */
export function readList(text: string): ReadList {
  const reader = new ListReader();
  text.split(/\r?\n/).forEach((raw, index) => {
    reader.read(raw, index + 1);
  });
  return reader.done();
}

/** The lines of a description, under a task at some depth. */
function descriptionLines(description: string, depth: number): string[] {
  const lead = "  ".repeat(depth + 1);
  return description === ""
    ? []
    : description
        .split(/\r?\n/)
        .map((line) => (line === "" ? `${lead}>` : `${lead}> ${line}`));
}

/** Rows as text. Without numbers, what would read as something else gets a backslash. */
export function writeList(
  rows: readonly (ListLine & { readonly number?: number })[],
): string {
  return rows
    .flatMap((row) => {
      const text = row.kind === "section" ? row.name : row.text;
      const isPlain =
        row.number !== undefined ||
        !(row.kind === "section" ? /^\[\d/ : NEEDS_ESCAPE).test(text);
      const words = `${row.number === undefined ? "" : `[${String(row.number)}] `}${isPlain ? "" : "\\"}${text}`;
      return row.kind === "section"
        ? `## ${words}`
        : [
            `${"  ".repeat(row.depth)}${words}`,
            ...descriptionLines(row.description, row.depth),
          ];
    })
    .join("\n");
}

/** What a task is read in: a sub-task goes where its task is, so a place is only text in it. */
export function rowContext(
  { state, now }: Pick<ActionContext, "state" | "now">,
  projectId: string | null,
  depth: number,
): ReturnType<typeof lineContextFor> {
  const context = lineContextFor(state, now, [], projectId);
  return depth === 0
    ? context
    : { ...context, projects: [], sections: new Map() };
}

/** A task as its line, without the project and section, which the list implies. */
function taskText(
  task: Task,
  state: WorkspaceState,
  context: ReturnType<typeof lineContextFor>,
): string {
  return formatTaskLine(
    {
      title: task.title,
      priority: task.priority,
      projectName: null,
      sectionName: null,
      labels: task.labels,
      assigneeName: assigneeName(state, task),
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders ?? [],
      uncompletable: task.uncompletable,
    },
    context,
  );
}

/** The tasks as they are when no one has folded their sub-tasks away. */
function unfolded(state: WorkspaceState): WorkspaceState {
  return {
    ...state,
    task: new Map(
      [...state.task].map(([id, task]) => [
        id,
        task.collapsed ? { ...task, collapsed: false } : task,
      ]),
    ),
  };
}

/**
 * What is in a project, in the order shown, numbered from 1. Sub-tasks that are folded away are
 * there too: what a text leaves out is deleted, so nothing may be left out of it unseen.
 */
export function listEntries(
  ref: ViewRef,
  context: Pick<ActionContext, "state" | "now">,
): ListEntry[] {
  const view = resolveView(unfolded(context.state), ref, context.now);
  const { projectId } = view.defaults;
  const contexts = [0, 1].map((depth) => rowContext(context, projectId, depth));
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
            : taskText(task, context.state, reading),
        description: task.description,
        place: { parentId, projectId: inProject, sectionId: inSection },
      });
    }
  }
  return entries;
}
