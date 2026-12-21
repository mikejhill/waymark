/** @file The shapes the public API sends and takes. They are a promise, so they stay apart from what is stored. */

import type { Comment, Label, Project, Section, Task } from "@waymark/core";
import { z } from "zod";

const id = z.string().min(1).max(64);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Write a date as 2027-03-01");
const instant = z.iso.datetime();
const title = z.string().min(1).max(500);
const description = z.string().max(16_000);
const name = z.string().trim().min(1).max(120);
const priority = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
const labels = z.array(z.string().min(1).max(60)).max(50);
const minutes = z.number().int().min(1).max(1440);
const phrase = z
  .string()
  .min(1)
  .max(200)
  .meta({ description: "A date in words, such as `every monday 9am`" });

export const taskOutput = z.object({
  id,
  title,
  description,
  projectId: id,
  sectionId: id.nullable(),
  parentId: id.nullable(),
  priority: priority.meta({ description: "1 is the most urgent" }),
  labels,
  assigneeId: id.nullable(),
  due: z
    .object({
      date: day,
      time: z.string().nullable(),
      repeats: z.boolean(),
      text: z.string(),
    })
    .nullable(),
  deadline: day.nullable(),
  durationMinutes: minutes.nullable(),
  completedAt: instant.nullable(),
  createdAt: instant,
  updatedAt: instant,
});

export const projectOutput = z.object({
  id,
  name,
  description,
  color: z.string(),
  parentId: id.nullable(),
  teamId: id.nullable(),
  isInbox: z.boolean(),
  favorite: z.boolean(),
  archived: z.boolean(),
  createdAt: instant,
  updatedAt: instant,
});

export const sectionOutput = z.object({
  id,
  projectId: id,
  name,
  createdAt: instant,
  updatedAt: instant,
});

export const labelOutput = z.object({
  id,
  name: z.string(),
  color: z.string(),
  teamId: id.nullable(),
  favorite: z.boolean(),
});

export const commentOutput = z.object({
  id,
  taskId: id.nullable(),
  projectId: id.nullable(),
  authorId: id.nullable(),
  body: z.string(),
  attachments: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      size: z.number().int(),
    }),
  ),
  createdAt: instant,
  updatedAt: instant,
});

export const userOutput = z.object({
  id,
  name: z.string(),
  timeZone: z.string(),
  inboxId: id,
});

/** The fields a task can be given, by name rather than in its line. */
const taskFields = {
  description: description.optional().meta({ description: "Notes" }),
  priority: priority
    .optional()
    .meta({ description: "1 is the most urgent, 4 is none" }),
  labels: labels
    .optional()
    .meta({ description: "Every label it has, without @; replaces the rest" }),
  due: phrase.nullable().optional(),
  deadline: day
    .nullable()
    .optional()
    .meta({ description: "The last day it can be done, as `2027-03-01`" }),
  durationMinutes: minutes
    .nullable()
    .optional()
    .meta({ description: "How long it takes" }),
  assigneeId: id
    .nullable()
    .optional()
    .meta({ description: "Who does it, in a shared project" }),
  projectId: id.optional().meta({
    description: "The project to put it in",
  }),
  sectionId: id.nullable().optional(),
  parentId: id
    .nullable()
    .optional()
    .meta({ description: "The task it is a sub-task of" }),
};

export const newTask = z
  .strictObject({
    line: z.string().min(1).max(4000).optional().meta({
      description:
        "A task line, such as `Pay rent every 1st #Home @bills p1`. Send this or `title`",
    }),
    title: title.optional().meta({
      description: "A title taken as it is. Send this or `line`",
    }),
    ...taskFields,
  })
  .refine((task) => (task.line === undefined) !== (task.title === undefined), {
    error: "Send either line or title",
  });

export const taskChanges = z.strictObject({
  title: title.optional(),
  ...taskFields,
});

export const newProject = z.strictObject({
  name,
  description: description.optional(),
  color: z.string().min(1).max(32).optional(),
  parentId: id.optional(),
  teamId: id.optional(),
});

export const projectChanges = z.strictObject({
  name: name.optional(),
  description: description.optional(),
  color: z.string().min(1).max(32).optional(),
  favorite: z.boolean().optional(),
  archived: z.boolean().optional(),
});

export const newSection = z.strictObject({ projectId: id, name });
export const sectionChanges = z.strictObject({ name });

export const newLabel = z.strictObject({
  name: z
    .string()
    .regex(/^[^\s@#{}]{1,60}$/, "A label is one word without @, #, or braces"),
});

const body = z.string().trim().min(1).max(15_000);

export const newComment = z
  .strictObject({
    taskId: id.optional().meta({
      description: "The task to comment on. Send this or `projectId`",
    }),
    projectId: id.optional().meta({
      description: "The project to comment on. Send this or `taskId`",
    }),
    body,
  })
  .refine(
    ({ taskId, projectId }) =>
      (taskId === undefined) !== (projectId === undefined),
    { error: "Send either taskId or projectId" },
  );
export const commentChanges = z.strictObject({ body });

const page = {
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(500)
    .default(100)
    .meta({ description: "The most to send in one page" }),
  cursor: z
    .string()
    .max(200)
    .optional()
    .meta({ description: "The `nextCursor` of the page before" }),
};

export const taskFilter = z.strictObject({
  query: z.string().min(1).max(1024).optional().meta({
    description: "A query as in the app, such as `(today | overdue) & @home`",
  }),
  projectId: id
    .optional()
    .meta({ description: "Only what is in this project" }),
  sectionId: id
    .optional()
    .meta({ description: "Only what is in this section" }),
  status: z
    .enum(["open", "completed", "all"])
    .default("open")
    .meta({ description: "Open tasks, completed ones, or both" }),
  ...page,
});
export const pageFilter = z.strictObject(page);
export const sectionFilter = z.strictObject({
  projectId: id
    .optional()
    .meta({ description: "Only what is in this project" }),
  ...page,
});
export const commentFilter = z.strictObject({
  taskId: id.optional().meta({ description: "Only those on this task" }),
  projectId: id.optional().meta({ description: "Only those on this project" }),
  ...page,
});

/** One page of a list. */
export interface Page<T> {
  readonly items: readonly T[];
  /** What to send as `cursor` for the next page, or null at the end. */
  readonly nextCursor: string | null;
}

/** A task as the API sends it. */
export function taskView(task: Task): z.input<typeof taskOutput> {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    projectId: task.projectId,
    sectionId: task.sectionId,
    parentId: task.parentId,
    priority: task.priority,
    labels: [...task.labels],
    assigneeId: task.assigneeId ?? null,
    due:
      task.due === null
        ? null
        : {
            date: task.due.date,
            time: task.due.time,
            repeats: task.due.recurrence !== null,
            text: task.due.text,
          },
    deadline: task.deadline,
    durationMinutes: task.durationMinutes,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

/** A project as the API sends it. */
export function projectView(project: Project): z.input<typeof projectOutput> {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    color: project.color,
    parentId: project.parentId,
    teamId: project.teamId ?? null,
    isInbox: project.isInbox,
    favorite: project.favorite,
    archived: project.archivedAt !== null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

/** A section as the API sends it. */
export function sectionView(section: Section): z.input<typeof sectionOutput> {
  const { id, projectId, name, createdAt, updatedAt } = section;
  return { id, projectId, name, createdAt, updatedAt };
}

/** A label as the API sends it. */
export function labelView(label: Label): z.input<typeof labelOutput> {
  const { id, name, color, favorite } = label;
  return { id, name, color, teamId: label.teamId ?? null, favorite };
}

/** A comment as the API sends it. */
export function commentView(comment: Comment): z.input<typeof commentOutput> {
  return {
    id: comment.id,
    taskId: comment.taskId,
    projectId: comment.projectId,
    authorId: comment.authorId ?? null,
    body: comment.body,
    attachments: comment.attachments.map(({ name, type, size }) => ({
      name,
      type,
      size,
    })),
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  };
}
