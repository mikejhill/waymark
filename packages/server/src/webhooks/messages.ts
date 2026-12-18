/** @file What webhooks say: the events, the topics people pick them by, and how a message is built and signed. */

import { createHmac } from "node:crypto";

import type { WorkspaceState } from "@waymark/sync";

import {
  commentView,
  projectView,
  sectionView,
  taskView,
} from "../api/index.js";
import type { ActivityDraft } from "../workspace/index.js";

/** What a webhook can be told about, each with the events it covers. */
export const TOPICS = {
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

/** One topic. */
type Topic = keyof typeof TOPICS;

/** True when the text names a topic. */
export function isTopic(text: string): text is Topic {
  return Object.hasOwn(TOPICS, text);
}

/** True when one of the topics covers an event. */
export function covers(topics: readonly string[], event: string): boolean {
  return topics.some(
    (topic) =>
      isTopic(topic) && (TOPICS[topic] as readonly string[]).includes(event),
  );
}

/** History events that programs need not tell apart, and the one they become. */
const SAME_AS: ReadonlyMap<ActivityDraft["event"], string> = new Map([
  ["commented", "added"],
  ["moved", "changed"],
  ["archived", "changed"],
  ["unarchived", "changed"],
] as const);

/** The event an entry of the history becomes. */
export function eventOf({ kind, event }: ActivityDraft): string {
  return `${kind}.${SAME_AS.get(event) ?? event}`;
}

/** A record with one field, or null when there is nothing to put in it. */
function field<T>(
  name: string,
  entity: T | undefined,
  view: (entity: T) => object,
): object | null {
  return entity === undefined ? null : { [name]: view(entity) };
}

/** The thing an entry is about, as the API sends it, or null when it is out of sight. */
function subjectOf(
  state: WorkspaceState,
  { kind, entityId }: ActivityDraft,
): object | null {
  switch (kind) {
    case "task":
      return field(kind, state.task.get(entityId), taskView);
    case "comment":
      return field(kind, state.comment.get(entityId), commentView);
    case "project":
      return field(kind, state.project.get(entityId), projectView);
    case "section":
      return field(kind, state.section.get(entityId), sectionView);
    case "member":
      return null;
  }
}

/** Who did something. */
export interface Actor {
  readonly id: string;
  readonly name: string;
}

/** What to say about an entry to a user, or null when they cannot see what it is about. */
export function dataFor(
  state: WorkspaceState,
  entry: ActivityDraft,
  actor: Actor,
): object | null {
  const visible =
    state.project.has(entry.projectId) || state.team.has(entry.projectId);
  const subject = visible ? subjectOf(state, entry) : null;
  return subject === null ? null : { actor, detail: entry.detail, ...subject };
}

/** The body of a message. */
export function bodyOf(type: string, timestamp: string, data: object): string {
  return JSON.stringify({ type, timestamp, data });
}

/** The headers that identify and sign a message, as the Standard Webhooks specification has them. */
export function signedHeaders(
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
