/** @file Entity types shared by every package: tasks, projects, sections, labels, and saved views. */

import type { RecurrenceRule } from "../recurrence/index.js";

/** Task priority: 1 is the most urgent, 4 is the default "no priority". */
export type Priority = 1 | 2 | 3 | 4;

/** When a task is due. Dates are `YYYY-MM-DD` and times `HH:MM`, both in the owner's time zone. */
export interface Due {
  readonly date: string;
  readonly time: string | null;
  readonly recurrence: RecurrenceRule | null;
  /** The phrase the user typed, kept so the task line round-trips (P8). */
  readonly text: string;
}

/** When to remind: some minutes before the task is due, or at a date and time of its own. */
export type Reminder =
  | { readonly kind: "before"; readonly minutes: number }
  /** `due` always has a time, and repeats when it has a recurrence. */
  | { readonly kind: "at"; readonly due: Due };

/** Fields every stored entity carries. */
export interface EntityBase {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Set when the entity is in the trash; purged 30 days later. */
  readonly deletedAt: string | null;
}

/** A task, possibly a sub-task of another task in the same project. */
export interface Task extends EntityBase {
  readonly title: string;
  readonly description: string;
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly parentId: string | null;
  /** Fractional ordering key among siblings. */
  readonly order: string;
  readonly priority: Priority;
  /** Label names, without the `@`. */
  readonly labels: readonly string[];
  /** The member of the task's shared project it is for; missing or null means anyone. */
  readonly assigneeId?: string | null | undefined;
  /** Who gave it to them. */
  readonly assignerId?: string | null | undefined;
  readonly due: Due | null;
  /** Hard end date `YYYY-MM-DD`, separate from the due date. */
  readonly deadline: string | null;
  readonly durationMinutes: number | null;
  /** The task's own reminders; missing or empty means the automatic one applies. */
  readonly reminders?: readonly Reminder[] | undefined;
  /** A heading-like task with no checkbox. */
  readonly uncompletable: boolean;
  readonly completedAt: string | null;
  readonly completionCount: number;
  readonly collapsed: boolean;
}

/** A project; the Inbox is the one project with `isInbox` set. */
export interface Project extends EntityBase {
  readonly name: string;
  readonly description: string;
  readonly color: string;
  readonly parentId: string | null;
  readonly order: string;
  readonly isInbox: boolean;
  /** The team it belongs to, with the folder it is in there. */
  readonly teamId?: string | null | undefined;
  readonly folderId?: string | null | undefined;
  readonly favorite: boolean;
  readonly archivedAt: string | null;
  readonly collapsed: boolean;
}

/** A space that people share, holding projects, folders, labels, and saved views. */
export interface Team extends EntityBase {
  readonly name: string;
  readonly color: string;
  readonly order: string;
  readonly collapsed: boolean;
}

/** A shelf for projects inside a team. */
export interface Folder extends EntityBase {
  readonly teamId: string;
  readonly name: string;
  readonly order: string;
  readonly collapsed: boolean;
}

/** What someone may do in a shared project: everything, edit, comment, or only look. */
export type Role = "owner" | "editor" | "commenter" | "viewer";

/** One person a project or team is shared with. An unshared one has no members. */
export interface Member extends EntityBase {
  /** The project, or the team, which then stands for every project in it. */
  readonly projectId: string;
  readonly userId: string;
  readonly name: string;
  readonly role: Role;
}

/** A named group of tasks inside a project. */
export interface Section extends EntityBase {
  readonly projectId: string;
  readonly name: string;
  readonly order: string;
  readonly archivedAt: string | null;
  readonly collapsed: boolean;
}

/** A label that tasks reference by name. */
export interface Label extends EntityBase {
  /** The team it is offered to; missing for a personal one. */
  readonly teamId?: string | null | undefined;
  readonly name: string;
  readonly color: string;
  readonly order: string;
  readonly favorite: boolean;
}

/** A saved query shown as a view. */
export interface SavedView extends EntityBase {
  /** The team it is offered to; missing for a personal one. */
  readonly teamId?: string | null | undefined;
  readonly name: string;
  readonly query: string;
  readonly color: string;
  readonly order: string;
  readonly favorite: boolean;
}

/** A section or task in a template. */
export type TemplateRow =
  | { readonly kind: "section"; readonly name: string }
  | {
      readonly kind: "task";
      /** How many tasks it is inside. */
      readonly depth: number;
      /** The task as one line, with dates that count from the day the template is used. */
      readonly line: string;
      readonly description: string;
    };

/** A list kept to start projects from. */
export interface Template extends EntityBase {
  /** The team it is offered to; missing for a personal one. */
  readonly teamId?: string | null | undefined;
  readonly name: string;
  readonly order: string;
  readonly rows: readonly TemplateRow[];
}

/** A file attached to a comment; the bytes live on the server under the id. */
export interface Attachment {
  readonly id: string;
  readonly name: string;
  /** The file's media type, such as `image/png`. */
  readonly type: string;
  readonly size: number;
}

/** A comment on a task or a project: text, files, or both. */
export interface Comment extends EntityBase {
  /** The task commented on, or null for a project comment. */
  readonly taskId: string | null;
  /** The project commented on, or null for a task comment. */
  readonly projectId: string | null;
  readonly body: string;
  /** Who wrote it; missing on comments from before accounts could share. */
  readonly authorId?: string | undefined;
  readonly reactions?: readonly Reaction[] | undefined;
  readonly attachments: readonly Attachment[];
}

/** The emoji people can react to a comment with, in the order they are offered. */
export const REACTIONS = ["👍", "❤️", "🎉", "😄", "👀", "✅"] as const;

/** One emoji on a comment, and who chose it. */
export interface Reaction {
  readonly emoji: (typeof REACTIONS)[number];
  readonly userIds: readonly string[];
}

/** What someone else did that a notification can be about. */
export const NEWS_EVENTS = [
  "assigned",
  "completed",
  "commented",
  "mentioned",
  "shared",
] as const;

/** One such event. */
export type NewsEvent = (typeof NEWS_EVENTS)[number];

/** A reminder that went off, or news of what someone else did, kept until it is read. */
export interface Notification extends EntityBase {
  /** What someone else did; missing for reminders and the daily plan. */
  readonly event?: NewsEvent | undefined;
  /** The name of the person who did it. */
  readonly actor?: string | undefined;
  /** What they wrote, shortened. */
  readonly text?: string | undefined;
  /** The project the news is about, when it is not about a task. */
  readonly projectId?: string | null | undefined;
  /** The team the news is about. */
  readonly teamId?: string | null | undefined;
  /** The task to act on, or null for the daily plan and news about a project or team. */
  readonly taskId: string | null;
  /** The task's title when the reminder went off, or what the plan holds. */
  readonly title: string;
  /** When the reminder was set for. */
  readonly at: string;
  readonly readAt: string | null;
  /** Hidden until then, when it comes back unread; null when not snoozed. */
  readonly snoozedUntil: string | null;
}

/** How a view lays out its tasks: a list, a board, a table, or a calendar page. */
export type Layout = "list" | "board" | "table" | "day" | "week" | "month";

/** The columns a table can show beside the title, in the order they appear. */
export const COLUMNS = [
  "due",
  "deadline",
  "priority",
  "assignee",
  "duration",
  "project",
  "section",
  "labels",
  "created",
] as const;

/** One table column. */
export type Column = (typeof COLUMNS)[number];

/** How a view groups its tasks; `default` keeps the view's own grouping. */
export type Grouping =
  "default" | "none" | "date" | "priority" | "project" | "label" | "assignee";

/** How a view sorts its tasks; `default` keeps the view's own order. */
export type Sorting =
  "default" | "manual" | "smart" | "priority" | "name" | "created";

/** Display options saved for one view; the id is the view's key (for example `today`). */
export interface DisplaySettings extends EntityBase {
  readonly grouping: Grouping;
  readonly sorting: Sorting;
  readonly descending: boolean;
  readonly showCompleted: boolean;
  /** Missing in options saved before boards existed; read as `list`. */
  readonly layout?: Layout | undefined;
  /** The table's columns; missing until they are changed. */
  readonly columns?: readonly Column[] | undefined;
}

/** One synchronized account setting; the id names it (for example `homeView`). */
export interface Setting extends EntityBase {
  readonly value: string;
}

/** The named colors projects, labels, and views can use. */
export const COLORS = [
  "slate",
  "red",
  "orange",
  "amber",
  "lime",
  "green",
  "teal",
  "cyan",
  "blue",
  "indigo",
  "violet",
  "pink",
] as const;

/** One of the named colors. */
export type ColorName = (typeof COLORS)[number];
