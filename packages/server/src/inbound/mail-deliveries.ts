/** @file What becomes of a message that arrived. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";
import {
  Access,
  CommentActions,
  WorkspaceStates,
  type WorkspaceState,
} from "@waymark/sync";
import type { ParsedMail } from "mailparser";

import type { ApiService } from "../api/index.ts";
import type { FileService } from "../files/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Logger } from "../shared/logger.ts";
import type { MailAddressRecord, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { MailAddresses, RECIPIENT_HEADERS } from "./address.ts";
import type { Kept, Taken, Written } from "./mail-parts.ts";
import { MailReader } from "./mail-reader.ts";
import type { MailCursor, MailMessage } from "./mailbox.ts";

/** Told why a message could not be taken. */
export type ReportProblem = (message: string) => void;

/** What mail deliveries work with. */
export interface MailDeliveriesDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly api: ApiService;
  readonly files: FileService;
  readonly clock: Clock;
  readonly onError: ReportProblem;
}

/** Turns messages into tasks, each once for every address it came to. */
export class MailDeliveries {
  static readonly #takenKey = "mailTaken";
  /** How often a message is tried when the server cannot keep its task, such as on a full disk. */
  static readonly #maxTries = 5;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #api: ApiService;
  readonly #files: FileService;
  readonly #clock: Clock;
  readonly #onError: ReportProblem;

  constructor({
    store,
    workspace,
    api,
    files,
    clock,
    onError,
  }: MailDeliveriesDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#api = api;
    this.#files = files;
    this.#clock = clock;
    this.#onError = onError;
  }

  /** The known addresses that recipient headers name. */
  addressed(pattern: string, headers: string): MailAddressRecord[] {
    const secrets = MailAddresses.secretsIn(pattern, headers);
    return secrets.size === 0
      ? []
      : this.#store.mailAddresses
          .all()
          .filter(({ secret }) => secrets.has(secret));
  }

  /** Tell the server's owner about something that went wrong. */
  #report(error: unknown): void {
    this.#onError(Logger.textOf(error));
  }

  /** How far this message came before, if it was tried before. */
  #taken({ validity, uid }: MailCursor): Taken {
    const saved = this.#store.instance.get(MailDeliveries.#takenKey);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the server wrote it itself
    const taken = saved === null ? null : (JSON.parse(saved) as Taken);
    return taken?.validity === validity && taken.uid === uid
      ? taken
      : { validity, uid, secrets: [], tries: 0 };
  }

  /** Note how far a message came. */
  #note(taken: Taken): void {
    this.#store.instance.set(MailDeliveries.#takenKey, JSON.stringify(taken));
  }

  /**
   * Add a task for each address a message came to; returns how many.
   * @throws Error when a task could not be kept, to read the message again at the next check.
   */
  async accept(
    pattern: string,
    { source, isCut }: MailMessage,
    cursor: MailCursor,
  ): Promise<number> {
    let mail: ParsedMail;
    try {
      mail = await MailReader.read(source);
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
    const addresses = this.addressed(pattern, headers).filter(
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
      if (taken.tries + 1 < MailDeliveries.#maxTries) {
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
      const description = MailReader.descriptionOf(mail, isCut, leftOut);
      this.#add(
        address,
        { line: MailReader.lineOf(mail), description, attachments },
        cursor,
      );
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
    { line, description, attachments }: Written,
    cursor: MailCursor,
  ): void {
    const state = this.#workspace.state(userId);
    const place =
      projectId !== null && MailDeliveries.canAddTo(state, projectId)
        ? projectId
        : WorkspaceStates.inboxOf(state)?.id;
    const add = (words: { line: string } | { title: string }): void => {
      this.#workspace.transactions.run(() => {
        const { id } = this.#api.tasks.add(userId, {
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
    const files = mail.attachments.filter(({ related }) => related !== true);
    for (const { filename, contentType, content } of files) {
      const name = filename ?? "Attachment";
      if (attachments.length === MailReader.maxFiles) {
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

  /** True when the user can add tasks to a project. */
  static canAddTo(state: WorkspaceState, projectId: string): boolean {
    const project = state.project.get(projectId);
    const role = new Access(state).roleOf(projectId, state.userId);
    return (
      project?.deletedAt === null &&
      project.archivedAt === null &&
      (role === null || role === "owner" || role === "editor")
    );
  }
}
