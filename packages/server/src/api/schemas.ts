/** @file The shapes the public API sends and takes. They are a promise, so they stay apart from what is stored. */

import { z } from "zod";

/** Schemas for everything the API takes and sends. */
export class ApiSchemas {
  static readonly #id = z.string().min(1).max(64);
  static readonly #day = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Write a date as 2027-03-01");
  static readonly #instant = z.iso.datetime();
  /** Nothing that is written down was done before it. */
  static readonly #firstDay = "1970-01-01";
  static readonly #tooOld = "Send a day from 1970-01-01 on";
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
  static readonly #phrase = z.string().min(1).max(200).meta({
    description:
      "A date in words: `tomorrow 9am`, `2027-03-01`, `next friday`, `every 1st 9am`, `every 3 months`, `every mon starting mar 1`. Counted from today in the account's time zone; a repeating one begins at the next day that fits, which may be today, unless it says when. Null clears it",
  });
  static readonly taskOutput = z.object({
    id: ApiSchemas.#id,
    title: ApiSchemas.#title,
    description: ApiSchemas.#description,
    projectId: ApiSchemas.#id,
    projectName: z.string(),
    sectionId: ApiSchemas.#id.nullable(),
    sectionName: z.string().nullable(),
    parentId: ApiSchemas.#id
      .nullable()
      .meta({ description: "The task it is a sub-task of" }),
    priority: ApiSchemas.#priority.meta({
      description: "1 is the most urgent, 4 is none",
    }),
    labels: ApiSchemas.#labels,
    assigneeId: ApiSchemas.#id.nullable(),
    assigneeName: z.string().nullable(),
    commentCount: z.number().int().meta({
      description: "How many comments it has; read them with `taskId`",
    }),
    due: z
      .object({
        date: ApiSchemas.#day,
        time: z.string().nullable(),
        repeats: z.boolean(),
        text: z.string(),
      })
      .nullable()
      .meta({ description: "The day it is planned for" }),
    deadline: ApiSchemas.#day
      .nullable()
      .meta({ description: "The last day it can be done" }),
    durationMinutes: ApiSchemas.#minutes.nullable(),
    completedAt: ApiSchemas.#instant.nullable().meta({
      description:
        "Null while it is open. Completing a repeating task moves `due` to its next date instead, until it has no more",
    }),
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
    openTasks: z.number().int().meta({
      description:
        "How many open tasks it has, without their sub-tasks; none once it is archived",
    }),
    members: z.array(z.object({ id: ApiSchemas.#id, name: z.string() })).meta({
      description:
        "Who shares it, whose `id` can be a task's `assigneeId`; empty when it is not shared",
    }),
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
  static readonly attachmentOutput = z.object({
    id: ApiSchemas.#id.meta({
      description: "`getFile` returns the file with this id",
    }),
    name: z.string(),
    type: z.string(),
    size: z.number().int(),
  });
  static readonly commentOutput = z.object({
    id: ApiSchemas.#id,
    taskId: ApiSchemas.#id.nullable(),
    projectId: ApiSchemas.#id.nullable(),
    authorId: ApiSchemas.#id.nullable(),
    authorName: z.string().nullable().meta({
      description: "Null when that person no longer shares the project",
    }),
    body: z.string(),
    attachments: z.array(ApiSchemas.attachmentOutput),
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
    description: ApiSchemas.#description.optional().meta({
      description:
        "The text under the title, in Markdown; replaces what was there. To add a remark, add a comment",
    }),
    priority: ApiSchemas.#priority
      .optional()
      .meta({ description: "1 is the most urgent, 4 is none" }),
    labels: ApiSchemas.#labels.optional().meta({
      description:
        "Every label it has, without @; replaces the rest. A new name makes a new label",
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
    assigneeId: ApiSchemas.#id.nullable().optional().meta({
      description: "Who does it: one of the `members` of its project",
    }),
    projectId: ApiSchemas.#id.optional().meta({
      description: "The project to put it in",
    }),
    sectionId: ApiSchemas.#id.nullable().optional().meta({
      description: "The section to put it in, which also sets its project",
    }),
    parentId: ApiSchemas.#id.nullable().optional().meta({
      description:
        "The task to make it a sub-task of, which also sets its project and section",
    }),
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
  static readonly taskChanges = z
    .strictObject({
      title: ApiSchemas.#title.optional(),
      ...ApiSchemas.#taskFields,
      addLabels: ApiSchemas.#labels.optional().meta({
        description:
          "Labels to add to those it has, without @. A new name makes a new label. Not together with `labels`",
      }),
      removeLabels: ApiSchemas.#labels.optional().meta({
        description:
          "Labels to take off, without @; the rest stay. Not together with `labels`",
      }),
    })
    .refine(
      ({ labels, addLabels, removeLabels }) =>
        labels === undefined ||
        (addLabels === undefined && removeLabels === undefined),
      { error: "Send either labels, or addLabels and removeLabels" },
    );
  /** What may be said about a completion; sending nothing completes it now. */
  static readonly completion = z
    .strictObject({
      on: ApiSchemas.#day.optional().meta({
        description:
          "The day it was done, today or earlier in the account's time zone. A repeating task goes on from there.",
      }),
    })
    .optional();
  /** When a task was done before it was here. */
  static readonly pastCompletions = z.strictObject({
    completions: z
      .array(
        z
          .strictObject({
            on: z.iso
              .date()
              .refine((day) => day >= ApiSchemas.#firstDay, ApiSchemas.#tooOld)
              .optional()
              .meta({ description: "The day, when the time is not known" }),
            at: ApiSchemas.#instant
              .refine((at) => at >= ApiSchemas.#firstDay, ApiSchemas.#tooOld)
              .optional()
              .meta({ description: "The instant, when the time is known" }),
            by: ApiSchemas.#id.optional().meta({
              description:
                "Who did it: you, or someone who shares the project. You when left out.",
            }),
          })
          .refine(({ on, at }) => (on === undefined) !== (at === undefined), {
            error: "Send either on or at",
          }),
      )
      .min(1)
      .max(1000),
  });
  static readonly pastOutput = z.object({
    id: z.string().meta({ description: "The task" }),
    recorded: z.int(),
    skipped: z
      .int()
      .meta({ description: "How many were in the history already" }),
  });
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
      body: ApiSchemas.#body.optional().meta({
        description:
          "The text, in Markdown. Only a comment with files can do without",
      }),
      attachmentIds: z.array(ApiSchemas.#id).max(10).optional().meta({
        description:
          "The `id` of each file to attach, as `addFile` gave it or as another comment lists it",
      }),
    })
    .refine(
      ({ body, attachmentIds = [] }) =>
        body !== undefined || attachmentIds.length > 0,
      { error: "Send a body, attachmentIds, or both" },
    )
    .refine(
      ({ taskId, projectId }) =>
        (taskId === undefined) !== (projectId === undefined),
      { error: "Send either taskId or projectId" },
    );
  /** A form with one file in it. */
  static readonly newFile = z.strictObject({
    file: z
      .file({ error: "send the file itself, with its name, not text" })
      .meta({
        description: "The file, with its name, up to 25 MB",
      }),
  });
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
      .meta({ description: "Where the page before said the next one starts" }),
  };
  /** How to write a query, for programs that cannot look at the app's help. */
  static readonly #queryGuide = [
    "A query as in the app, such as `(today | overdue) & #Home & !@errand`.",
    "Combine with `&`, `|`, `!`, and brackets.",
    "Dates: `today`, `overdue`, `no date`, `recurring`, `date: friday`, `date before: 2027-03-01`, `date after: yesterday` (both leave out the day itself), `deadline before: 2027-03-01`, `no deadline`, `created after: yesterday`;",
    "`next 7 days` is today and the 6 days after it, and what is overdue.",
    "Places: `#Project`, `##Project` with the projects inside it, `/Section`.",
    "Labels: `@label`, `no labels`. Names may hold `*` for any text.",
    "Priority: `p1` is the most urgent, to `p4` for none. People: `+Name`, `+me`, `unassigned`.",
    "Text: `search: word` looks in titles, descriptions, and comments, not in the names of projects or sections.",
    "Others: `subtask`, `focus`",
  ].join(" ");
  static readonly taskFilter = z.strictObject({
    query: z.string().min(1).max(1024).optional().meta({
      description: ApiSchemas.#queryGuide,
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
