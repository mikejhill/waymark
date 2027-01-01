/** @file Webhooks: tells other programs what happens, in order, and tries again when they do not answer. */

import { randomBytes, randomUUID } from "node:crypto";

import { NewsText, type Notification } from "@waymark/core";

import { ApiViews } from "../api/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore, WebhookRecord } from "../store/index.ts";
import type { ActivityDraft, WorkspaceService } from "../workspace/index.ts";
import { WebhookMessages, WebhookTopics } from "./messages.ts";
import { WebhookDeliveries } from "./webhook-deliveries.ts";
import type { WebhookSender } from "./webhook-sender.ts";

/** A webhook as its owner sees it, without the secret. */
export type WebhookInfo = Pick<
  WebhookRecord,
  "id" | "url" | "topics" | "createdAt" | "active" | "lastSentAt" | "lastError"
>;

/** What `WebhookService` works with. */
export interface WebhookServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly sender: WebhookSender;
  readonly clock: Clock;
}

/** Makes, lists, and feeds webhooks. */
export class WebhookService {
  static readonly #maxWebhooks = 20;
  static readonly #maxUrl = 2000;

  /** The messages on their way. */
  readonly deliveries: WebhookDeliveries;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor({ store, workspace, sender, clock }: WebhookServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
    this.deliveries = new WebhookDeliveries({ store, sender, clock });
  }

  /** A user's webhooks, oldest first. */
  list(userId: string): WebhookInfo[] {
    return this.#of(userId).map(
      ({ id, url, topics, createdAt, active, lastSentAt, lastError }) => ({
        id,
        url,
        topics,
        createdAt,
        active,
        lastSentAt,
        lastError,
      }),
    );
  }

  /** A user's webhooks with everything stored about them. */
  #of(userId: string): WebhookRecord[] {
    return this.#store.webhooks
      .all()
      .filter((webhook) => webhook.userId === userId);
  }

  /** One of a user's webhooks. */
  #find(userId: string, id: string): WebhookRecord {
    const webhook = this.#of(userId).find((item) => item.id === id);
    if (webhook === undefined) {
      throw new HttpError(404, "notFound", "No such webhook");
    }
    return webhook;
  }

  /**
   * Make a webhook; returns the secret that signs its messages.
   * @throws HttpError when the address or topics cannot be used, or there are too many.
   */
  create(userId: string, address: string, topics: readonly string[]): string {
    const url = WebhookService.#webAddress(address.trim());
    if (
      topics.length === 0 ||
      !topics.every((text) => WebhookTopics.isTopic(text))
    ) {
      throw new HttpError(400, "badRequest", "Choose what to send");
    }
    if (this.#of(userId).length >= WebhookService.#maxWebhooks) {
      throw new HttpError(
        409,
        "conflict",
        "Remove a webhook you no longer use first",
      );
    }
    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    this.#store.webhooks.insert({
      id: randomUUID(),
      userId,
      url,
      secret,
      topics: [...new Set(topics)],
      createdAt: this.#clock.now().toISOString(),
    });
    return secret;
  }

  /** Remove a webhook and what was waiting for it. */
  remove(userId: string, id: string): void {
    this.#store.webhooks.delete(this.#find(userId, id).id);
  }

  /** Turn a webhook that was turned off back on. */
  resume(userId: string, id: string): void {
    const { lastSentAt } = this.#find(userId, id);
    this.#store.webhooks.setHealth(id, {
      active: true,
      failures: 0,
      nextAt: null,
      lastSentAt,
      lastError: null,
    });
  }

  /**
   * Post a test message at once, ahead of any that wait.
   * @throws HttpError saying why it did not arrive.
   */
  async test(userId: string, id: string): Promise<void> {
    const problem = await this.deliveries.post(this.#find(userId, id), {
      id: randomUUID(),
      body: WebhookMessages.bodyOf("test", this.#clock.now().toISOString(), {}),
    });
    if (problem !== null) {
      throw new HttpError(502, "unavailable", problem);
    }
  }

  /** What a user is called. */
  #nameOf(userId: string): string | null {
    return this.#store.users.find({ id: userId })?.name ?? null;
  }

  /** Queue messages about what someone did. Call inside the transaction that keeps it. */
  happened(actorId: string, entries: readonly ActivityDraft[]): void {
    const webhooks = this.#store.webhooks.all().filter(({ active }) => active);
    if (webhooks.length === 0) {
      return;
    }
    const actor = {
      id: actorId,
      name: this.#nameOf(actorId) ?? "",
    };
    for (const webhook of webhooks) {
      const state = this.#workspace.state(webhook.userId);
      const ownName = this.#nameOf(webhook.userId);
      for (const entry of entries) {
        const event = WebhookTopics.eventOf(entry);
        const data = WebhookTopics.covers(webhook.topics, event)
          ? WebhookMessages.dataFor(state, entry, actor, ownName)
          : null;
        if (data !== null) {
          this.deliveries.queue(webhook, event, data);
        }
      }
    }
    this.deliveries.soon();
  }

  /** Queue messages about a user's reminders that came due. */
  reminded(userId: string, notifications: readonly Notification[]): void {
    const state = this.#workspace.state(userId);
    const views = new ApiViews(state);
    const due = notifications.flatMap((notification) => {
      const about = state.task.get(notification.taskId ?? "");
      return NewsText.of(notification) === null && about !== undefined
        ? [{ at: notification.at, task: views.task(about) }]
        : [];
    });
    const webhooks = this.#of(userId).filter(
      ({ active, topics }) =>
        active && WebhookTopics.covers(topics, "reminder.due"),
    );
    for (const webhook of webhooks) {
      for (const data of due) {
        this.deliveries.queue(webhook, "reminder.due", data);
      }
    }
    this.deliveries.soon();
  }

  /**
   * Check an address and write it in its usual form.
   * @throws HttpError when it is not a web address.
   */
  static #webAddress(text: string): string {
    const url = URL.canParse(text) ? new URL(text) : null;
    if (
      url === null ||
      text.length > WebhookService.#maxUrl ||
      (url.protocol !== "https:" && url.protocol !== "http:")
    ) {
      throw new HttpError(
        400,
        "badRequest",
        "Use a web address, such as https://example.com/hook",
      );
    }
    return url.href;
  }
}
