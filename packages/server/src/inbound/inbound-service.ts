/** @file Adds tasks from email: the subject is the task line, the text its description, and files a comment. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";
import {
  CommentActions,
  WorkspaceStates,
  Access,
  type WorkspaceState,
} from "@waymark/sync";
import { simpleParser, type ParsedMail } from "mailparser";

import type { ApiService } from "../api/index.ts";
import type { FileService } from "../files/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { MailAddressRecord, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import {
  addressWith,
  newMailSecret,
  RECIPIENT_HEADERS,
  secretsIn,
} from "./address.ts";
import type { Mailbox, MailCursor, MailMessage } from "./mailbox.ts";

const CURSOR_KEY = "mailCursor";
const TAKEN_KEY = "mailTaken";
const MAX_TITLE = 500;
const MAX_DESCRIPTION = 16_000;
const MAX_FILES = 10;
/** How many files that did not come along are named; the others are counted. */
const MAX_NAMES = 20;
const MAX_NAME = 100;
const MAX_HTML = 1024 * 1024;

const TOO_LARGE =
  "This email is too large to bring over. Its text and files are only in the mailbox.";

/** How often a message is tried when the server cannot keep its task, such as on a full disk. */
const MAX_TRIES = 5;

/** How far the message that is being taken has come. */
interface Taken extends MailCursor {
  /** The addresses it became a task for. */
  readonly secrets: readonly string[];
  /** How often it was tried without becoming a task for all of them. */
  readonly tries: number;
}

/** A message's files: those that were kept, and the names of the others. */
interface Kept {
  readonly attachments: readonly Attachment[];
  readonly leftOut: readonly string[];
}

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

/** The first names, and how many more there are. */
function listed(names: readonly string[]): string {
  const more = names.length - MAX_NAMES;
  const first = names
    .slice(0, MAX_NAMES)
    .map((name) => cut(name, MAX_NAME))
    .join(", ");
  return more > 0 ? `${first}, and ${String(more)} more` : first;
}

/** A message's text, saying what did not come along. */
function descriptionOf(
  { text = "" }: ParsedMail,
  isCut: boolean,
  leftOut: readonly string[],
): string {
  const notes = [
    ...(isCut ? [TOO_LARGE] : []),
    ...(leftOut.length === 0 ? [] : [`Not attached: ${listed(leftOut)}`]),
  ].join("\n\n");
  const body = cut(text.trim(), MAX_DESCRIPTION - notes.length - 2);
  return [body, notes].filter((part) => part !== "").join("\n\n");
}

/** Read a message. */
async function parse(source: Buffer | string): Promise<ParsedMail> {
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
  const role = new Access(state).roleOf(projectId, state.userId);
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
      take: async (message, cursor) => {
        added += await this.#accept(pattern, message, cursor);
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

  /** Tell the server's owner about something that went wrong. */
  #report(error: unknown): void {
    this.#onError(error instanceof Error ? error.message : String(error));
  }

  /** How far this message came before, if it was tried before. */
  #taken({ validity, uid }: MailCursor): Taken {
    const saved = this.#store.instanceValue(TAKEN_KEY);
    const taken = saved === null ? null : (JSON.parse(saved) as Taken);
    return taken?.validity === validity && taken.uid === uid
      ? taken
      : { validity, uid, secrets: [], tries: 0 };
  }

  /** Note how far a message came. */
  #note(taken: Taken): void {
    this.#store.setInstanceValue(TAKEN_KEY, JSON.stringify(taken));
  }

  /**
   * Add a task for each address a message came to; returns how many.
   * @throws Error when a task could not be kept, to read the message again at the next check.
   */
  async #accept(
    pattern: string,
    { source, isCut }: MailMessage,
    cursor: MailCursor,
  ): Promise<number> {
    let mail: ParsedMail;
    try {
      mail = await readMail(source);
    } catch (error: unknown) {
      // One bad message must not hold up the ones after it.
      this.#report(error);
      return 0;
    }
    const headers = mail.headerLines
      .filter(({ key }) => RECIPIENT_HEADERS.includes(key))
      .map(({ line }) => line)
      .join("\n");
    const { secrets } = this.#taken(cursor);
    const addresses = this.#addressed(pattern, headers).filter(
      ({ secret }) => !secrets.includes(secret),
    );
    let added = 0;
    const failures: unknown[] = [];
    for (const address of addresses) {
      try {
        await this.#deliver(address, mail, isCut, cursor);
        added += 1;
      } catch (error: unknown) {
        this.#report(error);
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      const taken = this.#taken(cursor);
      this.#note({ ...taken, tries: taken.tries + 1 });
      if (taken.tries + 1 < MAX_TRIES) {
        throw new Error("An email could not be kept; it will be tried again", {
          cause: failures[0],
        });
      }
    }
    return added;
  }

  /** Keep a message's files and add its task, or neither. */
  async #deliver(
    address: MailAddressRecord,
    mail: ParsedMail,
    isCut: boolean,
    cursor: MailCursor,
  ): Promise<void> {
    const { attachments, leftOut } = await this.#keepFiles(
      address.userId,
      mail,
    );
    try {
      const description = descriptionOf(mail, isCut, leftOut);
      this.#add(address, lineOf(mail), description, attachments, cursor);
    } catch (error: unknown) {
      await this.#files.discard(attachments);
      throw error;
    }
  }

  /**
   * Add a message's task with its files, and note that this address has it. All of it is kept
   * or none, so a message read again after the server stopped is never taken twice.
   */
  #add(
    { userId, projectId, secret }: MailAddressRecord,
    line: string,
    description: string,
    attachments: readonly Attachment[],
    cursor: MailCursor,
  ): void {
    const state = this.#workspace.state(userId);
    const place =
      projectId !== null && canAddTo(state, projectId)
        ? projectId
        : WorkspaceStates.inboxOf(state)?.id;
    const add = (words: { line: string } | { title: string }): void => {
      this.#workspace.atomically(() => {
        const { id } = this.#api.addTask(userId, {
          ...words,
          description,
          // Always named, so that whoever writes the subject cannot choose another project.
          ...(place === undefined ? {} : { projectId: place }),
        });
        this.#workspace.act(userId, (now) =>
          new CommentActions({
            state: now,
            now: this.#clock.now(),
            newId: randomUUID,
          }).add({ kind: "task", id }, "", attachments),
        );
        const taken = this.#taken(cursor);
        this.#note({ ...taken, secrets: [...taken.secrets, secret] });
      });
    };
    try {
      add({ line });
    } catch (error: unknown) {
      if (!(error instanceof HttpError)) {
        throw error;
      }
      // A line such as "tomorrow" has no title left; keep the subject as it is.
      add({ title: line });
    }
  }

  /** Keep a message's files, leaving out pictures that are part of the text. */
  async #keepFiles(userId: string, mail: ParsedMail): Promise<Kept> {
    const attachments: Attachment[] = [];
    const leftOut: string[] = [];
    const files = mail.attachments.filter(({ related }) => !related);
    for (const { filename, contentType, content } of files) {
      const name = filename ?? "Attachment";
      if (attachments.length === MAX_FILES) {
        leftOut.push(name);
        continue;
      }
      try {
        attachments.push(
          await this.#files.save(userId, name, contentType, content),
        );
      } catch (error: unknown) {
        leftOut.push(name);
        if (!(error instanceof HttpError)) {
          this.#report(error);
        }
      }
    }
    return { attachments, leftOut };
  }
}
