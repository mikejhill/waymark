/** @file What people did, and how many tasks they completed. */

import type { DatabaseSync } from "node:sqlite";

import type { DayTally } from "@waymark/core";

import type { ActivityQuery, ActivityRow } from "./records.ts";
import { Rows } from "./rows.ts";

/** What people did, and how many tasks they completed. */
export class ActivityTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Add a history entry. */
  insert(row: Omit<ActivityRow, "seq">): void {
    this.#db
      .prepare(
        `INSERT INTO activity
           (at, actor_id, actor, event, kind, entity_id, project_id, task_id, title, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.at,
        row.actorId,
        row.actor,
        row.event,
        row.kind,
        row.entityId,
        row.projectId,
        row.taskId,
        row.title,
        row.detail,
      );
  }

  /** History entries, newest first. */
  find(query: ActivityQuery): ActivityRow[] {
    return this.#db
      .prepare(
        `SELECT * FROM activity
         WHERE project_id IN (SELECT value FROM json_each(:projects))
           AND (:task IS NULL OR task_id = :task)
           AND (:actor IS NULL OR actor_id = :actor)
           AND (:event IS NULL OR event = :event)
           AND (:before IS NULL OR seq < :before)
         ORDER BY seq DESC LIMIT :limit`,
      )
      .all({
        projects: JSON.stringify(query.projectIds),
        task: query.taskId,
        actor: query.actorId,
        event: query.event,
        before: query.before,
        limit: query.limit,
      })
      .map((row) => ({
        seq: Rows.integer(row, "seq"),
        at: Rows.text(row, "at"),
        actorId: Rows.text(row, "actor_id"),
        actor: Rows.text(row, "actor"),
        event: Rows.text(row, "event"),
        kind: Rows.text(row, "kind"),
        entityId: Rows.text(row, "entity_id"),
        projectId: Rows.text(row, "project_id"),
        taskId: Rows.nullableText(row, "task_id"),
        title: Rows.text(row, "title"),
        detail: Rows.text(row, "detail"),
      }));
  }

  /** Remove the history of something that was deleted for good, and of what was in it. */
  deleteOf(id: string): void {
    this.#db
      .prepare(
        `DELETE FROM activity
         WHERE (entity_id = :id AND kind <> 'member') OR task_id = :id OR project_id = :id`,
      )
      .run({ id });
  }

  /** Remove the history of projects and teams that nobody has any more. */
  deleteOrphaned(): void {
    this.#db.exec(
      `DELETE FROM activity WHERE project_id NOT IN (
         SELECT id FROM entities WHERE kind IN ('project', 'team') AND data IS NOT NULL
       )`,
    );
  }

  /** Count a task someone completed; null stands for one that is not known. */
  insertCompletion(
    userId: string,
    day: string,
    taskId: string | null,
    projectId: string | null,
  ): void {
    this.#db
      .prepare(
        "INSERT INTO completions (user_id, day, task_id, project_id) VALUES (?, ?, ?, ?)",
      )
      .run(userId, day, taskId, projectId);
  }

  /** Take back the last time a task was completed, whoever did it. */
  deleteLastCompletion(taskId: string): void {
    this.#db
      .prepare(
        `DELETE FROM completions WHERE seq =
           (SELECT MAX(seq) FROM completions WHERE task_id = ?)`,
      )
      .run(taskId);
  }

  /** How many tasks someone completed, by day and project. */
  completionTallies(userId: string): DayTally[] {
    return this.#db
      .prepare(
        `SELECT day, project_id, COUNT(*) AS count FROM completions
         WHERE user_id = ? GROUP BY day, project_id ORDER BY day`,
      )
      .all(userId)
      .map((row) => ({
        day: Rows.text(row, "day"),
        projectId: Rows.nullableText(row, "project_id"),
        count: Rows.integer(row, "count"),
      }));
  }

  /** Keep the count of completions of something deleted for good, but not what it was. */
  forgetCompletionsOf(id: string): void {
    this.#db
      .prepare("UPDATE completions SET task_id = NULL WHERE task_id = ?")
      .run(id);
    this.#db
      .prepare("UPDATE completions SET project_id = NULL WHERE project_id = ?")
      .run(id);
  }
}
