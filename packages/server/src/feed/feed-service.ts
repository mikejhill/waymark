/** @file The calendar feed: one secret link per account that other calendar apps can read. */

import type { Clock } from "../shared/clock.ts";
import { Secrets } from "../shared/secret.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { CalendarWriter } from "./ical.ts";

/** What `FeedService` works with. */
export interface FeedServiceDependencies {
  /** Where links are kept, as hashes. */
  readonly store: SqliteStore;
  /** The users' tasks. */
  readonly workspace: WorkspaceService;
  /** The time source. */
  readonly clock: Clock;
  /** Where people reach this server, for links back; or null to leave them out. */
  readonly publicUrl: string | null;
}

/** Creates, revokes, and serves feed links. */
export class FeedService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;
  readonly #publicUrl: string | null;

  constructor({ store, workspace, clock, publicUrl }: FeedServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
    this.#publicUrl = publicUrl;
  }

  /** Whether a user has a working link. */
  active(userId: string): boolean {
    return this.#store.feeds.has(userId);
  }

  /** Make a user's link, replacing any earlier one; the secret cannot be read back later. */
  create(userId: string): string {
    const token = Secrets.create();
    this.#store.feeds.put(
      userId,
      Secrets.hash(token),
      this.#clock.now().toISOString(),
    );
    return token;
  }

  /** Stop a user's link from working. */
  remove(userId: string): void {
    this.#store.feeds.delete(userId);
  }

  /** The calendar behind a link, or null when the link is not valid. */
  read(token: string): string | null {
    const userId = this.#store.feeds.findUser(Secrets.hash(token));
    return userId === null
      ? null
      : new CalendarWriter({
          state: this.#workspace.state(userId),
          now: this.#clock.now(),
          publicUrl: this.#publicUrl,
        }).write();
  }
}
