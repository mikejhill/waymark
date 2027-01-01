/** @file What webhooks say: the events, the topics people pick them by, and how a message is built and signed. */

import { createHmac } from "node:crypto";

import type { WorkspaceState } from "@waymark/sync";

import { ApiViews } from "../api/index.ts";
import type { ActivityDraft } from "../workspace/index.ts";

/** One topic. */
type Topic = keyof typeof WebhookTopics.topics;

/** What webhooks can be told about. */
export class WebhookTopics {
  /** What a webhook can be told about, each with the events it covers. */
  static readonly topics = {
    added: ["task.added"],
    changed: ["task.changed"],
    completed: ["task.completed", "task.reopened"],
    deleted: ["task.deleted", "task.restored"],
    comments: [
      "comment.added",
      "comment.changed",
      "comment.deleted",
      "comment.restored",
    ],
    projects: [
      "project.added",
      "project.changed",
      "project.deleted",
      "project.restored",
      "section.added",
      "section.changed",
      "section.deleted",
      "section.restored",
    ],
    reminders: ["reminder.due"],
  } as const;
  /** History events that programs need not tell apart, and the one they become. */
  static readonly #sameAs: ReadonlyMap<ActivityDraft["event"], string> =
    new Map([
      ["commented", "added"],
      ["moved", "changed"],
      ["archived", "changed"],
      ["unarchived", "changed"],
    ] as const);

  /** True when the text names a topic. */
  static isTopic(text: string): text is Topic {
    return Object.hasOwn(WebhookTopics.topics, text);
  }

  /** True when one of the topics covers an event. */
  static covers(topics: readonly string[], event: string): boolean {
    return topics.some(
      (topic) =>
        WebhookTopics.isTopic(topic) &&
        (WebhookTopics.topics[topic] as readonly string[]).includes(event),
    );
  }

  /** The event an entry of the history becomes. */
  static eventOf({ kind, event }: ActivityDraft): string {
    return `${kind}.${WebhookTopics.#sameAs.get(event) ?? event}`;
  }
}

/** Who did something. */
export interface Actor {
  readonly id: string;
  readonly name: string;
}

/** Writes and signs what webhooks are sent. */
export class WebhookMessages {
  /** What to say about an entry to a user, who is called `ownName`, or null when they cannot see what it is about. */
  static dataFor(
    state: WorkspaceState,
    entry: ActivityDraft,
    actor: Actor,
    ownName: string | null,
  ): object | null {
    const visible =
      state.project.has(entry.projectId) || state.team.has(entry.projectId);
    const subject = visible
      ? WebhookMessages.#subjectOf(state, entry, ownName)
      : null;
    return subject === null
      ? null
      : { actor, detail: entry.detail, ...subject };
  }

  /** The body of a message. */
  static bodyOf(type: string, timestamp: string, data: object): string {
    return JSON.stringify({ type, timestamp, data });
  }

  /** The headers that identify and sign a message, as the Standard Webhooks specification has them. */
  static signedHeaders(
    id: string,
    body: string,
    secret: string,
    now: Date,
  ): Record<string, string> {
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const key = Buffer.from(secret.slice("whsec_".length), "base64");
    const signature = createHmac("sha256", key)
      .update(`${id}.${timestamp}.${body}`)
      .digest("base64");
    return {
      "content-type": "application/json",
      "user-agent": "Waymark",
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    };
  }

  /** A record with one field, or null when there is nothing to put in it. */
  static #field<T>(
    name: string,
    entity: T | undefined,
    view: (entity: T) => object,
  ): object | null {
    return entity === undefined ? null : { [name]: view(entity) };
  }

  /** The thing an entry is about, as the API sends it, or null when it is out of sight. */
  static #subjectOf(
    state: WorkspaceState,
    { kind, entityId }: ActivityDraft,
    ownName: string | null,
  ): object | null {
    const views = new ApiViews(state, ownName);
    switch (kind) {
      case "task":
        return WebhookMessages.#field(kind, state.task.get(entityId), (task) =>
          views.task(task),
        );
      case "comment":
        return WebhookMessages.#field(
          kind,
          state.comment.get(entityId),
          (comment) => views.comment(comment),
        );
      case "project":
        return WebhookMessages.#field(
          kind,
          state.project.get(entityId),
          (project) => views.project(project),
        );
      case "section":
        return WebhookMessages.#field(
          kind,
          state.section.get(entityId),
          (section) => ApiViews.section(section),
        );
      case "member":
        return null;
    }
  }
}
