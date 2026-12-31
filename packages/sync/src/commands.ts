/** @file Commands: the only way state changes, on the server and in every client. */

import type { Task } from "@waymark/core";
import { z } from "zod/mini";

import { Schemas } from "./schemas.ts";

/** A decoded command. */
export type Command = z.infer<typeof Commands.schema>;

/** The `type` of a command. */
export type CommandType = Command["type"];

/** A command that completes, reopens, or moves on a task. */
export type TaskCommand = Extract<
  Command,
  { type: "complete" | "skip" | "completeForever" | "uncomplete" }
>;

/** Field changes for one entity kind. */
export type UpdateTarget = z.infer<typeof Commands.updateValue>;

/** A whole entity for a `put` command. */
export type PutTarget = z.infer<typeof Commands.putValue>;

/** Reads commands from other devices. */
export class Commands {
  /** What is wrong with a command, in English. */
  static readonly #problems = z.locales.en().localeError;
  static readonly #commandId = z
    .string()
    .check(z.minLength(1), z.maxLength(64));
  static readonly #at = z.iso.datetime();
  static readonly #entityId = z.string().check(z.minLength(1), z.maxLength(64));
  static readonly #occurrence = z
    .string()
    .check(z.regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?\/\d{1,9}$/));
  static readonly #onTask: ReadonlySet<CommandType> = new Set<
    TaskCommand["type"]
  >(["complete", "skip", "completeForever", "uncomplete"]);
  static readonly #kind = z.enum([
    "team",
    "folder",
    "task",
    "project",
    "section",
    "label",
    "view",
    "template",
    "display",
    "setting",
    "comment",
    "notification",
  ]);
  static readonly #editable = {
    id: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
  } as const;
  static readonly putValue = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("task"), value: Schemas.task }),
    z.object({ kind: z.literal("team"), value: Schemas.team }),
    z.object({ kind: z.literal("folder"), value: Schemas.folder }),
    z.object({ kind: z.literal("project"), value: Schemas.project }),
    z.object({ kind: z.literal("section"), value: Schemas.section }),
    z.object({ kind: z.literal("label"), value: Schemas.label }),
    z.object({ kind: z.literal("view"), value: Schemas.view }),
    z.object({ kind: z.literal("template"), value: Schemas.template }),
    z.object({ kind: z.literal("display"), value: Schemas.display }),
    z.object({ kind: z.literal("setting"), value: Schemas.setting }),
    z.object({ kind: z.literal("comment"), value: Schemas.comment }),
    z.object({ kind: z.literal("notification"), value: Schemas.notification }),
  ]);
  static readonly updateValue = z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("task"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.task, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("team"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.team, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("folder"),
      id: Commands.#entityId,
      changes: z.partial(
        z.omit(Schemas.folder, { ...Commands.#editable, teamId: true }),
      ),
    }),
    z.object({
      kind: z.literal("project"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.project, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("section"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.section, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("label"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.label, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("view"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.view, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("template"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.template, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("display"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.display, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("setting"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.setting, Commands.#editable)),
    }),
    z.object({
      kind: z.literal("comment"),
      id: Commands.#entityId,
      changes: z.partial(
        z.omit(Schemas.commentBody, {
          ...Commands.#editable,
          authorId: true,
          reactions: true,
        }),
      ),
    }),
    z.object({
      kind: z.literal("notification"),
      id: Commands.#entityId,
      changes: z.partial(z.omit(Schemas.notification, Commands.#editable)),
    }),
  ]);
  /** Every command, discriminated by `type`. */
  static readonly schema = z.discriminatedUnion("type", [
    /** Create or replace a whole entity. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("put"),
      target: Commands.putValue,
    }),
    /** Change some fields of an entity. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("update"),
      at: Commands.#at,
      target: Commands.updateValue,
    }),
    /** Move an entity and its dependents to the trash. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("delete"),
      at: Commands.#at,
      kind: Commands.#kind,
      entityId: Commands.#entityId,
    }),
    /** Bring an entity and the dependents trashed with it back from the trash. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("restore"),
      at: Commands.#at,
      kind: Commands.#kind,
      entityId: Commands.#entityId,
    }),
    /** Remove an entity and its dependents permanently. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("purge"),
      kind: Commands.#kind,
      entityId: Commands.#entityId,
    }),
    /**
     * Complete a task, or advance a recurring one; `today` is the client's local date. For a
     * recurring task, `occurrence` names the one the client saw, so a second device completing
     * the same one changes nothing. `on` is the day it was done, when that was before today: a
     * repeating task goes on from there.
     */
    z.object({
      id: Commands.#commandId,
      type: z.literal("complete"),
      at: Commands.#at,
      taskId: Commands.#entityId,
      today: Schemas.isoDate,
      on: z.optional(Schemas.isoDate),
      occurrence: z.optional(Commands.#occurrence),
    }),
    /**
     * Pass over the date of a recurring task without completing it. It says which occurrence the
     * client saw, as completing one does, so that a date passed or done elsewhere stays so.
     */
    z.object({
      id: Commands.#commandId,
      type: z.literal("skip"),
      at: Commands.#at,
      taskId: Commands.#entityId,
      today: Schemas.isoDate,
      occurrence: Commands.#occurrence,
    }),
    /** Complete a recurring task without scheduling another occurrence. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("completeForever"),
      at: Commands.#at,
      taskId: Commands.#entityId,
    }),
    /** Reopen a completed task. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("uncomplete"),
      at: Commands.#at,
      taskId: Commands.#entityId,
    }),
    /** Add or take back a user's reaction to a comment; the server decides whose it is. */
    z.object({
      id: Commands.#commandId,
      type: z.literal("react"),
      commentId: Commands.#entityId,
      userId: Commands.#entityId,
      emoji: Schemas.emoji,
      on: z.boolean(),
    }),
  ]);

  /** Whether a command completes, reopens, or moves on a task. */
  static isOnTask(command: Command): command is TaskCommand {
    return Commands.#onTask.has(command.type);
  }

  /**
   * The occurrence of a repeating task a device sees: its due date and time and how often it was
   * completed, such as `2027-01-05T09:00/3`. A repeat completed early can keep its due date,
   * so the count tells one completion from the next.
   */
  static occurrenceOf(task: Task): string | null {
    const due = task.due;
    if (due === null || due.recurrence === null) {
      return null;
    }
    const date = due.time === null ? due.date : `${due.date}T${due.time}`;
    return `${date}/${String(task.completionCount)}`;
  }

  /**
   * Decode untrusted JSON into a command.
   * @returns The command, or the first validation problem as text.
   */
  static decode(
    input: unknown,
  ): { ok: true; command: Command } | { ok: false; error: string } {
    const result = Commands.schema.safeParse(input, {
      error: Commands.#problems,
    });
    if (result.success) {
      return { ok: true, command: result.data };
    }
    const issue = result.error.issues[0];
    const path = issue?.path.join(".") ?? "";
    return {
      ok: false,
      error: `${path === "" ? "command" : path}: ${issue?.message ?? "invalid"}`,
    };
  }
}
