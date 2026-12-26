/** @file Webhooks: tells other programs what happens, in order, and tries again when they do not answer. */

import { randomBytes, randomUUID } from "node:crypto";

import { NewsText, type Notification } from "@waymark/core";

import { taskView } from "../api/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore, WebhookRecord } from "../store/index.ts";
import type { ActivityDraft, WorkspaceService } from "../workspace/index.ts";
import {
  bodyOf,
  covers,
  dataFor,
  eventOf,
  isTopic,
  signedHeaders,
} from "./messages.ts";

const MAX_WEBHOOKS = 20;
const MAX_URL = 2000;
/** Messages that may wait for one webhook before it is turned off. */
const MAX_WAITING = 1000;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** How long to wait after each failed try in a row. After the last, the webhook is turned off. */
const RETRY_MS = [
  10 * SECOND,
  MINUTE,
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  6 * HOUR,
  12 * HOUR,
  24 * HOUR,
];

/** A message on its way out. */
export interface WebhookMessage {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** Whether the address may be on the server's own network. */
  readonly local: boolean;
}

/** Posts messages. */
export interface WebhookSender {
  /** Post a message; returns the HTTP status, or throws when there was no answer. */
  send(message: WebhookMessage): Promise<number>;
}

/** A webhook as its owner sees it, without the secret. */
export type WebhookInfo = Pick<
  WebhookRecord,
  "id" | "url" | "topics" | "createdAt" | "active" | "lastSentAt" | "lastError"
>;

/**
 * Check an address and write it in its usual form.
 * @throws HttpError when it is not a web address.
 */
function webAddress(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (
    url === null ||
    text.length > MAX_URL ||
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

/** Makes, lists, and feeds webhooks. */
export class WebhookService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #sender: WebhookSender;
  readonly #clock: Clock;
  /** Webhooks being sent to now, so that each gets one message at a time. */
  readonly #sending = new Map<string, Promise<void>>();

  constructor(
    store: SqliteStore,
    workspace: WorkspaceService,
    sender: WebhookSender,
    clock: Clock,
  ) {
    this.#store = store;
    this.#workspace = workspace;
    this.#sender = sender;
    this.#clock = clock;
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
    return this.#store
      .webhooks()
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
    const url = webAddress(address.trim());
    if (topics.length === 0 || !topics.every(isTopic)) {
      throw new HttpError(400, "badRequest", "Choose what to send");
    }
    if (this.#of(userId).length >= MAX_WEBHOOKS) {
      throw new HttpError(
        409,
        "conflict",
        "Remove a webhook you no longer use first",
      );
    }
    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    this.#store.insertWebhook({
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
    this.#store.deleteWebhook(this.#find(userId, id).id);
  }

  /** Turn a webhook that was turned off back on. */
  resume(userId: string, id: string): void {
    const { lastSentAt } = this.#find(userId, id);
    this.#store.setWebhookHealth(id, {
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
    const problem = await this.#post(this.#find(userId, id), {
      id: randomUUID(),
      body: bodyOf("test", this.#clock.now().toISOString(), {}),
    });
    if (problem !== null) {
      throw new HttpError(502, "unavailable", problem);
    }
  }

  /** Queue messages about what someone did. Call inside the transaction that keeps it. */
  happened(actorId: string, entries: readonly ActivityDraft[]): void {
    const webhooks = this.#store.webhooks().filter(({ active }) => active);
    if (webhooks.length === 0) {
      return;
    }
    const actor = {
      id: actorId,
      name: this.#store.findUser({ id: actorId })?.name ?? "",
    };
    for (const webhook of webhooks) {
      const state = this.#workspace.state(webhook.userId);
      for (const entry of entries) {
        const event = eventOf(entry);
        const data = covers(webhook.topics, event)
          ? dataFor(state, entry, actor)
          : null;
        if (data !== null) {
          this.#queue(webhook, event, data);
        }
      }
    }
    this.#soon();
  }

  /** Queue messages about a user's reminders that came due. */
  reminded(userId: string, notifications: readonly Notification[]): void {
    const { task } = this.#workspace.state(userId);
    const due = notifications.flatMap((notification) => {
      const about = task.get(notification.taskId ?? "");
      return NewsText.of(notification) === null && about !== undefined
        ? [{ at: notification.at, task: taskView(about) }]
        : [];
    });
    const webhooks = this.#of(userId).filter(
      ({ active, topics }) => active && covers(topics, "reminder.due"),
    );
    for (const webhook of webhooks) {
      for (const data of due) {
        this.#queue(webhook, "reminder.due", data);
      }
    }
    this.#soon();
  }

  /** Put a message in a webhook's line, unless the line is too long to ever catch up. */
  #queue(webhook: WebhookRecord, event: string, data: object): void {
    if (this.#store.countDeliveries(webhook.id) >= MAX_WAITING) {
      return;
    }
    this.#store.queueDelivery(webhook.id, {
      id: randomUUID(),
      body: bodyOf(event, this.#clock.now().toISOString(), data),
    });
  }

  /** Send once the current work, such as an open transaction, is done. */
  #soon(): void {
    setImmediate(() => {
      void this.flush();
    });
  }

  /** Send what is waiting and due; resolves when each webhook has caught up or failed. */
  async flush(): Promise<void> {
    const now = this.#clock.now().toISOString();
    const due = this.#store
      .webhooks()
      .filter(
        ({ active, nextAt }) => active && (nextAt === null || nextAt <= now),
      );
    await Promise.all(due.map(async ({ id }) => this.#drain(id)));
  }

  /** Send a webhook's line, joining a run that is already doing so. */
  #drain(id: string): Promise<void> {
    const running = this.#sending.get(id);
    if (running !== undefined) {
      return running;
    }
    const run = this.#sendAll(id).finally(() => {
      this.#sending.delete(id);
    });
    this.#sending.set(id, run);
    return run;
  }

  /** Send messages in order until none is left or one fails. */
  async #sendAll(id: string): Promise<void> {
    for (;;) {
      // Read again each time: it may have been removed while a message was on its way.
      const webhook = this.#store.webhooks().find((item) => item.id === id);
      const message = this.#store.nextDelivery(id);
      if (webhook?.active !== true || message === null) {
        return;
      }
      const problem = await this.#post(webhook, message);
      if (problem !== null) {
        this.#failed(webhook, problem);
        return;
      }
      this.#store.deleteDelivery(message.id);
      this.#store.setWebhookHealth(id, {
        active: true,
        failures: 0,
        nextAt: null,
        lastSentAt: this.#clock.now().toISOString(),
        lastError: null,
      });
    }
  }

  /** Wait before the next try, or turn the webhook off and forget what was waiting. */
  #failed(webhook: WebhookRecord, problem: string): void {
    const { id, failures, lastSentAt } = webhook;
    const wait = RETRY_MS[failures];
    this.#store.setWebhookHealth(id, {
      active: wait !== undefined,
      failures: failures + 1,
      nextAt:
        wait === undefined
          ? null
          : new Date(this.#clock.now().getTime() + wait).toISOString(),
      lastSentAt,
      lastError: problem,
    });
    if (wait === undefined) {
      this.#store.clearDeliveries(id);
    }
  }

  /** Post one message; returns what went wrong, or null. */
  async #post(
    { url, secret, userId }: WebhookRecord,
    { id, body }: { readonly id: string; readonly body: string },
  ): Promise<string | null> {
    try {
      const status = await this.#sender.send({
        url,
        body,
        headers: signedHeaders(id, body, secret, this.#clock.now()),
        // The owner runs the server, so only they may reach what it can reach.
        local: this.#store.findUser({ id: userId })?.owner === true,
      });
      return status >= 200 && status < 300
        ? null
        : `The address answered ${String(status)}`;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : "No answer";
    }
  }
}
