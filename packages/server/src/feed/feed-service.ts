/** @file The calendar feed: one secret link per account that other calendar apps can read. */

import { createHash, randomBytes } from "node:crypto";

import type { Clock } from "../shared/clock.js";
import type { SqliteStore } from "../store/index.js";
import type { WorkspaceService } from "../workspace/index.js";

import { writeCalendar } from "./ical.js";

/** Hash a link's secret for storage. */
function hash(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** Creates, revokes, and serves feed links. */
export class FeedService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;
  readonly #publicUrl: string | null;

  /**
   * Create the service.
   * @param store - Where links are kept, as hashes.
   * @param workspace - The users' tasks.
   * @param clock - The time source.
   * @param publicUrl - Where people reach this server, for links back; or null to leave them out.
   */
  constructor(
    store: SqliteStore,
    workspace: WorkspaceService,
    clock: Clock,
    publicUrl: string | null,
  ) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
    this.#publicUrl = publicUrl;
  }

  /** Whether a user has a working link. */
  active(userId: string): boolean {
    return this.#store.hasFeed(userId);
  }

  /** Make a user's link, replacing any earlier one; the secret cannot be read back later. */
  create(userId: string): string {
    const token = randomBytes(32).toString("base64url");
    this.#store.putFeed(userId, hash(token), this.#clock.now().toISOString());
    return token;
  }

  /** Stop a user's link from working. */
  remove(userId: string): void {
    this.#store.deleteFeed(userId);
  }

  /** The calendar behind a link, or null when the link is not valid. */
  read(token: string): string | null {
    const userId = this.#store.findFeedUser(hash(token));
    return userId === null
      ? null
      : writeCalendar(
          this.#workspace.state(userId),
          this.#clock.now(),
          this.#publicUrl,
        );
  }
}
