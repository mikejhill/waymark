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
import { z } from "zod";

/**
 * True for a date that exists: February 30 has the right shape but breaks whatever reads it.
 * Years before 100 do too, because dates are counted with those taken as 19xx.
 */
function isRealDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return (
    text >= "0100" &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(text)
  );
}

/** A `YYYY-MM-DD` date that exists. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealDate, { error: "Not a real calendar date" });
const isoTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const timestamp = z.iso.datetime();
const id = z.string().min(1).max(64);
// Keys are short, but lists that older versions filled at one end may be at 64 already.
const orderKey = z.string().regex(/^[0-9A-Za-z]{1,200}$/);
const color = z.string().min(1).max(32);

/** Names a stored file, so it can hold nothing a path could use. */
const fileId = z.string().regex(/^[\w-]{1,64}$/);

/** A file attached to a comment. */
export const attachmentSchema = z.object({
  id: fileId,
  name: z.string().min(1).max(255),
  type: z.string().max(255),
  size: z.number().int().nonnegative(),
});

const weekday = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

/** A recurrence rule. */
export const recurrenceSchema = z.object({
  basis: z.enum(["schedule", "completion"]),
  frequency: z.enum(["hour", "day", "week", "month", "year"]),
  interval: z.number().int().min(1).max(999),
  weekdays: z.array(weekday).readonly(),
  monthDays: z.array(z.number().int().min(-1).max(31)).readonly(),
  nthWeekday: z
    .object({ n: z.number().int().min(-1).max(5), weekday })
    .nullable(),
  month: z.number().int().min(1).max(12).nullable(),
  anchor: isoDate,
  until: isoDate.nullable(),
});

/** The longest due phrase kept; a generated one past it is left out, since it can be written again. */
export const MAX_DUE_TEXT = 1000;

/** A due date. */
export const dueSchema = z.object({
  date: isoDate,
  time: isoTime.nullable(),
  recurrence: recurrenceSchema.nullable(),
  text: z.string().max(MAX_DUE_TEXT),
});

/** A reminder; one with its own date always has a time. */
export const reminderSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("before"),
    minutes: z.number().int().min(0).max(525_600),
  }),
  z.object({
    kind: z.literal("at"),
    due: dueSchema.refine((due) => due.time !== null, {
      error: "A reminder needs a time",
    }),
  }),
]);

const base = {
  id,
  createdAt: timestamp,
  updatedAt: timestamp,
  deletedAt: timestamp.nullable(),
};

/** A task. */
export const taskSchema = z.object({
  ...base,
  title: z.string().min(1).max(500),
  description: z.string().max(16_000),
  projectId: id,
  sectionId: id.nullable(),
  parentId: id.nullable(),
  order: orderKey,
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  labels: z.array(z.string().min(1).max(60)).max(50).readonly(),
  assigneeId: id.nullable().optional(),
  assignerId: id.nullable().optional(),
  due: dueSchema.nullable(),
  deadline: isoDate.nullable(),
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  reminders: z.array(reminderSchema).max(20).readonly().optional(),
  uncompletable: z.boolean(),
  completedAt: timestamp.nullable(),
  completionCount: z.number().int().min(0),
  collapsed: z.boolean(),
}) satisfies z.ZodType<Task>;

/** A team. */
export const teamSchema = z.object({
  ...base,
  name: z.string().min(1).max(120),
  color,
  order: orderKey,
  collapsed: z.boolean(),
}) satisfies z.ZodType<Team>;

/** A folder in a team. */
export const folderSchema = z.object({
  ...base,
  teamId: id,
  name: z.string().min(1).max(120),
  order: orderKey,
  collapsed: z.boolean(),
}) satisfies z.ZodType<Folder>;

/** A project. */
export const projectSchema = z.object({
  ...base,
  name: z.string().min(1).max(120),
  description: z.string().max(16_000),
  color,
  parentId: id.nullable(),
  order: orderKey,
  isInbox: z.boolean(),
  teamId: id.nullable().optional(),
  folderId: id.nullable().optional(),
  favorite: z.boolean(),
  archivedAt: timestamp.nullable(),
  collapsed: z.boolean(),
}) satisfies z.ZodType<Project>;

/** One person a project or team is shared with. */
export const memberSchema = z.object({
  ...base,
  projectId: id,
  userId: id,
  name: z.string().max(60),
  role: z.enum(["owner", "editor", "commenter", "viewer"]),
}) satisfies z.ZodType<Member>;

/** A section. */
export const sectionSchema = z.object({
  ...base,
  projectId: id,
  name: z.string().min(1).max(120),
  order: orderKey,
  archivedAt: timestamp.nullable(),
  collapsed: z.boolean(),
}) satisfies z.ZodType<Section>;

/** A label. */
export const labelSchema = z.object({
  ...base,
  name: z.string().regex(/^[^\s@#{}]{1,60}$/),
  teamId: id.nullable().optional(),
  color,
  order: orderKey,
  favorite: z.boolean(),
}) satisfies z.ZodType<Label>;

/** Display options saved for one view. */
export const displaySchema = z.object({
  ...base,
  id: z.string().regex(/^[a-z]+(\/[0-9A-Za-z_-]{1,48})?$/),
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
  layout: z.enum(["list", "board", "table", "day", "week", "month"]).optional(),
  columns: z.array(z.enum(COLUMNS)).max(COLUMNS.length).readonly().optional(),
}) satisfies z.ZodType<DisplaySettings>;

/** An emoji a comment can have. */
export const emojiSchema = z.enum(REACTIONS);

/** The longest a comment can be. */
export const MAX_COMMENT = 15_000;

/** A comment's fields, before the rules that tie them together. */
export const commentBodySchema = z.object({
  ...base,
  taskId: id.nullable(),
  projectId: id.nullable(),
  body: z.string().max(MAX_COMMENT),
  authorId: id.optional(),
  reactions: z
    .array(z.object({ emoji: emojiSchema, userIds: z.array(id).readonly() }))
    .readonly()
    .optional(),
  attachments: z.array(attachmentSchema).max(10).readonly(),
});

/** A comment on a task or project, with its attached files. */
export const commentSchema = commentBodySchema
  .refine(
    (comment) => (comment.taskId === null) !== (comment.projectId === null),
    {
      error: "A comment belongs to exactly one task or project",
    },
  )
  .refine(
    (comment) => comment.body.trim() !== "" || comment.attachments.length > 0,
    { error: "A comment needs text or a file" },
  ) satisfies z.ZodType<Comment>;

/** A reminder that went off, or news of what someone else did. */
export const notificationSchema = z.object({
  ...base,
  event: z.enum(NEWS_EVENTS).optional(),
  actor: z.string().max(60).optional(),
  text: z.string().max(500).optional(),
  projectId: id.nullable().optional(),
  teamId: id.nullable().optional(),
  taskId: id.nullable(),
  title: z.string().min(1).max(500),
  at: timestamp,
  readAt: timestamp.nullable(),
  snoozedUntil: timestamp.nullable(),
}) satisfies z.ZodType<Notification>;

/** One account setting. */
export const settingSchema = z.object({
  ...base,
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
    "sidebar",
    "swipeRight",
    "swipeLeft",
  ]),
  value: z.string().max(8192),
}) satisfies z.ZodType<Setting>;

/** A saved view. */
export const viewSchema = z.object({
  ...base,
  name: z.string().min(1).max(60),
  query: z.string().min(1).max(1024),
  teamId: id.nullable().optional(),
  color,
  order: orderKey,
  favorite: z.boolean(),
}) satisfies z.ZodType<SavedView>;

/** The most text a template's rows may hold, so that one always fits in a request. */
const MAX_TEMPLATE_CHARS = 400_000;

/** A template's rows. */
const templateRowsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("section"),
        name: z.string().min(1).max(120),
      }),
      z.object({
        kind: z.literal("task"),
        depth: z.number().int().min(0).max(16),
        line: z.string().min(1).max(4000),
        description: z.string().max(16_000),
      }),
    ]),
  )
  .max(1000)
  .readonly()
  .refine((rows) => JSON.stringify(rows).length <= MAX_TEMPLATE_CHARS, {
    error: "The template is too long",
  });

/** A template. */
export const templateSchema = z.object({
  ...base,
  name: z.string().min(1).max(120),
  teamId: id.nullable().optional(),
  order: orderKey,
  rows: templateRowsSchema,
}) satisfies z.ZodType<Template>;
