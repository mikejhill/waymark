/** @file The shapes the public API sends and takes. They are a promise, so they stay apart from what is stored. */

import type { Comment, Label, Project, Section, Task } from "@waymark/core";
import { z } from "zod";

/** Schemas for everything the API takes and sends. */
export class ApiSchemas {
  static readonly #id = z.string().min(1).max(64);
  static readonly #day = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Write a date as 2027-03-01");
  static readonly #instant = z.iso.datetime();
  static readonly #title = z.string().min(1).max(500);
  static readonly #description = z.string().max(16_000);
  static readonly #name = z.string().trim().min(1).max(120);
  static readonly #priority = z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]);
  static readonly #labels = z.array(z.string().min(1).max(60)).max(50);
  static readonly #minutes = z.number().int().min(1).max(1440);
  static readonly #phrase = z
    .string()
    .min(1)
    .max(200)
    .meta({ description: "A date in words, such as `every monday 9am`" });
  static readonly taskOutput = z.object({
    id: ApiSchemas.#id,
    title: ApiSchemas.#title,
    description: ApiSchemas.#description,
    projectId: ApiSchemas.#id,
    sectionId: ApiSchemas.#id.nullable(),
    parentId: ApiSchemas.#id.nullable(),
    priority: ApiSchemas.#priority.meta({
      description: "1 is the most urgent",
    }),
    labels: ApiSchemas.#labels,
    assigneeId: ApiSchemas.#id.nullable(),
    due: z
      .object({
        date: ApiSchemas.#day,
        time: z.string().nullable(),
        repeats: z.boolean(),
        text: z.string(),
      })
      .nullable(),
    deadline: ApiSchemas.#day.nullable(),
    durationMinutes: ApiSchemas.#minutes.nullable(),
    completedAt: ApiSchemas.#instant.nullable(),
    createdAt: ApiSchemas.#instant,
    updatedAt: ApiSchemas.#instant,
  });
  static readonly projectOutput = z.object({
    id: ApiSchemas.#id,
    name: ApiSchemas.#name,
    description: ApiSchemas.#description,
    color: z.string(),
    parentId: ApiSchemas.#id.nullable(),
    teamId: ApiSchemas.#id.nullable(),
    isInbox: z.boolean(),
    favorite: z.boolean(),
    archived: z.boolean(),
    createdAt: ApiSchemas.#instant,
    updatedAt: ApiSchemas.#instant,
  });
  static readonly sectionOutput = z.object({
    id: ApiSchemas.#id,
    projectId: ApiSchemas.#id,
    name: ApiSchemas.#name,
    createdAt: ApiSchemas.#instant,
    updatedAt: ApiSchemas.#instant,
  });
  static readonly labelOutput = z.object({
    id: ApiSchemas.#id,
    name: z.string(),
    color: z.string(),
    teamId: ApiSchemas.#id.nullable(),
    favorite: z.boolean(),
  });
  static readonly commentOutput = z.object({
    id: ApiSchemas.#id,
    taskId: ApiSchemas.#id.nullable(),
    projectId: ApiSchemas.#id.nullable(),
    authorId: ApiSchemas.#id.nullable(),
    body: z.string(),
    attachments: z.array(
      z.object({
        name: z.string(),
        type: z.string(),
        size: z.number().int(),
      }),
    ),
    createdAt: ApiSchemas.#instant,
    updatedAt: ApiSchemas.#instant,
  });
  static readonly userOutput = z.object({
    id: ApiSchemas.#id,
    name: z.string(),
    timeZone: z.string(),
    inboxId: ApiSchemas.#id,
  });
  /** The fields a task can be given, by name rather than in its line. */
  static readonly #taskFields = {
    description: ApiSchemas.#description
      .optional()
      .meta({ description: "Notes" }),
    priority: ApiSchemas.#priority
      .optional()
      .meta({ description: "1 is the most urgent, 4 is none" }),
    labels: ApiSchemas.#labels.optional().meta({
      description: "Every label it has, without @; replaces the rest",
    }),
    due: ApiSchemas.#phrase.nullable().optional(),
    deadline: ApiSchemas.#day
      .nullable()
      .optional()
      .meta({ description: "The last day it can be done, as `2027-03-01`" }),
    durationMinutes: ApiSchemas.#minutes
      .nullable()
      .optional()
      .meta({ description: "How long it takes" }),
    assigneeId: ApiSchemas.#id
      .nullable()
      .optional()
      .meta({ description: "Who does it, in a shared project" }),
    projectId: ApiSchemas.#id.optional().meta({
      description: "The project to put it in",
    }),
    sectionId: ApiSchemas.#id.nullable().optional(),
    parentId: ApiSchemas.#id
      .nullable()
      .optional()
      .meta({ description: "The task it is a sub-task of" }),
  };
  static readonly newTask = z
    .strictObject({
      line: z.string().min(1).max(4000).optional().meta({
        description:
          "A task line, such as `Pay rent every 1st #Home @bills p1`. Send this or `title`",
      }),
      title: ApiSchemas.#title.optional().meta({
        description: "A title taken as it is. Send this or `line`",
      }),
      ...ApiSchemas.#taskFields,
    })
    .refine(
      (task) => (task.line === undefined) !== (task.title === undefined),
      {
        error: "Send either line or title",
      },
    );
  static readonly taskChanges = z.strictObject({
    title: ApiSchemas.#title.optional(),
    ...ApiSchemas.#taskFields,
  });
  /** What may be said about a completion; sending nothing completes it now. */
  static readonly completion = z
    .strictObject({
      on: ApiSchemas.#day.optional().meta({
        description:
          "The day it was done, today or earlier in the account's time zone. A repeating task goes on from there.",
      }),
    })
    .optional();
  static readonly newProject = z.strictObject({
    name: ApiSchemas.#name,
    description: ApiSchemas.#description.optional(),
    color: z.string().min(1).max(32).optional(),
    parentId: ApiSchemas.#id.optional(),
    teamId: ApiSchemas.#id.optional(),
  });
  static readonly projectChanges = z.strictObject({
    name: ApiSchemas.#name.optional(),
    description: ApiSchemas.#description.optional(),
    color: z.string().min(1).max(32).optional(),
    favorite: z.boolean().optional(),
    archived: z.boolean().optional(),
  });
  static readonly newSection = z.strictObject({
    projectId: ApiSchemas.#id,
    name: ApiSchemas.#name,
  });
  static readonly sectionChanges = z.strictObject({ name: ApiSchemas.#name });
  static readonly newLabel = z.strictObject({
    name: z
      .string()
      .regex(
        /^[^\s@#{}]{1,60}$/,
        "A label is one word without @, #, or braces",
      ),
  });
  static readonly #body = z.string().trim().min(1).max(15_000);
  static readonly newComment = z
    .strictObject({
      taskId: ApiSchemas.#id.optional().meta({
        description: "The task to comment on. Send this or `projectId`",
      }),
      projectId: ApiSchemas.#id.optional().meta({
        description: "The project to comment on. Send this or `taskId`",
      }),
      body: ApiSchemas.#body,
    })
    .refine(
      ({ taskId, projectId }) =>
        (taskId === undefined) !== (projectId === undefined),
      { error: "Send either taskId or projectId" },
    );
  static readonly commentChanges = z.strictObject({ body: ApiSchemas.#body });
  static readonly #page = {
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
  static readonly taskFilter = z.strictObject({
    query: z.string().min(1).max(1024).optional().meta({
      description: "A query as in the app, such as `(today | overdue) & @home`",
    }),
    projectId: ApiSchemas.#id
      .optional()
      .meta({ description: "Only what is in this project" }),
    sectionId: ApiSchemas.#id
      .optional()
      .meta({ description: "Only what is in this section" }),
    status: z
      .enum(["open", "completed", "all"])
      .default("open")
      .meta({ description: "Open tasks, completed ones, or both" }),
    ...ApiSchemas.#page,
  });
  static readonly pageFilter = z.strictObject(ApiSchemas.#page);
  static readonly sectionFilter = z.strictObject({
    projectId: ApiSchemas.#id
      .optional()
      .meta({ description: "Only what is in this project" }),
    ...ApiSchemas.#page,
  });
  static readonly commentFilter = z.strictObject({
    taskId: ApiSchemas.#id
      .optional()
      .meta({ description: "Only those on this task" }),
    projectId: ApiSchemas.#id
      .optional()
      .meta({ description: "Only those on this project" }),
    ...ApiSchemas.#page,
  });
}

/** One page of a list. */
export interface Page<T> {
  readonly items: readonly T[];
  /** What to send as `cursor` for the next page, or null at the end. */
  readonly nextCursor: string | null;
}

/** Shows things the way the API answers with them. */
export class ApiViews {
  /** A task as the API sends it. */
  static task(task: Task): z.input<typeof ApiSchemas.taskOutput> {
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
  static project(project: Project): z.input<typeof ApiSchemas.projectOutput> {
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
  static section(section: Section): z.input<typeof ApiSchemas.sectionOutput> {
    const { id, projectId, name, createdAt, updatedAt } = section;
    return { id, projectId, name, createdAt, updatedAt };
  }

  /** A label as the API sends it. */
  static label(label: Label): z.input<typeof ApiSchemas.labelOutput> {
    const { id, name, color, favorite } = label;
    return { id, name, color, teamId: label.teamId ?? null, favorite };
  }

  /** A comment as the API sends it. */
  static comment(comment: Comment): z.input<typeof ApiSchemas.commentOutput> {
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
}
