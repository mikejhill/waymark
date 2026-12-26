/** @file Test harness: an app over an in-memory store with a controllable clock. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Notification } from "@waymark/core";

import { ApiService } from "../src/api/index.ts";
import { ArchiveService } from "../src/archive/index.ts";
import { AuthService } from "../src/auth/index.ts";
import { BackupService } from "../src/backups/index.ts";
import { FeedService } from "../src/feed/index.ts";
import { FileService, MemoryBlobs } from "../src/files/index.ts";
import { HistoryService } from "../src/history/index.ts";
import { createApp } from "../src/http/index.ts";
import { ImapMailbox, InboundService } from "../src/inbound/index.ts";
import { MailService, type Mail, type MailSender } from "../src/mail/index.ts";
import { PeopleService } from "../src/people/index.ts";
import {
  PushService,
  type PushSender,
  type PushSubscription,
  type SendOutcome,
  type VapidKeys,
} from "../src/push/index.ts";
import { ReminderService } from "../src/reminders/index.ts";
import type { Clock } from "../src/shared/clock.ts";
import { Logger } from "../src/shared/logger.ts";
import { SharingService } from "../src/sharing/index.ts";
import { SqliteStore } from "../src/store/index.ts";
import { TokenService } from "../src/tokens/index.ts";
import {
  WebhookService,
  type WebhookMessage,
  type WebhookSender,
} from "../src/webhooks/index.ts";
import { WorkspaceService } from "../src/workspace/index.ts";

/** A clock tests can move. */
export class FakeClock implements Clock {
  #time: number;

  constructor(iso = "2026-12-17T09:00:00.000Z") {
    this.#time = Date.parse(iso);
  }

  /** The current fake instant. */
  now(): Date {
    return new Date(this.#time);
  }

  /** Move forward by milliseconds. */
  advance(ms: number): void {
    this.#time += ms;
  }
}

/** A webhook sender that records messages, with a switchable answer. */
class FakeWebhookSender implements WebhookSender {
  readonly sent: WebhookMessage[] = [];
  answer: number | Error = 200;

  /** Record a message. */
  send(message: WebhookMessage): Promise<number> {
    this.sent.push(message);
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
}

/** A push service that records messages, with a switchable outcome. */
class FakePushSender implements PushSender {
  readonly sent: { endpoint: string; message: string }[] = [];
  outcome: SendOutcome | Error = "sent";
  #keys = 0;

  /** Make numbered keys. */
  generateKeys(): VapidKeys {
    this.#keys++;
    return { publicKey: `public-${String(this.#keys)}`, privateKey: "private" };
  }

  /** Record the message. */
  send(subscription: PushSubscription, message: string): Promise<SendOutcome> {
    this.sent.push({ endpoint: subscription.endpoint, message });
    return this.outcome instanceof Error
      ? Promise.reject(this.outcome)
      : Promise.resolve(this.outcome);
  }
}

/** A mail server that records messages, with a switchable failure. */
class FakeMailSender implements MailSender {
  readonly sent: Mail[] = [];
  failure: Error | null = null;

  /** Record the message. */
  send(mail: Mail): Promise<void> {
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    this.sent.push(mail);
    return Promise.resolve();
  }
}

/** Everything a test needs. */
export interface Harness {
  readonly app: ReturnType<typeof createApp>;
  readonly store: SqliteStore;
  readonly auth: AuthService;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly api: ApiService;
  readonly reminders: ReminderService;
  readonly sharing: SharingService;
  readonly people: PeopleService;
  /** Notifications handed over for delivery. */
  readonly delivered: Notification[];
  /** Security alerts handed over for delivery. */
  readonly alerts: {
    userId: string;
    title: string;
    body: string;
    /** How many devices get it. */
    devices: number;
  }[];
  readonly pushSender: FakePushSender;
  readonly mailSender: FakeMailSender;
  readonly webhooks: WebhookService;
  readonly webhookSender: FakeWebhookSender;
  readonly inbound: InboundService;
  readonly clock: FakeClock;
  readonly logs: string[];
}

/** Build a fresh app. */
export function harness(
  webDir: string | null = null,
  imapUrl: string | null = null,
  publicUrl: string | null = null,
): Harness {
  const clock = new FakeClock();
  const store = new SqliteStore(":memory:");
  const workspace = new WorkspaceService(store, clock);
  const files = new FileService(store, new MemoryBlobs(), clock);
  const alerts: Harness["alerts"] = [];
  const mailSender = new FakeMailSender();
  const mail = new MailService(
    mailSender,
    workspace,
    clock,
    publicUrl,
    () => undefined,
  );
  const auth = new AuthService(store, clock, {
    recoveryMail: mail,
    onError: (error) => {
      throw error;
    },
    initialize: (userId) => {
      workspace.initialize(userId);
    },
    overHttps: false,
    sendAlert: (userId, alert, devices) => {
      alerts.push({ userId, ...alert, devices: devices.length });
    },
  });
  const webhookSender = new FakeWebhookSender();
  const webhooks = new WebhookService(store, workspace, webhookSender, clock);
  workspace.onActivity((actorId, entries) => {
    webhooks.happened(actorId, entries);
  });
  const delivered: Notification[] = [];
  const reminders = new ReminderService(
    store,
    workspace,
    clock,
    (userId, notifications) => {
      delivered.push(...notifications);
      webhooks.reminded(userId, notifications);
    },
  );
  const pushSender = new FakePushSender();
  const push = new PushService(store, pushSender, clock);
  const logs: string[] = [];
  const logger = new Logger({ write: (text: string) => logs.push(text) }, () =>
    clock.now(),
  );
  const sharing = new SharingService(store, workspace, clock);
  const people = new PeopleService(store, workspace, files, sharing, clock);
  const history = new HistoryService(store, workspace);
  const dir = mkdtempSync(path.join(tmpdir(), "waymark-test-"));
  const api = new ApiService(store, workspace, clock);
  const inbound = new InboundService(
    { store, workspace, api, files },
    clock,
    imapUrl === null
      ? null
      : {
          mailbox: new ImapMailbox(imapUrl),
          pattern: "tasks+*@example.com",
        },
    (message) => logs.push(message),
  );
  const app = createApp({
    history,
    api,
    inbound,
    tokens: new TokenService(store, clock),
    webhooks,
    archive: new ArchiveService(store, workspace, files, history, clock),
    backups: new BackupService(
      store,
      { filesDir: path.join(dir, "files"), dir, keep: 2 },
      clock,
      () => undefined,
    ),
    auth,
    workspace,
    files,
    push,
    mail,
    feed: new FeedService(store, workspace, clock, null),
    people,
    sharing,
    logger,
    webDir,
    secureCookies: false,
    strictTransport: false,
    behindProxy: true,
    version: "test",
  });
  return {
    app,
    store,
    auth,
    workspace,
    files,
    api,
    reminders,
    sharing,
    people,
    delivered,
    alerts,
    pushSender,
    mailSender,
    webhooks,
    webhookSender,
    inbound,
    clock,
    logs,
  };
}

/** Send a JSON request with the client header and an optional cookie. */
export async function send(
  h: Harness,
  method: string,
  url: string,
  body?: unknown,
  cookie?: string,
  more: Readonly<Record<string, string>> = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-waymark-client": "test",
    ...more,
  };
  if (cookie !== undefined) {
    headers["cookie"] = cookie;
  }
  return h.app.request(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Read the session cookie a response set. */
export function sessionCookie(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

/** Set up the owner and return the session cookie. */
export async function signedIn(h: Harness): Promise<string> {
  const response = await send(h, "POST", "/api/setup", {
    name: "Mika",
    password: "correct horse battery",
  });
  return sessionCookie(response);
}
