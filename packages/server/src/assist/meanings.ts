/** @file Finds tasks by what they mean. */

import { createHash } from "node:crypto";

import type { Task } from "@waymark/core";

import type { MeaningRecord, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** Turns texts into numbers, and what those numbers depend on. */
export interface Embedder {
  /** The provider and model, as numbers of different ones cannot be compared. */
  readonly name: string;
  /** Tells apart who asks with other settings, so that nobody waits for answers to the old ones. */
  readonly settings: string;
  /** Rejects once the account's settings are no longer those it was made with. */
  readonly embed: (
    texts: readonly string[],
  ) => Promise<readonly Float32Array[]>;
}

/** What `Meanings` works with. */
interface MeaningsDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
}

/** Keeps the meaning of each open task, made when a search first needs it, and compares them. */
export class Meanings {
  static readonly #batch = 200;
  /** Longer descriptions say little more about what a task is. */
  static readonly #maxText = 1000;
  static readonly #most = 8;
  /** Below this, two texts have nothing to do with each other, whatever the model. */
  static readonly #least = 0.2;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  /** The accounts whose tasks are being read now, each with the settings they are read with. */
  readonly #running = new Map<string, Promise<void>>();

  constructor({ store, workspace }: MeaningsDependencies) {
    this.#store = store;
    this.#workspace = workspace;
  }

  /** Bring the meanings of an account's tasks up to date; whoever asks meanwhile waits for the same. */
  async update(userId: string, embedder: Embedder): Promise<void> {
    const key = `${userId}\n${embedder.settings}`;
    const running =
      this.#running.get(key) ??
      this.#updateNow(userId, embedder).finally(() => {
        this.#running.delete(key);
      });
    this.#running.set(key, running);
    return running;
  }

  /** The ids of the tasks closest to a text, the closest first. */
  async near(
    userId: string,
    text: string,
    embedder: Embedder,
  ): Promise<string[]> {
    const [asked] = await embedder.embed([text]);
    const open = this.#textsOf(userId, embedder);
    const scored = this.#store.meanings
      .of(userId)
      // Numbers of another model, or of what a task said before, say nothing about it now.
      .filter(({ taskId, hash }) => open.get(taskId)?.hash === hash)
      .map(({ taskId, vector }) => ({
        taskId,
        score: asked === undefined ? 0 : Meanings.#likeness(asked, vector),
      }))
      .toSorted((a, b) => b.score - a.score);
    const least = Meanings.#leastOf(scored.map(({ score }) => score));
    return scored
      .filter(({ score }) => score >= least)
      .slice(0, Meanings.#most)
      .map(({ taskId }) => taskId);
  }

  /** How alike two texts are, from their numbers: 1 is the same. */
  static #likeness(a: Float32Array, b: Float32Array): number {
    if (a.length !== b.length) {
      return 0;
    }
    let dot = 0;
    let lengthA = 0;
    let lengthB = 0;
    for (const [index, value] of a.entries()) {
      const other = b[index] ?? 0;
      dot += value * other;
      lengthA += value * value;
      lengthB += other * other;
    }
    return dot === 0 ? 0 : dot / Math.sqrt(lengthA * lengthB);
  }

  /** How alike a task must be to count: models differ, so it is measured against the best and the rest. */
  static #leastOf(scores: readonly number[]): number {
    const best = scores[0] ?? 0;
    const mean = scores.reduce((sum, each) => sum + each, 0) / scores.length;
    return Math.max(Meanings.#least, best * 0.75, (best + mean) / 2);
  }

  /** What each open task says, with a hash of it; not those in projects that are put away. */
  #textsOf(
    userId: string,
    { name }: Embedder,
  ): Map<string, { readonly text: string; readonly hash: string }> {
    const state = this.#workspace.state(userId);
    const isOpen = (task: Task): boolean => {
      const project = state.project.get(task.projectId);
      return (
        task.deletedAt === null &&
        task.completedAt === null &&
        project?.deletedAt === null &&
        project.archivedAt === null
      );
    };
    return new Map(
      [...state.task.values()].filter(isOpen).map((task) => {
        const text = [
          task.title,
          task.description,
          state.project.get(task.projectId)?.name ?? "",
        ]
          .join("\n")
          .trim()
          .slice(0, Meanings.#maxText);
        const hash = createHash("sha256")
          .update(`${name}\n${text}`)
          .digest("base64url");
        return [task.id, { text, hash }];
      }),
    );
  }

  /** Read the tasks that are new or say something else, and forget those that are gone. */
  async #updateNow(userId: string, embedder: Embedder): Promise<void> {
    const texts = this.#textsOf(userId, embedder);
    const known = new Map(
      this.#store.meanings.of(userId).map(({ taskId, hash }) => [taskId, hash]),
    );
    for (const taskId of known.keys()) {
      if (!texts.has(taskId)) {
        this.#store.meanings.delete(userId, taskId);
      }
    }
    const missing = [...texts]
      .filter(([taskId, { hash }]) => known.get(taskId) !== hash)
      .map(([taskId, each]) => ({ taskId, ...each }));
    for (let at = 0; at < missing.length; at += Meanings.#batch) {
      const part = missing.slice(at, at + Meanings.#batch);
      const vectors = await embedder.embed(part.map(({ text }) => text));
      this.#keep(
        userId,
        part.flatMap(({ taskId, hash }, index) => {
          const vector = vectors[index];
          return vector === undefined ? [] : [{ taskId, hash, vector }];
        }),
      );
    }
  }

  /** Keep some meanings. */
  #keep(userId: string, records: readonly MeaningRecord[]): void {
    this.#store.transaction(() => {
      for (const record of records) {
        this.#store.meanings.put(userId, record);
      }
    });
  }
}
