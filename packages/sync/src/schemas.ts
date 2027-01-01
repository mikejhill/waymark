/** @file Runtime schemas for every entity, used to decode untrusted JSON at the sync boundary. */

import {
  COLUMNS,
  NEWS_EVENTS,
  REACTIONS,
  type DisplaySettings,
  type Folder,
  type Label,
  type Member,
  type Notification,
  type Project,
  type SavedView,
  type Comment,
  type Section,
  type Setting,
  type Task,
  type Team,
  type Template,
} from "@waymark/core";
import { z } from "zod/mini";

/** The longest due phrase kept; a generated one past it is left out, since it can be written again. */
export const MAX_DUE_TEXT = 1000;

/** The longest a comment can be. */
export const MAX_COMMENT = 15_000;

/** Schemas for everything a workspace holds. */
export class Schemas {
  /** A `YYYY-MM-DD` date that exists. */
  static readonly isoDate = z.string().check(
    z.regex(/^\d{4}-\d{2}-\d{2}$/),
    z.refine((text) => Schemas.#isRealDate(text), {
      error: "Not a real calendar date",
    }),
  );
  static readonly #isoTime = z
    .string()
    .check(z.regex(/^([01]\d|2[0-3]):[0-5]\d$/));
  static readonly #timestamp = z.iso.datetime();
  static readonly #id = z.string().check(z.minLength(1), z.maxLength(64));
  // Keys are short, but lists that older versions filled at one end may be at 64 already.
  static readonly #orderKey = z.string().check(z.regex(/^[0-9A-Za-z]{1,200}$/));
  static readonly #color = z.string().check(z.minLength(1), z.maxLength(32));
  /** Names a stored file, so it can hold nothing a path could use. */
  static readonly #fileId = z.string().check(z.regex(/^[\w-]{1,64}$/));
  /** A file attached to a comment. */
  static readonly attachment = z.object({
    id: Schemas.#fileId,
    name: z.string().check(z.minLength(1), z.maxLength(255)),
    type: z.string().check(z.maxLength(255)),
    size: z.int().check(z.nonnegative()),
  });
  static readonly #weekday = z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]);
  /** A recurrence rule. */
  static readonly #recurrence = z.object({
    basis: z.enum(["schedule", "completion"]),
    frequency: z.enum(["hour", "day", "week", "month", "year"]),
    interval: z.int().check(z.gte(1), z.lte(999)),
    weekdays: z.readonly(z.array(Schemas.#weekday)),
    monthDays: z.readonly(z.array(z.int().check(z.gte(-1), z.lte(31)))),
    nthWeekday: z.nullable(
      z.object({
        n: z.int().check(z.gte(-1), z.lte(5)),
        weekday: Schemas.#weekday,
      }),
    ),
    month: z.nullable(z.int().check(z.gte(1), z.lte(12))),
    anchor: Schemas.isoDate,
    until: z.nullable(Schemas.isoDate),
  });
  /** A due date. */
  static readonly #due = z.object({
    date: Schemas.isoDate,
    time: z.nullable(Schemas.#isoTime),
    recurrence: z.nullable(Schemas.#recurrence),
    text: z.string().check(z.maxLength(MAX_DUE_TEXT)),
  });
  /** A reminder; one with its own date always has a time. */
  static readonly #reminder = z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("before"),
      minutes: z.int().check(z.gte(0), z.lte(525_600)),
    }),
    z.object({
      kind: z.literal("at"),
      due: Schemas.#due.check(
        z.refine((due) => due.time !== null, {
          error: "A reminder needs a time",
        }),
      ),
    }),
  ]);
  static readonly #base = {
    id: Schemas.#id,
    createdAt: Schemas.#timestamp,
    updatedAt: Schemas.#timestamp,
    deletedAt: z.nullable(Schemas.#timestamp),
  };
  /** A task. */
  static readonly task = z.object({
    ...Schemas.#base,
    title: z.string().check(z.minLength(1), z.maxLength(500)),
    description: z.string().check(z.maxLength(16_000)),
    projectId: Schemas.#id,
    sectionId: z.nullable(Schemas.#id),
    parentId: z.nullable(Schemas.#id),
    order: Schemas.#orderKey,
    priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    labels: z.readonly(
      z
        .array(z.string().check(z.minLength(1), z.maxLength(60)))
        .check(z.maxLength(50)),
    ),
    assigneeId: z.optional(z.nullable(Schemas.#id)),
    assignerId: z.optional(z.nullable(Schemas.#id)),
    due: z.nullable(Schemas.#due),
    deadline: z.nullable(Schemas.isoDate),
    durationMinutes: z.nullable(z.int().check(z.gte(1), z.lte(1440))),
    reminders: z.optional(
      z.readonly(z.array(Schemas.#reminder).check(z.maxLength(20))),
    ),
    uncompletable: z.boolean(),
    completedAt: z.nullable(Schemas.#timestamp),
    completionCount: z.int().check(z.gte(0)),
    collapsed: z.boolean(),
  }) satisfies z.ZodMiniType<Task>;
  /** A team. */
  static readonly team = z.object({
    ...Schemas.#base,
    name: z.string().check(z.minLength(1), z.maxLength(120)),
    color: Schemas.#color,
    order: Schemas.#orderKey,
    collapsed: z.boolean(),
  }) satisfies z.ZodMiniType<Team>;
  /** A folder in a team. */
  static readonly folder = z.object({
    ...Schemas.#base,
    teamId: Schemas.#id,
    name: z.string().check(z.minLength(1), z.maxLength(120)),
    order: Schemas.#orderKey,
    collapsed: z.boolean(),
  }) satisfies z.ZodMiniType<Folder>;
  /** A project. */
  static readonly project = z.object({
    ...Schemas.#base,
    name: z.string().check(z.minLength(1), z.maxLength(120)),
    description: z.string().check(z.maxLength(16_000)),
    color: Schemas.#color,
    parentId: z.nullable(Schemas.#id),
    order: Schemas.#orderKey,
    isInbox: z.boolean(),
    teamId: z.optional(z.nullable(Schemas.#id)),
    folderId: z.optional(z.nullable(Schemas.#id)),
    favorite: z.boolean(),
    archivedAt: z.nullable(Schemas.#timestamp),
    collapsed: z.boolean(),
  }) satisfies z.ZodMiniType<Project>;
  /** One person a project or team is shared with. */
  static readonly member = z.object({
    ...Schemas.#base,
    projectId: Schemas.#id,
    userId: Schemas.#id,
    name: z.string().check(z.maxLength(60)),
    role: z.enum(["owner", "editor", "commenter", "viewer"]),
  }) satisfies z.ZodMiniType<Member>;
  /** A section. */
  static readonly section = z.object({
    ...Schemas.#base,
    projectId: Schemas.#id,
    name: z.string().check(z.minLength(1), z.maxLength(120)),
    order: Schemas.#orderKey,
    archivedAt: z.nullable(Schemas.#timestamp),
    collapsed: z.boolean(),
  }) satisfies z.ZodMiniType<Section>;
  /** A label. */
  static readonly label = z.object({
    ...Schemas.#base,
    name: z.string().check(z.regex(/^[^\s@#{}]{1,60}$/)),
    teamId: z.optional(z.nullable(Schemas.#id)),
    color: Schemas.#color,
    order: Schemas.#orderKey,
    favorite: z.boolean(),
  }) satisfies z.ZodMiniType<Label>;
  /** Display options saved for one view. */
  static readonly display = z.object({
    ...Schemas.#base,
    id: z.string().check(z.regex(/^[a-z]+(\/[0-9A-Za-z_-]{1,48})?$/)),
    grouping: z.enum([
      "default",
      "none",
      "date",
      "priority",
      "project",
      "label",
      "assignee",
    ]),
    sorting: z.enum([
      "default",
      "manual",
      "smart",
      "priority",
      "name",
      "created",
    ]),
    descending: z.boolean(),
    showCompleted: z.boolean(),
    layout: z.optional(
      z.enum(["list", "board", "table", "day", "week", "month"]),
    ),
    columns: z.optional(
      z.readonly(z.array(z.enum(COLUMNS)).check(z.maxLength(COLUMNS.length))),
    ),
  }) satisfies z.ZodMiniType<DisplaySettings>;
  /** An emoji a comment can have. */
  static readonly emoji = z.enum(REACTIONS);
  /** A comment's fields, before the rules that tie them together. */
  static readonly commentBody = z.object({
    ...Schemas.#base,
    taskId: z.nullable(Schemas.#id),
    projectId: z.nullable(Schemas.#id),
    body: z.string().check(z.maxLength(MAX_COMMENT)),
    authorId: z.optional(Schemas.#id),
    reactions: z.optional(
      z.readonly(
        z.array(
          z.object({
            emoji: Schemas.emoji,
            userIds: z.readonly(z.array(Schemas.#id)),
          }),
        ),
      ),
    ),
    attachments: z.readonly(z.array(Schemas.attachment).check(z.maxLength(10))),
  });
  /** A comment on a task or project, with its attached files. */
  static readonly comment = Schemas.commentBody.check(
    z.refine(
      (comment) => (comment.taskId === null) !== (comment.projectId === null),
      {
        error: "A comment belongs to exactly one task or project",
      },
    ),
    z.refine(
      (comment) => comment.body.trim() !== "" || comment.attachments.length > 0,
      { error: "A comment needs text or a file" },
    ),
  ) satisfies z.ZodMiniType<Comment>;
  /** A reminder that went off, or news of what someone else did. */
  static readonly notification = z.object({
    ...Schemas.#base,
    event: z.optional(z.enum(NEWS_EVENTS)),
    actor: z.optional(z.string().check(z.maxLength(60))),
    text: z.optional(z.string().check(z.maxLength(500))),
    projectId: z.optional(z.nullable(Schemas.#id)),
    teamId: z.optional(z.nullable(Schemas.#id)),
    taskId: z.nullable(Schemas.#id),
    title: z.string().check(z.minLength(1), z.maxLength(500)),
    at: Schemas.#timestamp,
    readAt: z.nullable(Schemas.#timestamp),
    snoozedUntil: z.nullable(Schemas.#timestamp),
  }) satisfies z.ZodMiniType<Notification>;
  /** One account setting. */
  static readonly setting = z.object({
    ...Schemas.#base,
    id: z.enum([
      "homeView",
      "timeZone",
      "autoReminder",
      "email",
      "dailyPlan",
      "mutedNews",
      "progress",
      "theme",
      "palette",
      "dateFormat",
      "datePattern",
      "motion",
      "folded",
      "focus",
      "focusOffer",
      "sidebar",
      "swipeRight",
      "swipeLeft",
    ]),
    value: z.string().check(z.maxLength(8192)),
  }) satisfies z.ZodMiniType<Setting>;
  /** A saved view. */
  static readonly view = z.object({
    ...Schemas.#base,
    name: z.string().check(z.minLength(1), z.maxLength(60)),
    query: z.string().check(z.minLength(1), z.maxLength(1024)),
    teamId: z.optional(z.nullable(Schemas.#id)),
    color: Schemas.#color,
    order: Schemas.#orderKey,
    favorite: z.boolean(),
  }) satisfies z.ZodMiniType<SavedView>;
  /** The most text a template's rows may hold, so that one always fits in a request. */
  static readonly #maxTemplateChars = 400_000;
  /** A template's rows. */
  static readonly #templateRows = z
    .readonly(
      z
        .array(
          z.discriminatedUnion("kind", [
            z.object({
              kind: z.literal("section"),
              name: z.string().check(z.minLength(1), z.maxLength(120)),
            }),
            z.object({
              kind: z.literal("task"),
              depth: z.int().check(z.gte(0), z.lte(16)),
              line: z.string().check(z.minLength(1), z.maxLength(4000)),
              description: z.string().check(z.maxLength(16_000)),
            }),
          ]),
        )
        .check(z.maxLength(1000)),
    )
    .check(
      z.refine(
        (rows) => JSON.stringify(rows).length <= Schemas.#maxTemplateChars,
        {
          error: "The template is too long",
        },
      ),
    );
  /** A template. */
  static readonly template = z.object({
    ...Schemas.#base,
    name: z.string().check(z.minLength(1), z.maxLength(120)),
    teamId: z.optional(z.nullable(Schemas.#id)),
    order: Schemas.#orderKey,
    rows: Schemas.#templateRows,
  }) satisfies z.ZodMiniType<Template>;

  /**
   * True for a date that exists: February 30 has the right shape but breaks whatever reads it.
   * Years before 100 do too, because dates are counted with those taken as 19xx.
   */
  static #isRealDate(text: string): boolean {
    const date = new Date(`${text}T00:00:00Z`);
    return (
      text >= "0100" &&
      !Number.isNaN(date.getTime()) &&
      date.toISOString().startsWith(text)
    );
  }
}
