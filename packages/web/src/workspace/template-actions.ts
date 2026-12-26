/** @file What can be done with templates. */

import {
  CsvReader,
  Dates,
  Templates,
  type OutlineRow,
  type Template,
  type TemplateRow,
} from "@waymark/core";
import {
  CommandRunner,
  EntityActions,
  Lookup,
  MAX_TASK_DEPTH,
  ProjectActions,
  ReadingContexts,
  TaskLineActions,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { TemplateText } from "./template-text.ts";
import { TemplateLists } from "./templates.ts";

/** Commands that run in order, each made with the workspace as the ones before it leave it. */
export class Batch {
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
      state = CommandRunner.applyTo(state, command).state;
      created = command.type === "put" ? command.target.value.id : created;
    }
    this.commands.push(...commands);
    this.context = { ...this.context, state };
    return created;
  }
}

/** A project created from a template. */
export interface StartedProject {
  readonly projectId: string;
  readonly commands: readonly Command[];
}

/** What importing a file does. */
export interface CsvImport {
  readonly commands: readonly Command[];
  readonly tasks: number;
  readonly skipped: number;
}

/** Makes, changes, and uses templates. */
export class TemplateActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands keeping a project's open tasks as a template. */
  save(projectId: string, name: string): Command[] {
    const rows = new TemplateLists(this.#context.state).rowsOf(projectId);
    const start = TemplateLists.firstDay(
      rows,
      new ReadingContexts(this.#context.state).localDate(this.#context.now),
    );
    return this.#made(
      name,
      rows.map((row) =>
        row.kind === "section"
          ? row
          : {
              kind: "task",
              depth: row.depth,
              line: Templates.line(
                { ...row.fields, projectName: null, sectionName: null },
                start,
              ),
              description: row.description,
            },
      ),
    );
  }

  /** Commands creating a template from list text. */
  add(name: string, text: string): Command[] {
    return this.#made(name, TemplateText.read(text));
  }

  /** Commands rewriting a template from list text. */
  edit(template: Template, text: string): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "template",
        id: template.id,
        changes: { rows: TemplateText.read(text) },
      }),
    ];
  }

  /** Commands creating a project from a template's rows, with dates counted from the first day. */
  start(
    rows: readonly TemplateRow[],
    options: {
      readonly name: string;
      readonly start: string;
      readonly teamId: string | null;
    },
  ): StartedProject {
    const batch = new Batch(this.#context);
    const { name, start, teamId } = options;
    const projectId =
      batch.add(new ProjectActions(this.#context).add(name, null, teamId)) ??
      "";
    TemplateActions.#addRows(
      batch,
      projectId,
      Templates.rows(rows, Dates.parse(start)),
    );
    return { projectId, commands: batch.commands };
  }

  /** Commands adding a template's rows to a project. */
  addTo(
    projectId: string,
    rows: readonly TemplateRow[],
    start: string,
  ): Command[] {
    const batch = new Batch(this.#context);
    TemplateActions.#addRows(
      batch,
      projectId,
      Templates.rows(rows, Dates.parse(start)),
    );
    return batch.commands;
  }

  /**
   * Commands adding a CSV file's rows to a project.
   *
   * @throws {ValidationError} When the file has no title column.
   */
  importCsv(projectId: string, text: string): CsvImport {
    const { rows, skipped } = CsvReader.read(text, {
      ...new ReadingContexts(this.#context.state).forLine(
        this.#context.now,
        [],
        projectId,
      ),
      // A file's rows all go to this project, so # and / are plain text.
      projects: [],
      sections: new Map(),
    });
    const batch = new Batch(this.#context);
    TemplateActions.#addRows(batch, projectId, rows);
    return {
      commands: batch.commands,
      tasks: rows.filter(({ kind }) => kind === "task").length,
      skipped,
    };
  }

  /** The command creating a template from rows. */
  #made(name: string, rows: readonly TemplateRow[]): Command[] {
    const value: Template = {
      ...new EntityActions(this.#context).base(),
      name,
      order: Lookup.keyAfterLast(new TemplateLists(this.#context.state).all()),
      rows,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "template", value },
      },
    ];
  }

  /** Add rows to a project in a batch: sections it has by name are reused, the rest is new. */
  static #addRows(
    batch: Batch,
    projectId: string,
    rows: readonly OutlineRow[],
  ): void {
    let sectionId: string | null = null;
    const parents: string[] = [];
    for (const row of rows) {
      if (row.kind === "section") {
        const { name } = row;
        const existing = new TemplateLists(batch.context.state)
          .sectionsOf(projectId)
          .find((section) => section.name.toLowerCase() === name.toLowerCase());
        sectionId =
          existing?.id ??
          batch.add(
            new ProjectActions(batch.context).addSection(projectId, name),
          );
        parents.length = 0;
        continue;
      }
      parents.length = Math.min(row.depth, parents.length, MAX_TASK_DEPTH);
      const id = batch.add(
        new TaskLineActions(batch.context).add(
          row.draft,
          { projectId, sectionId, due: null, labels: [] },
          { parentId: parents.at(-1) ?? null, description: row.description },
        ),
      );
      parents.push(id ?? "");
    }
  }
}
