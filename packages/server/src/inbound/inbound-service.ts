/** @file Adds tasks from email: the subject is the task line, the text its description, and files a comment. */

import type { ApiService } from "../api/index.ts";
import type { FileService } from "../files/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { MailAddressRecord, SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { MailAddresses } from "./address.ts";
import { MailDeliveries, type ReportProblem } from "./mail-deliveries.ts";
import type { Mailbox, MailCursor } from "./mailbox.ts";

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

/** What `InboundService` works with. */
export interface InboundServiceDependencies {
  /** Where addresses are kept. */
  readonly store: SqliteStore;
  /** The users' tasks. */
  readonly workspace: WorkspaceService;
  /** Adds the tasks. */
  readonly api: ApiService;
  /** Keeps attached files. */
  readonly files: FileService;
  /** The time source. */
  readonly clock: Clock;
  /** The mailbox, or null when the owner set none up. */
  readonly mail: InboundMail | null;
  /** Told why a message could not be taken. */
  readonly onError: ReportProblem;
}

/** Keeps addresses, and turns what arrives at them into tasks. */
export class InboundService {
  static readonly #cursorKey = "mailCursor";

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #deliveries: MailDeliveries;
  readonly #mail: InboundMail | null;
  #checking: Promise<number> | null = null;

  constructor({
    clock,
    mail,
    onError,
    ...services
  }: InboundServiceDependencies) {
    this.#store = services.store;
    this.#workspace = services.workspace;
    this.#deliveries = new MailDeliveries({ ...services, clock, onError });
    this.#mail = mail;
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
      address: MailAddresses.write(pattern, secret),
      projectId,
    }));
  }

  /** A user's addresses as stored. */
  #of(userId: string): MailAddressRecord[] {
    return this.#store.mailAddresses
      .all()
      .filter((address) => address.userId === userId);
  }

  /**
   * Make an address for a project or the Inbox, unless there is one.
   * @throws HttpError when the user cannot add tasks there.
   */
  create(userId: string, projectId: string): void {
    this.#required();
    const state = this.#workspace.state(userId);
    if (!MailDeliveries.canAddTo(state, projectId)) {
      throw new HttpError(404, "notFound", "No such project");
    }
    const place =
      state.project.get(projectId)?.isInbox === true ? null : projectId;
    if (!this.#of(userId).some((address) => address.projectId === place)) {
      this.#store.mailAddresses.insert({
        secret: MailAddresses.newSecret(),
        userId,
        projectId: place,
      });
    }
  }

  /** Stop an address from adding tasks. */
  remove(userId: string, address: string): void {
    const { pattern } = this.#required();
    for (const { secret } of this.#of(userId)) {
      if (MailAddresses.write(pattern, secret) === address) {
        this.#store.mailAddresses.delete(secret);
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
      wants: (headers) =>
        this.#deliveries.addressed(pattern, headers).length > 0,
      take: async (message, cursor) => {
        added += await this.#deliveries.accept(pattern, message, cursor);
        this.#store.instance.set(
          InboundService.#cursorKey,
          JSON.stringify(cursor),
        );
      },
    });
    this.#store.instance.set(InboundService.#cursorKey, JSON.stringify(end));
    return added;
  }

  /** Where the last check ended, or null before the first. */
  #cursor(): MailCursor | null {
    const saved = this.#store.instance.get(InboundService.#cursorKey);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the server wrote it itself
    return saved === null ? null : (JSON.parse(saved) as MailCursor);
  }
}
