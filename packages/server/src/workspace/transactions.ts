/** @file Changes that are kept together or not at all, and who hears of them once they are. */

import { randomUUID } from "node:crypto";

import type { Notification } from "@waymark/core";
import { AccountSettings } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import type { ActivityDraft } from "./activity.ts";
import type { News } from "./news.ts";
import type { WorkspaceCopies } from "./workspace-copies.ts";

/** Told about a user's notifications as they appear, to deliver them outside the app. */
export type Deliver = (
  userId: string,
  notifications: readonly Notification[],
) => void;

/** Told what someone did, inside the transaction that keeps it. */
export type Watch = (
  actorId: string,
  entries: readonly ActivityDraft[],
) => void;

/** What transactions work with. */
export interface TransactionsDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly copies: WorkspaceCopies;
}

/** Runs work in a transaction, and tells people about it afterwards. */
export class Transactions {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #copies: WorkspaceCopies;
  /** News written in the open transaction, delivered once it is kept. */
  readonly #undelivered: (readonly [string, Notification])[] = [];
  /** What was recorded in the open transaction, for the watcher. */
  readonly #recorded: (readonly [string, readonly ActivityDraft[]])[] = [];
  #isOpen = false;
  #deliver: Deliver | null = null;
  #watch: Watch | null = null;

  constructor({ store, clock, copies }: TransactionsDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#copies = copies;
  }

  /** Choose who is told about news as it appears. */
  onNews(deliver: Deliver): void {
    this.#deliver = deliver;
  }

  /** Choose who is told what people do, once everyone's copies are up to date. */
  onActivity(watch: Watch): void {
    this.#watch = watch;
  }

  /**
   * Run `work` in a transaction; if it fails, nothing is kept, in storage or in memory. Inside
   * another one it is a part of that, so its failure must not be caught in between.
   */
  run<T>(work: () => T): T {
    if (this.#isOpen) {
      return work();
    }
    let result: T;
    this.#isOpen = true;
    try {
      result = this.#store.transaction(() => {
        const value = work();
        for (const [actorId, entries] of this.#recorded.splice(0)) {
          this.#watch?.(actorId, entries);
        }
        return value;
      });
    } catch (error: unknown) {
      this.#copies.invalidate();
      this.#undelivered.length = 0;
      this.#recorded.length = 0;
      throw error;
    } finally {
      this.#isOpen = false;
    }
    for (const [userId, notification] of this.#undelivered.splice(0)) {
      this.#deliver?.(userId, [notification]);
    }
    return result;
  }

  /** Tell a user what someone else did, unless they muted it. Call inside `atomically`. */
  tell(userId: string, actorId: string, news: readonly News[]): void {
    const state = this.#copies.state(userId);
    const muted = new AccountSettings(state).mutedNews();
    const at = this.#clock.now().toISOString();
    const notifications = news
      .filter(
        ({ event, taskId }) =>
          !muted.has(event) && (taskId === null || state.task.has(taskId)),
      )
      .map((item): Notification => ({
        ...item,
        id: randomUUID(),
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        actor: this.#store.users.find({ id: actorId })?.name ?? "",
        at,
        readAt: null,
        snoozedUntil: null,
      }));
    this.#copies.write(
      userId,
      notifications.map((entity) => ({
        kind: "notification",
        id: entity.id,
        entity,
      })),
    );
    this.#undelivered.push(
      ...notifications.map((entity) => [userId, entity] as const),
    );
  }

  /** Record what someone did in the history. Call inside `atomically`. */
  record(actorId: string, entries: readonly ActivityDraft[]): void {
    const actor = this.#store.users.find({ id: actorId })?.name ?? "";
    const at = this.#clock.now().toISOString();
    for (const entry of entries) {
      this.#store.activity.insert({ ...entry, at, actorId, actor });
    }
    this.#recorded.push([actorId, entries]);
  }
}
