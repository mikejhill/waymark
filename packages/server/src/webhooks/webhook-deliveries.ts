/** @file Messages on their way to webhooks: kept in line, sent in order, and tried again. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore, WebhookRecord } from "../store/index.ts";
import { WebhookMessages } from "./messages.ts";
import type { WebhookSender } from "./webhook-sender.ts";

/** What webhook deliveries work with. */
export interface WebhookDeliveriesDependencies {
  readonly store: SqliteStore;
  readonly sender: WebhookSender;
  readonly clock: Clock;
}

/** Sends each webhook its messages, one at a time. */
export class WebhookDeliveries {
  /** Messages that may wait for one webhook before it is turned off. */
  static readonly #maxWaiting = 1000;
  static readonly #second = 1000;
  static readonly #minute = 60 * WebhookDeliveries.#second;
  static readonly #hour = 60 * WebhookDeliveries.#minute;
  /** How long to wait after each failed try in a row. After the last, the webhook is turned off. */
  static readonly #retryMs = [
    10 * WebhookDeliveries.#second,
    WebhookDeliveries.#minute,
    5 * WebhookDeliveries.#minute,
    30 * WebhookDeliveries.#minute,
    2 * WebhookDeliveries.#hour,
    6 * WebhookDeliveries.#hour,
    12 * WebhookDeliveries.#hour,
    24 * WebhookDeliveries.#hour,
  ];

  readonly #store: SqliteStore;
  readonly #sender: WebhookSender;
  readonly #clock: Clock;
  /** Webhooks being sent to now, so that each gets one message at a time. */
  readonly #sending = new Map<string, Promise<void>>();

  constructor({ store, sender, clock }: WebhookDeliveriesDependencies) {
    this.#store = store;
    this.#sender = sender;
    this.#clock = clock;
  }

  /** Put a message in a webhook's line, unless the line is too long to ever catch up. */
  queue(webhook: WebhookRecord, event: string, data: object): void {
    if (
      this.#store.webhooks.countWaiting(webhook.id) >=
      WebhookDeliveries.#maxWaiting
    ) {
      return;
    }
    this.#store.webhooks.queue(webhook.id, {
      id: randomUUID(),
      body: WebhookMessages.bodyOf(
        event,
        this.#clock.now().toISOString(),
        data,
      ),
    });
  }

  /** Send once the current work, such as an open transaction, is done. */
  soon(): void {
    setImmediate(() => {
      void this.flush();
    });
  }

  /** Send what is waiting and due; resolves when each webhook has caught up or failed. */
  async flush(): Promise<void> {
    const now = this.#clock.now().toISOString();
    const due = this.#store.webhooks
      .all()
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
      const webhook = this.#store.webhooks.all().find((item) => item.id === id);
      const message = this.#store.webhooks.next(id);
      if (webhook?.active !== true || message === null) {
        return;
      }
      const problem = await this.post(webhook, message);
      if (problem !== null) {
        this.#failed(webhook, problem);
        return;
      }
      this.#store.webhooks.deleteDelivery(message.id);
      this.#store.webhooks.setHealth(id, {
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
    const wait = WebhookDeliveries.#retryMs[failures];
    this.#store.webhooks.setHealth(id, {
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
      this.#store.webhooks.clear(id);
    }
  }

  /** Post one message; returns what went wrong, or null. */
  async post(
    { url, secret, userId }: WebhookRecord,
    { id, body }: { readonly id: string; readonly body: string },
  ): Promise<string | null> {
    try {
      const status = await this.#sender.send({
        url,
        body,
        headers: WebhookMessages.signedHeaders(
          id,
          body,
          secret,
          this.#clock.now(),
        ),
        // The owner runs the server, so only they may reach what it can reach.
        local: this.#store.users.find({ id: userId })?.owner === true,
      });
      return status >= 200 && status < 300
        ? null
        : `The address answered ${String(status)}`;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : "No answer";
    }
  }
}
