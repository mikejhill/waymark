/** @file Tasks and comments of an archive that is being made. */

import { OrderKeys } from "@waymark/core";
import type { Task } from "@waymark/core";

import type { Archive } from "../archive.ts";
import { TextPieces } from "../pieces.ts";
import { MAX_COMMENT } from "../schemas.ts";
import type { ArchiveLabels } from "./archive-labels.ts";
import type { Fresh } from "./fresh.ts";
import type { ForeignTask } from "./list.ts";
import { ForeignTasks } from "./list.ts";

/** A comment as an archive holds it. */
type Comment = Archive["entities"]["comment"][number];

/** Collects tasks with their comments. */
export class ArchiveTasks {
  static readonly #maxTitle = 500;
  static readonly #maxDescription = 16_000;
  static readonly #maxReminders = 20;

  readonly #fresh: Fresh;
  readonly #labels: ArchiveLabels;
  readonly #all: Task[] = [];
  readonly #comments: Comment[] = [];

  constructor(fresh: Fresh, labels: ArchiveLabels) {
    this.#fresh = fresh;
    this.#labels = labels;
  }

  /** Every task so far. */
  get all(): readonly Task[] {
    return this.#all;
  }

  /** The comments on them. */
  get comments(): readonly Comment[] {
    return this.#comments;
  }

  /** Add a task and its comments. */
  add(
    task: ForeignTask,
    position: Pick<Task, "id" | "projectId" | "parentId" | "sectionId">,
  ): void {
    const title = task.title.trim().replace(/\s+/g, " ");
    const tooLong = title.length > ArchiveTasks.#maxTitle;
    const { labels, more } = this.#labels.labelled(task.labels);
    // What is too long for the description goes on in comments.
    const [description = "", ...rest] = TextPieces.split(
      ForeignTasks.below(tooLong ? title : "", [
        task.description.trim(),
        more.length === 0 ? "" : `Labels: ${more.join(", ")}`,
      ]),
      ArchiveTasks.#maxDescription,
    );
    this.#all.push({
      ...this.#fresh.base(),
      ...position,
      title: title === "" ? "Untitled" : title.slice(0, ArchiveTasks.#maxTitle),
      description,
      order: this.#fresh.next(),
      priority: task.priority,
      labels,
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders.slice(0, ArchiveTasks.#maxReminders),
      uncompletable: task.uncompletable,
      completedAt:
        task.completedAt === null
          ? null
          : ArchiveTasks.#timestamp(task.completedAt, this.#fresh.now),
      completionCount: 0,
      collapsed: false,
    });
    this.#comment(position.id, [
      ...rest.map((body) => ({ body, at: this.#fresh.now })),
      ...task.comments
        .map(({ body, at }) => ({
          body,
          at: ArchiveTasks.#timestamp(at, this.#fresh.now),
        }))
        .sort((a, b) => OrderKeys.compare(a.at, b.at)),
    ]);
  }

  /** Add comments in order, each as many as it takes, and none at the same moment as another. */
  #comment(
    taskId: string,
    comments: readonly { readonly body: string; readonly at: string }[],
  ): void {
    let last = 0;
    for (const { body, at } of comments) {
      for (const piece of TextPieces.split(body.trim(), MAX_COMMENT)) {
        last = Math.max(Date.parse(at), last + 1);
        this.#comments.push({
          ...this.#fresh.base(),
          createdAt: new Date(last).toISOString(),
          taskId,
          projectId: null,
          body: piece,
          attachments: [],
        });
      }
    }
  }

  /** A date and time as it is stored; `otherwise` when it is not one. */
  static #timestamp(text: string | null, otherwise: string): string {
    // Calendars leave the dashes and colons out, which the parser does not take.
    const iso = (text ?? "").replace(
      /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/,
      "$1-$2-$3T$4:$5:$6",
    );
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? otherwise : new Date(ms).toISOString();
  }
}
