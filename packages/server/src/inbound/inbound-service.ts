/** @file Adds tasks from email: the subject is the task line, the text its description, and files a comment. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";
import { addComment, roleOf, type WorkspaceState } from "@waymark/sync";
import { simpleParser, type ParsedMail } from "mailparser";

import type { ApiService } from "../api/index.js";
import type { FileService } from "../files/index.js";
import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import type { MailAddressRecord, SqliteStore } from "../store/index.js";
import type { WorkspaceService } from "../workspace/index.js";
import { addressWith, newMailSecret, secretsIn } from "./address.js";
import type { Mailbox, MailCursor } from "./mailbox.js";

const CURSOR_KEY = "mailCursor";
const MAX_TITLE = 500;
const MAX_DESCRIPTION = 16_000;
const MAX_FILES = 10;
const MAX_HTML = 1024 * 1024;

/** Where mail is read from, and what the addresses look like. */
export interface InboundMail {
  readonly mailbox: Mailbox;
  /** Such as `tasks+*@example.com`; the star stands for the secret. */
  readonly pattern: string;
}

/** An address as its owner sees it. */
export interface MailAddress {
  readonly address: string;
  /** Where tasks go, or null for the Inbox. */
  readonly projectId: string | null;
}

/** Text cut to a length, showing that it was cut. */
function cut(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

/** A subject without the marks that replying and forwarding put before it. */
function withoutMarks(subject: string): string {
  let rest = subject.trim();
  while (/^(?:re|fwd?):/i.test(rest)) {
    rest = rest.slice(rest.indexOf(":") + 1).trim();
  }
  return rest;
}

/** The task line in a message: its subject, or the first line of its text. */
function lineOf({ subject, text }: ParsedMail): string {
  const lines = [withoutMarks(subject ?? ""), ...(text ?? "").split("\n")];
  const first = lines.map((line) => line.trim()).find((line) => line !== "");
  return cut(first ?? "Email without a subject", MAX_TITLE);
}

/** Read a message. */
function parse(source: Buffer | string): Promise<ParsedMail> {
  return simpleParser(source, {
    skipTextToHtml: true,
    skipImageLinks: true,
    maxHtmlLengthToParse: MAX_HTML,
  });
}

/** Read a message so that it has text even if it only came as HTML. */
async function readMail(source: Buffer): Promise<ParsedMail> {
  const mail = await parse(source);
  if (mail.text !== undefined || typeof mail.html !== "string") {
    return mail;
  }
  // The parser turns HTML into text only when nothing is attached to it.
  const { text = "" } = await parse(
    `Content-Type: text/html; charset=utf-8\r\n\r\n${mail.html}`,
  );
  return { ...mail, text };
}

/** True when the user can add tasks to a project. */
function canAddTo(state: WorkspaceState, projectId: string): boolean {
  const project = state.project.get(projectId);
  const role = roleOf(state, projectId, state.userId);
  return (
    project?.deletedAt === null &&
    project.archivedAt === null &&
    (role === null || role === "owner" || role === "editor")
  );
}

/** Keeps addresses, and turns what arrives at them into tasks. */
export class InboundService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #api: ApiService;
  readonly #files: FileService;
  readonly #clock: Clock;
  readonly #mail: InboundMail | null;
  readonly #onError: (message: string) => void;
  #checking: Promise<number> | null = null;

  /**
   * Create the service.
   * @param services - What it stores to and adds tasks with.
   * @param services.store - Where addresses are kept.
   * @param services.workspace - The users' tasks.
   * @param services.api - Adds the tasks.
   * @param services.files - Keeps attached files.
   * @param clock - The time source.
   * @param mail - The mailbox, or null when the owner set none up.
   * @param onError - Told why a message could not be taken.
   */
  constructor(
    services: {
      readonly store: SqliteStore;
      readonly workspace: WorkspaceService;
      readonly api: ApiService;
      readonly files: FileService;
    },
    clock: Clock,
    mail: InboundMail | null,
    onError: (message: string) => void,
  ) {
    this.#store = services.store;
    this.#workspace = services.workspace;
    this.#api = services.api;
    this.#files = services.files;
    this.#clock = clock;
    this.#mail = mail;
    this.#onError = onError;
  }

  /** Whether the owner set up a mailbox. */
  get configured(): boolean {
    return this.#mail !== null;
  }

  /** The mailbox. */
  #required(): InboundMail {
    if (this.#mail === null) {
      throw new HttpError(
        409,
        "conflict",
        "The server has no mailbox to read email from",
      );
    }
    return this.#mail;
  }

  /** A user's addresses, oldest first. */
  list(userId: string): MailAddress[] {
    const pattern = this.#mail?.pattern ?? "";
    return this.#of(userId).map(({ secret, projectId }) => ({
      address: addressWith(pattern, secret),
      projectId,
    }));
  }

  /** A user's addresses as stored. */
  #of(userId: string): MailAddressRecord[] {
    return this.#store
      .mailAddresses()
      .filter((address) => address.userId === userId);
  }

  /**
   * Make an address for a project or the Inbox, unless there is one.
   * @throws HttpError when the user cannot add tasks there.
   */
  create(userId: string, projectId: string): void {
    this.#required();
    const state = this.#workspace.state(userId);
    if (!canAddTo(state, projectId)) {
      throw new HttpError(404, "notFound", "No such project");
    }
    const place =
      state.project.get(projectId)?.isInbox === true ? null : projectId;
    if (!this.#of(userId).some((address) => address.projectId === place)) {
      this.#store.insertMailAddress({
        secret: newMailSecret(),
        userId,
        projectId: place,
      });
    }
  }

  /** Stop an address from adding tasks. */
  remove(userId: string, address: string): void {
    const { pattern } = this.#required();
    for (const { secret } of this.#of(userId)) {
      if (addressWith(pattern, secret) === address) {
        this.#store.deleteMailAddress(secret);
      }
    }
  }

  /**
   * Read what arrived since the last check; returns how many tasks it added.
   * A check while one is running joins it.
   */
  check(): Promise<number> {
    this.#checking ??= this.#read().finally(() => {
      this.#checking = null;
    });
    return this.#checking;
  }

  /** Read the mailbox from where the last check ended. */
  async #read(): Promise<number> {
    const { mailbox, pattern } = this.#required();
    let added = 0;
    const end = await mailbox.visit(this.#cursor(), {
      wants: (headers) => this.#addressed(pattern, headers).length > 0,
      take: async (source, cursor) => {
        try {
          added += await this.#accept(pattern, source);
        } catch (error: unknown) {
          // One bad message must not hold up the ones after it.
          this.#onError(error instanceof Error ? error.message : String(error));
        }
        this.#store.setInstanceValue(CURSOR_KEY, JSON.stringify(cursor));
      },
    });
    this.#store.setInstanceValue(CURSOR_KEY, JSON.stringify(end));
    return added;
  }

  /** Where the last check ended, or null before the first. */
  #cursor(): MailCursor | null {
    const saved = this.#store.instanceValue(CURSOR_KEY);
    return saved === null ? null : (JSON.parse(saved) as MailCursor);
  }

  /** The known addresses that recipient headers name. */
  #addressed(pattern: string, headers: string): MailAddressRecord[] {
    const secrets = secretsIn(pattern, headers);
    return secrets.size === 0
      ? []
      : this.#store.mailAddresses().filter(({ secret }) => secrets.has(secret));
  }

  /** Add a task for each address a message came to; returns how many. */
  async #accept(pattern: string, source: Buffer): Promise<number> {
    const mail = await readMail(source);
    const headers = mail.headerLines.map(({ line }) => line).join("\n");
    const addresses = this.#addressed(pattern, headers);
    for (const { userId, projectId } of addresses) {
      const taskId = this.#addTask(userId, projectId, mail);
      await this.#attach(userId, taskId, mail);
    }
    return addresses.length;
  }

  /** Add a message's task; returns its id. */
  #addTask(userId: string, projectId: string | null, mail: ParsedMail): string {
    const state = this.#workspace.state(userId);
    const line = lineOf(mail);
    const place =
      projectId !== null && canAddTo(state, projectId) ? { projectId } : {};
    const rest = {
      ...place,
      description: cut((mail.text ?? "").trim(), MAX_DESCRIPTION),
    };
    try {
      return this.#api.addTask(userId, { line, ...rest }).id;
    } catch (error: unknown) {
      if (!(error instanceof HttpError)) {
        throw error;
      }
      // A line such as "tomorrow" has no title left; keep the subject as it is.
      return this.#api.addTask(userId, { title: line, ...rest }).id;
    }
  }

  /** Attach a message's files to its task, leaving out pictures that are part of the text. */
  async #attach(
    userId: string,
    taskId: string,
    mail: ParsedMail,
  ): Promise<void> {
    const files = mail.attachments
      .filter(({ related, size }) => !related && size > 0)
      .slice(0, MAX_FILES);
    const attachments: Attachment[] = [];
    for (const { filename, contentType, content } of files) {
      const name = filename ?? "Attachment";
      attachments.push(
        await this.#files.save(userId, name, contentType, content),
      );
    }
    this.#workspace.act(userId, (state) =>
      addComment(
        { state, now: this.#clock.now(), newId: randomUUID },
        { kind: "task", id: taskId },
        "",
        attachments,
      ),
    );
  }
}
