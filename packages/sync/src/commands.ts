/** @file Commands: the only way state changes, on the server and in every client. */

import type { Task } from "@waymark/core";
import { z } from "zod";

import {
  commentSchema,
  displaySchema,
  emojiSchema,
  folderSchema,
  isoDate,
  notificationSchema,
  labelSchema,
  projectSchema,
  sectionSchema,
  commentBodySchema,
  settingSchema,
  taskSchema,
  teamSchema,
  templateSchema,
  viewSchema,
} from "./schemas.js";

const commandId = z.string().min(1).max(64);
const at = z.iso.datetime();
const entityId = z.string().min(1).max(64);
const kind = z.enum([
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

const editable = {
  id: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const putValue = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("task"), value: taskSchema }),
  z.object({ kind: z.literal("team"), value: teamSchema }),
  z.object({ kind: z.literal("folder"), value: folderSchema }),
  z.object({ kind: z.literal("project"), value: projectSchema }),
  z.object({ kind: z.literal("section"), value: sectionSchema }),
  z.object({ kind: z.literal("label"), value: labelSchema }),
  z.object({ kind: z.literal("view"), value: viewSchema }),
  z.object({ kind: z.literal("template"), value: templateSchema }),
  z.object({ kind: z.literal("display"), value: displaySchema }),
  z.object({ kind: z.literal("setting"), value: settingSchema }),
  z.object({ kind: z.literal("comment"), value: commentSchema }),
  z.object({ kind: z.literal("notification"), value: notificationSchema }),
]);

const updateValue = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("task"),
    id: entityId,
    changes: taskSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("team"),
    id: entityId,
    changes: teamSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("folder"),
    id: entityId,
    changes: folderSchema.omit({ ...editable, teamId: true }).partial(),
  }),
  z.object({
    kind: z.literal("project"),
    id: entityId,
    changes: projectSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("section"),
    id: entityId,
    changes: sectionSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("label"),
    id: entityId,
    changes: labelSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("view"),
    id: entityId,
    changes: viewSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("template"),
    id: entityId,
    changes: templateSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("display"),
    id: entityId,
    changes: displaySchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("setting"),
    id: entityId,
    changes: settingSchema.omit(editable).partial(),
  }),
  z.object({
    kind: z.literal("comment"),
    id: entityId,
    changes: commentBodySchema
      .omit({ ...editable, authorId: true, reactions: true })
      .partial(),
  }),
  z.object({
    kind: z.literal("notification"),
    id: entityId,
    changes: notificationSchema.omit(editable).partial(),
  }),
]);

/** Every command, discriminated by `type`. */
export const commandSchema = z.discriminatedUnion("type", [
  /** Create or replace a whole entity. */
  z.object({ id: commandId, type: z.literal("put"), target: putValue }),
  /** Change some fields of an entity. */
  z.object({
    id: commandId,
    type: z.literal("update"),
    at,
    target: updateValue,
  }),
  /** Move an entity and its dependents to the trash. */
  z.object({ id: commandId, type: z.literal("delete"), at, kind, entityId }),
  /** Bring an entity and the dependents trashed with it back from the trash. */
  z.object({ id: commandId, type: z.literal("restore"), at, kind, entityId }),
  /** Remove an entity and its dependents permanently. */
  z.object({ id: commandId, type: z.literal("purge"), kind, entityId }),
  /**
   * Complete a task, or advance a recurring one; `today` is the client's local date. For a
   * recurring task, `occurrence` names the one the client saw, so a second device completing
   * the same one changes nothing.
   */
  z.object({
    id: commandId,
    type: z.literal("complete"),
    at,
    taskId: entityId,
    today: isoDate,
    occurrence: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?\/\d{1,9}$/)
      .optional(),
  }),
  /** Complete a recurring task without scheduling another occurrence. */
  z.object({
    id: commandId,
    type: z.literal("completeForever"),
    at,
    taskId: entityId,
  }),
  /** Reopen a completed task. */
  z.object({
    id: commandId,
    type: z.literal("uncomplete"),
    at,
    taskId: entityId,
  }),
  /** Add or take back a user's reaction to a comment; the server decides whose it is. */
  z.object({
    id: commandId,
    type: z.literal("react"),
    commentId: entityId,
    userId: entityId,
    emoji: emojiSchema,
    on: z.boolean(),
  }),
]);

/** A decoded command. */
export type Command = z.infer<typeof commandSchema>;

/** The `type` of a command. */
export type CommandType = Command["type"];

/** Field changes for one entity kind. */
export type UpdateTarget = z.infer<typeof updateValue>;

/** A whole entity for a `put` command. */
export type PutTarget = z.infer<typeof putValue>;

/**
 * The occurrence of a repeating task a device sees: its due date and time and how often it was
 * completed, such as `2027-01-05T09:00/3`. A repeat completed early can keep its due date,
 * so the count tells one completion from the next.
 */
export function occurrenceOf(task: Task): string | null {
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
export function decodeCommand(
  input: unknown,
): { ok: true; command: Command } | { ok: false; error: string } {
  const result = commandSchema.safeParse(input);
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
