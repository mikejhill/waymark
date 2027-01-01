/** @file Test harness: an app over an in-memory store with a controllable clock. */

import { mkdtempSync } from "node:fs";
import type { AddressInfo, Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Notification } from "@waymark/core";

import { ApiService } from "../src/api/index.ts";
import { ArchiveService } from "../src/archive/index.ts";
import {
  AssistService,
  SecretBox,
  type Models,
  type Provider,
  type Recording,
} from "../src/assist/index.ts";
import { AuthService } from "../src/auth/index.ts";
import { BackupService } from "../src/backups/index.ts";
import { FeedService } from "../src/feed/index.ts";
import { FileService, MemoryBlobs } from "../src/files/index.ts";
import { HistoryService } from "../src/history/index.ts";
import { WaymarkApp, type App } from "../src/http/index.ts";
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
import { PhoneReminders, ReminderService } from "../src/reminders/index.ts";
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

/** Choices that look random and are the same every time. */
export class Dice {
  #seed: number;

  constructor(seed: number) {
    this.#seed = seed;
  }

  /** One of a few things. */
  pick<T>(items: readonly T[]): T {
    this.#seed = (this.#seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    const item = items[Math.floor((this.#seed / 2_147_483_648) * items.length)];
    if (item === undefined) {
      throw new Error("There is nothing to pick from");
    }
    return item;
  }
}

/** Ids for what a test makes. */
export class Ids {
  static #last = 0;

  /** An id nothing else has. */
  static next(): string {
    return `x${String(++Ids.#last)}`;
  }
}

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

/** Models that answer from what a test gives them, and note what they were asked. */
class FakeModels implements Models {
  readonly asked: { model: string; key: string; text: string }[] = [];
  /** What was said, as written down. */
  heard = "";
  /** What the model writes, or how it fails. */
  written: unknown = { tasks: [] };
  /** The words that say what a text is about, each a direction of its own. */
  topics: readonly (readonly string[])[] = [];
  /** What happens while it reads texts. */
  meanwhile: () => Promise<unknown> = async () => Promise.resolve();

  /** Write down what was said. */
  transcribe(
    { key }: Provider,
    model: string,
    { type }: Recording,
    hint: string,
  ): Promise<string> {
    this.asked.push({ model, key, text: `${type} ${hint}` });
    return Promise.resolve(this.heard);
  }

  /** Write what the test says. */
  write(
    { key }: Provider,
    { model, text }: Parameters<Models["write"]>[1],
  ): Promise<string> {
    this.asked.push({ model, key, text });
    return this.written instanceof Error
      ? Promise.reject(this.written)
      : Promise.resolve(JSON.stringify(this.written));
  }

  /** Point each text the way of the topics it has words of. */
  async embed(
    { key }: Provider,
    model: string,
    texts: readonly string[],
  ): Promise<readonly Float32Array[]> {
    this.asked.push({ model, key, text: texts.join("|") });
    await this.meanwhile();
    return texts.map((text) =>
      Float32Array.from([
        0.1,
        ...this.topics.map((words) =>
          words.some((word) => text.toLowerCase().includes(word)) ? 1 : 0,
        ),
      ]),
    );
  }
}

/** What a test's server is set up with. */
interface HarnessOptions {
  readonly webDir?: string;
  readonly imapUrl?: string;
  readonly publicUrl?: string;
  readonly homeAssistantProxy?: string;
  readonly secureCookies?: boolean;
}

/** What a request carries besides its body. */
interface Sending {
  readonly cookie?: string | undefined;
  readonly headers?: Readonly<Record<string, string>>;
}

/** A server over an in-memory store, with everything outside it replaced. */
export class Harness {
  readonly app: App;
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
  readonly models: FakeModels;
  readonly webhooks: WebhookService;
  readonly webhookSender: FakeWebhookSender;
  readonly inbound: InboundService;
  readonly clock: FakeClock;
  readonly logs: string[];

  private constructor({
    webDir,
    imapUrl,
    publicUrl,
    homeAssistantProxy,
    secureCookies,
  }: HarnessOptions) {
    this.clock = new FakeClock();
    this.store = new SqliteStore(":memory:");
    this.workspace = new WorkspaceService(this.store, this.clock);
    this.files = new FileService({
      store: this.store,
      blobs: new MemoryBlobs(),
      clock: this.clock,
    });
    this.alerts = [];
    this.mailSender = new FakeMailSender();
    const mail = new MailService({
      sender: this.mailSender,
      workspace: this.workspace,
      clock: this.clock,
      publicUrl: publicUrl ?? null,
      onError: () => undefined,
    });
    this.auth = new AuthService({
      store: this.store,
      clock: this.clock,
      options: {
        recoveryMail: mail,
        onError: (error) => {
          throw error;
        },
        initialize: (userId) => {
          this.workspace.initialize(userId);
        },
        overHttps: false,
        sendAlert: (userId, alert, devices) => {
          this.alerts.push({ userId, ...alert, devices: devices.length });
        },
      },
    });
    this.webhookSender = new FakeWebhookSender();
    this.webhooks = new WebhookService({
      store: this.store,
      workspace: this.workspace,
      sender: this.webhookSender,
      clock: this.clock,
    });
    this.workspace.transactions.onActivity((actorId, entries) => {
      this.webhooks.happened(actorId, entries);
    });
    this.delivered = [];
    this.reminders = new ReminderService({
      store: this.store,
      workspace: this.workspace,
      clock: this.clock,
      deliver: (userId, notifications) => {
        this.delivered.push(...notifications);
        this.webhooks.reminded(userId, notifications);
      },
    });
    this.pushSender = new FakePushSender();
    const push = new PushService({
      store: this.store,
      sender: this.pushSender,
      clock: this.clock,
    });
    this.logs = [];
    const logger = new Logger(
      { write: (text: string) => this.logs.push(text) },
      () => this.clock.now(),
    );
    this.sharing = new SharingService({
      store: this.store,
      workspace: this.workspace,
      clock: this.clock,
    });
    this.people = new PeopleService({
      store: this.store,
      workspace: this.workspace,
      files: this.files,
      sharing: this.sharing,
      clock: this.clock,
    });
    const history = new HistoryService(this.store, this.workspace);
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-test-"));
    this.api = new ApiService({
      store: this.store,
      workspace: this.workspace,
      files: this.files,
      clock: this.clock,
    });
    this.inbound = new InboundService({
      store: this.store,
      workspace: this.workspace,
      api: this.api,
      files: this.files,
      clock: this.clock,
      mail:
        imapUrl === undefined
          ? null
          : {
              mailbox: new ImapMailbox({ url: imapUrl, allowPlain: true }),
              pattern: "tasks+*@example.com",
            },
      onError: (message) => this.logs.push(message),
    });
    this.models = new FakeModels();
    this.app = WaymarkApp.create({
      assist: new AssistService({
        store: this.store,
        workspace: this.workspace,
        models: this.models,
        secrets: new SecretBox(dir),
      }),
      history,
      api: this.api,
      inbound: this.inbound,
      tokens: new TokenService(this.store, this.clock),
      webhooks: this.webhooks,
      archive: new ArchiveService({
        store: this.store,
        workspace: this.workspace,
        files: this.files,
        history,
        clock: this.clock,
      }),
      backups: new BackupService({
        store: this.store,
        options: { filesDir: path.join(dir, "files"), dir, keep: 2 },
        clock: this.clock,
        onMissing: () => undefined,
      }),
      auth: this.auth,
      workspace: this.workspace,
      files: this.files,
      push,
      mail,
      phoneReminders: new PhoneReminders(
        this.workspace,
        this.reminders,
        this.clock,
      ),
      feed: new FeedService({
        store: this.store,
        workspace: this.workspace,
        clock: this.clock,
        publicUrl: null,
      }),
      people: this.people,
      sharing: this.sharing,
      logger,
      webDir: webDir ?? null,
      secureCookies: secureCookies ?? false,
      strictTransport: false,
      behindProxy: true,
      homeAssistantProxy: homeAssistantProxy ?? null,
      apiCertificate: () => ({ fingerprint: null, names: [] }),
      version: "test",
    });
  }

  /** Start a fresh server. */
  static open(options: HarnessOptions = {}): Harness {
    return new Harness(options);
  }

  /** Read the session cookie a response set. */
  static cookieOf(response: Response): string {
    const header = response.headers.get("set-cookie") ?? "";
    return header.split(";")[0] ?? "";
  }

  /** Read an answer as what the test expects it to be; the assertions after it say whether it is. */
  static async json<T>(response: Response): Promise<T> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a wrong shape fails the test
    return (await response.json()) as T;
  }

  /** Where a server that is listening can be reached. */
  static addressOf(server: Server): AddressInfo {
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("The server does not listen on a port");
    }
    return address;
  }

  /** Read text as what the test expects it to be, as `json` does. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names what it expects
  static parse<T>(text: string): T {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a wrong shape fails the test
    return JSON.parse(text) as T;
  }

  /** Send a JSON request as the app does, signed in with the cookie when there is one. */
  async send(
    method: string,
    url: string,
    body?: unknown,
    sending: Sending | string = {},
  ): Promise<Response> {
    const { cookie, headers = {} } =
      typeof sending === "string" ? { cookie: sending } : sending;
    return this.app.request(url, {
      method,
      headers: {
        "content-type": "application/json",
        "x-waymark-client": "test",
        ...headers,
        ...(cookie === undefined ? {} : { cookie }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Set up the owner and return the session cookie. */
  async signIn(): Promise<string> {
    const response = await this.send("POST", "/api/setup", {
      name: "Mika",
      password: "correct horse battery",
    });
    return Harness.cookieOf(response);
  }
}
