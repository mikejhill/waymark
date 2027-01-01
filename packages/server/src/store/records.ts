/** @file What the store keeps: one type for each kind of record. */

import type { HistoryMark } from "@waymark/core";
/** A stored user. */
export interface UserRecord {
  readonly id: string;
  readonly name: string;
  readonly passwordHash: string;
  readonly createdAt: string;
  readonly rev: number;
  /** True for the account that set the server up. */
  readonly owner: boolean;
  /** True for someone who was added ahead of time and has not come in yet. */
  readonly waiting?: boolean;
}

/** An invite that can be used. */
export interface InviteRecord {
  /** Whose account it opens, or null when it makes a new one. */
  readonly userId: string | null;
}

/** A stored session: one device that is signed in. The token is stored only as a hash. */
export interface SessionRecord {
  readonly id: string;
  /** The hash of the token in the cookie, which a change of the password replaces. */
  readonly tokenHash: string;
  readonly userId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly lastSeenAt: string;
  /** When the password was last given in it; empty when that was before this was kept. */
  readonly confirmedAt: string;
  /** Where it began; empty for one from before this was kept. */
  readonly firstAddress: string;
  /** Where it was last used from; empty until it is used after an update from before 1.7. */
  readonly address: string;
  /** The browser and system, in words. */
  readonly device: string;
}

/** Something that happened to an account's security; the auth feature has the names. */
export interface SecurityEventRecord {
  readonly at: string;
  readonly event: string;
  readonly address: string;
  readonly device: string;
}

/** A stored API token, without its secret. */
export interface TokenRecord {
  readonly id: string;
  readonly name: string;
  /** What it may do; the tokens feature has the names. */
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  /** When it stops working, or null when it goes on. */
  readonly expiresAt: string | null;
}

/** A link that sets a new password. */
export interface PasswordResetRecord {
  readonly userId: string;
  /** Whether the person asked for it, rather than the server's owner. */
  readonly byEmail: boolean;
  /** Whether using it also turns two-step sign-in off. */
  readonly endsTwoStep: boolean;
  readonly createdAt: string;
  readonly expiresAt: string;
}

/** A stored webhook. */
export interface WebhookRecord {
  readonly id: string;
  readonly userId: string;
  readonly url: string;
  /** Signs each message, so unlike other secrets it is kept as it is. */
  readonly secret: string;
  readonly topics: readonly string[];
  readonly createdAt: string;
  /** False once too many messages in a row could not be delivered. */
  readonly active: boolean;
  /** Failed tries since the last message that arrived. */
  readonly failures: number;
  /** No tries before this time, or null to try at once. */
  readonly nextAt: string | null;
  readonly lastSentAt: string | null;
  readonly lastError: string | null;
}

/** A message waiting to go to a webhook. */
export interface DeliveryRecord {
  readonly id: string;
  readonly body: string;
}

/** A stored address that turns email into tasks. */
export interface MailAddressRecord {
  /** The part of the address nobody can guess. */
  readonly secret: string;
  readonly userId: string;
  /** Where tasks go, or null for the Inbox. */
  readonly projectId: string | null;
}

/** A stored entity row; `data` is null for a purged entity's tombstone. */
export interface EntityRow {
  readonly kind: string;
  readonly id: string;
  readonly rev: number;
  readonly data: string | null;
}

/** A stored file's details; its bytes live beside the database. */
export interface FileRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly createdAt: string;
}

/** A stored device that gets push notifications. */
export interface PushRecord {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** A user's authenticator app. */
export interface TwoStepRecord {
  readonly secret: string;
  /** False until a code showed that the app works. */
  readonly enabled: boolean;
  /** The time step of the last code that was used, so that none works twice. */
  readonly lastStep: number;
}

/** A device that push notifications can go to. */
export interface SubscriptionRecord extends PushRecord {
  /** Null when it was subscribed before sessions were remembered with it. */
  readonly sessionId: string | null;
  /** Whether the session it belongs to goes on. */
  readonly signedIn: boolean;
}

/** A stored history entry; its event and kind are text the history service wrote. */
export interface ActivityRow {
  readonly seq: number;
  readonly at: string;
  readonly actorId: string;
  readonly actor: string;
  readonly event: string;
  readonly kind: string;
  readonly entityId: string;
  readonly projectId: string;
  readonly taskId: string | null;
  readonly title: string;
  readonly detail: string;
}

/** Which history entries to read; null leaves a condition out. */
export interface ActivityQuery {
  /** The projects and teams the reader has. */
  readonly projectIds: readonly string[];
  readonly taskId: string | null;
  readonly actorId: string | null;
  readonly event: string | null;
  /** Only entries older than this one. */
  readonly before: HistoryMark | null;
  readonly limit: number;
}

/** A previously applied command's outcome, for idempotent retries. */
export interface CommandRecord {
  readonly rev: number;
  readonly error: string | null;
}

/** The language model provider of an account. */
export interface AssistRecord {
  /** The API key, encrypted. */
  readonly sealedKey: string;
  /** Its last characters, to know it by. */
  readonly keyEnd: string;
  /** What it is used for and how, as JSON. */
  readonly choices: string;
}

/** What a task means, as numbers. */
export interface MeaningRecord {
  readonly taskId: string;
  /** Of what the numbers were made from. */
  readonly hash: string;
  readonly vector: Float32Array;
}
