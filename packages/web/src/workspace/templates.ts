/** @file Templates and CSV files: take a list out of a project as rows, and put rows into one. */

import {
  addDays,
  compareKeys,
  formatIsoDate,
  parseIsoDate,
  readCsv,
  sortTasks,
  templateLine,
  templateRows,
  writeCsv,
  type CsvTask,
  type OutlineRow,
  type PlainDate,
  type Section,
  type Task,
  type Template,
  type TemplateRow,
} from "@waymark/core";
import {
  type ActionContext,
  addProject,
  addSection,
  addTask,
  applyCommand,
  base,
  type Command,
  decodeCommand,
  keyAfterLast,
  lineContextFor,
  live,
  localDate,
  MAX_TASK_DEPTH,
  updateCommand,
  type WorkspaceState,
} from "@waymark/sync";

import { assigneeName } from "./people.js";
import { lineText, matchLines, parseListText } from "./text-mode.js";

/** The user's templates and their teams', in order. */
export function templatesOf(state: WorkspaceState): Template[] {
  return live(state.template).sort((a, b) => compareKeys(a.order, b.order));
}

/** A project's unarchived sections, in order. */
function sectionsOf(state: WorkspaceState, projectId: string): Section[] {
  return live(state.section)
    .filter(
      (section) =>
        section.projectId === projectId && section.archivedAt === null,
    )
    .sort((a, b) => compareKeys(a.order, b.order));
}

/** A project's sections and open tasks as rows, folded ones included. */
export function projectRows(
  state: WorkspaceState,
  projectId: string,
): CsvTask[] {
  const open = live(state.task).filter(
    (task) => task.projectId === projectId && task.completedAt === null,
  );
  const ids = new Set(open.map(({ id }) => id));
  // A task whose parent is finished stands on its own.
  const placeOf = (task: Task): string =>
    task.parentId !== null && ids.has(task.parentId)
      ? task.parentId
      : `in ${task.sectionId ?? ""}`;
  const places = Map.groupBy(open, placeOf);
  const under = (place: string, depth: number): CsvTask[] =>
    sortTasks(places.get(place) ?? [], "manual").flatMap((task) => [
      {
        kind: "task",
        depth,
        description: task.description,
        fields: {
          ...task,
          reminders: task.reminders ?? [],
          assigneeName: assigneeName(state, task),
        },
      },
      ...under(task.id, depth + 1),
    ]);
  return [
    ...under("in ", 0),
    ...sectionsOf(state, projectId).flatMap(({ id, name }): CsvTask[] => [
      { kind: "section", name },
      ...under(`in ${id}`, 0),
    ]),
  ];
}

/** A project's open tasks as a CSV file. */
export function projectCsv(state: WorkspaceState, projectId: string): string {
  return writeCsv(projectRows(state, projectId));
}

/** The first day anything in a list is due, which a template counts from; today when nothing is. */
function firstDay(rows: readonly CsvTask[], today: PlainDate): PlainDate {
  const days = rows.flatMap((row) => {
    if (row.kind === "section") {
      return [];
    }
    const { due, deadline, reminders } = row.fields;
    const own = reminders.map((item) => (item.kind === "at" ? item.due : null));
    return [
      deadline,
      ...[due, ...own].map((at) => (at?.recurrence === null ? at.date : null)),
    ];
  });
  const [first] = days.filter((day) => day !== null).sort();
  return first === undefined ? today : parseIsoDate(first);
}

/** The command creating a template from rows. */
function newTemplate(
  context: ActionContext,
  name: string,
  rows: readonly TemplateRow[],
): Command[] {
  const value: Template = {
    ...base(context),
    name,
    order: keyAfterLast(templatesOf(context.state)),
    rows,
  };
  return [
    { id: context.newId(), type: "put", target: { kind: "template", value } },
  ];
}

/** Commands keeping a project's open tasks as a template. */
export function saveAsTemplate(
  context: ActionContext,
  projectId: string,
  name: string,
): Command[] {
  const rows = projectRows(context.state, projectId);
  const start = firstDay(rows, localDate(context.state, context.now));
  return newTemplate(
    context,
    name,
    rows.map((row) =>
      row.kind === "section"
        ? row
        : {
            kind: "task",
            depth: row.depth,
            line: templateLine(
              { ...row.fields, projectName: null, sectionName: null },
              start,
            ),
            description: row.description,
          },
    ),
  );
}

/** Commands creating a template from list text. */
export function addTemplate(
  context: ActionContext,
  name: string,
  text: string,
): Command[] {
  return newTemplate(context, name, rowsFromText([], text));
}

/** A template's rows as list text. */
export function templateText(rows: readonly TemplateRow[]): string {
  return rows
    .map((row) =>
      lineText(
        row.kind === "section"
          ? row
          : { kind: "task", depth: row.depth, text: row.line },
      ),
    )
    .join("\n");
}

/** Rows from list text. Lines that were there before keep their descriptions. */
export function rowsFromText(
  before: readonly TemplateRow[],
  text: string,
): TemplateRow[] {
  const lines = parseListText(text).filter(
    (line) => line.kind === "section" || line.text !== "",
  );
  const old = before.map((row) => templateText([row]));
  const { matches } = matchLines(old, lines.map(lineText));
  return lines.map((line, index): TemplateRow => {
    if (line.kind === "section") {
      return line;
    }
    const match = matches[index];
    const from =
      match === undefined || match.kind === "added"
        ? undefined
        : before[match.from];
    return {
      kind: "task",
      depth: line.depth,
      line: line.text,
      description: from?.kind === "task" ? from.description : "",
    };
  });
}

/** Commands rewriting a template from list text. */
export function editTemplate(
  context: ActionContext,
  template: Template,
  text: string,
): Command[] {
  return [
    updateCommand(context, {
      kind: "template",
      id: template.id,
      changes: { rows: rowsFromText(template.rows, text) },
    }),
  ];
}

/** Commands that run in order, each made with the workspace as the ones before it leave it. */
class Batch {
  readonly commands: Command[] = [];
  context: ActionContext;

  constructor(context: ActionContext) {
    this.context = context;
  }

  /** Add commands; returns the id of the last thing they create. */
  add(commands: readonly Command[]): string | null {
    let created: string | null = null;
    let { state } = this.context;
    for (const command of commands) {
      state = applyCommand(state, command).state;
      created = command.type === "put" ? command.target.value.id : created;
    }
    this.commands.push(...commands);
    this.context = { ...this.context, state };
    return created;
  }
}

/** Add rows to a project in a batch: sections it has by name are reused, the rest is new. */
function addRows(
  batch: Batch,
  projectId: string,
  rows: readonly OutlineRow[],
): void {
  let sectionId: string | null = null;
  const parents: string[] = [];
  for (const row of rows) {
    if (row.kind === "section") {
      const { name } = row;
      const existing = sectionsOf(batch.context.state, projectId).find(
        (section) => section.name.toLowerCase() === name.toLowerCase(),
      );
      sectionId =
        existing?.id ?? batch.add(addSection(batch.context, projectId, name));
      parents.length = 0;
      continue;
    }
    parents.length = Math.min(row.depth, parents.length, MAX_TASK_DEPTH);
    const id = batch.add(
      addTask(
        batch.context,
        row.draft,
        { projectId, sectionId, due: null, labels: [] },
        { parentId: parents.at(-1) ?? null, description: row.description },
      ),
    );
    parents.push(id ?? "");
  }
}

/** A project created from a template. */
export interface StartedProject {
  readonly projectId: string;
  readonly commands: readonly Command[];
}

/** Commands creating a project from a template's rows, with dates counted from the first day. */
export function startFromTemplate(
  context: ActionContext,
  rows: readonly TemplateRow[],
  options: {
    readonly name: string;
    readonly start: string;
    readonly teamId: string | null;
  },
): StartedProject {
  const batch = new Batch(context);
  const { name, start, teamId } = options;
  const projectId = batch.add(addProject(context, name, null, teamId)) ?? "";
  addRows(batch, projectId, templateRows(rows, parseIsoDate(start)));
  return { projectId, commands: batch.commands };
}

/** Commands adding a template's rows to a project. */
export function addFromTemplate(
  context: ActionContext,
  projectId: string,
  rows: readonly TemplateRow[],
  start: string,
): Command[] {
  const batch = new Batch(context);
  addRows(batch, projectId, templateRows(rows, parseIsoDate(start)));
  return batch.commands;
}

/** What importing a file does. */
export interface CsvImport {
  readonly commands: readonly Command[];
  readonly tasks: number;
  readonly skipped: number;
}

/**
 * Commands adding a CSV file's rows to a project.
 *
 * @throws {ValidationError} When the file has no title column.
 */
export function importCsv(
  context: ActionContext,
  projectId: string,
  text: string,
): CsvImport {
  const { rows, skipped } = readCsv(text, {
    ...lineContextFor(context.state, context.now, [], projectId),
    // A file's rows all go to this project, so # and / are plain text.
    projects: [],
    sections: new Map(),
  });
  const batch = new Batch(context);
  addRows(batch, projectId, rows);
  return {
    commands: batch.commands,
    tasks: rows.filter(({ kind }) => kind === "task").length,
    skipped,
  };
}

/** Why the server would turn commands down, such as a template that is too long; null when it would not. */
export function problemWith(commands: readonly Command[]): string | null {
  for (const command of commands) {
    const decoded = decodeCommand(command);
    if (!decoded.ok) {
      return decoded.error;
    }
  }
  return null;
}

/** The first day a template starts on unless the user picks another: tomorrow. */
export function usualStart({
  state,
  now,
}: Pick<ActionContext, "state" | "now">): string {
  return formatIsoDate(addDays(localDate(state, now), 1));
}

/** A template that comes with the app. */
export interface Starter {
  readonly name: string;
  readonly rows: readonly TemplateRow[];
}

/** Templates to start with, and to show what one can say. */
export const STARTERS: readonly Starter[] = [
  {
    name: "Weekly Review",
    rows: rowsFromText(
      [],
      `Look back:
Finish or move what is overdue today
Note what went well today
Look ahead:
Read through next week's calendar today
Choose three things that matter most today p1
Empty the inbox today`,
    ),
  },
  {
    name: "Trip",
    rows: rowsFromText(
      [],
      `Plan:
Choose dates and a budget today p1
Book transport in 3 days
Book a place to stay in 3 days
Check passports and visas in 7 days
Pack:
Make a packing list in 14 days
  Chargers and adapters
  Medicine
  Documents
Leave:
Water the plants in 21 days
Check in for the journey in 21 days at 9am`,
    ),
  },
  {
    name: "Moving House",
    rows: rowsFromText(
      [],
      `Eight Weeks Before:
Compare three moving companies today p1
Give notice on the old place in 3 days p1
Sort what to keep, sell, and give away in 7 days
Four Weeks Before:
Order boxes and tape in 28 days
Tell people the new address in 30 days
  Bank
  Employer
  Post office
Move electricity, water, and internet in 35 days
Last Week:
Pack a bag for the first night in 50 days
Read the meters in 55 days
Moving Day:
Walk through the old place in 56 days
Hand over the keys in 56 days`,
    ),
  },
  {
    name: "Event",
    rows: rowsFromText(
      [],
      `Decide:
Agree on the date, place, and budget today p1
Write the guest list in 2 days
Prepare:
Book the place in 5 days
Send the invitations in 7 days
Plan food and drinks in 14 days
Confirm who is coming in 21 days
On the Day:
Set up in 30 days at 10am
Afterwards:
Send thank-you notes in 32 days`,
    ),
  },
];
