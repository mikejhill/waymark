/** @file Reads a mailbox over IMAP, without marking, moving, or deleting anything. */

import { ImapFlow } from "imapflow";

import type { InboundSettings } from "../shared/config.ts";
import { RECIPIENT_HEADERS } from "./address.ts";
import type {
  Mailbox,
  MailCursor,
  MailMessage,
  MailVisitor,
} from "./mailbox.ts";

/** A wanted message before it is read. */
interface Found {
  readonly uid: number;
  readonly size: number;
}

/** The real mailbox. It connects for each visit, so a lost connection heals itself. */
export class ImapMailbox implements Mailbox {
  static readonly #timeoutMs = 30_000;
  /** Of larger messages, only the headers are read. */
  static readonly #maxBytes = 35 * 1024 * 1024;

  readonly #url: URL;
  readonly #allowPlain: boolean;

  /**
   * Create the mailbox; nothing connects until the first visit.
   * @param settings - The address has the folder as its path unless it is the inbox.
   */
  constructor(settings: Pick<InboundSettings, "url" | "allowPlain">) {
    this.#url = new URL(settings.url);
    this.#allowPlain = settings.allowPlain;
  }

  /** Connect, run `work` with the folder open for reading, and disconnect. */
  async #open<T>(
    work: (client: ImapFlow, validity: string, next: number) => Promise<T>,
  ): Promise<T> {
    const { hostname, port, protocol, username, password, pathname } =
      this.#url;
    const secure = protocol === "imaps:";
    const client = new ImapFlow({
      host: hostname,
      port: port === "" ? (secure ? 993 : 143) : Number(port),
      secure,
      // Without this, whoever hides the offer of encryption reads the password.
      ...(secure || this.#allowPlain ? {} : { doSTARTTLS: true }),
      auth: {
        user: decodeURIComponent(username),
        pass: decodeURIComponent(password),
      },
      logger: false,
      connectionTimeout: ImapMailbox.#timeoutMs,
      greetingTimeout: ImapMailbox.#timeoutMs,
      socketTimeout: ImapMailbox.#timeoutMs,
    });
    // A dropped connection also fails the call that was waiting, which reports it.
    client.on("error", () => undefined);
    try {
      await client.connect();
      const folder = decodeURIComponent(pathname.slice(1));
      const { uidValidity, uidNext } = await client.mailboxOpen(
        folder === "" ? "INBOX" : folder,
        { readOnly: true },
      );
      return await work(client, String(uidValidity), uidNext);
    } finally {
      client.close();
    }
  }

  /** Show a visitor the messages that arrived after a cursor, oldest first. */
  visit(after: MailCursor | null, visitor: MailVisitor): Promise<MailCursor> {
    return this.#open(async (client, validity, next) => {
      if (after?.validity !== validity) {
        return { validity, uid: next - 1 };
      }
      const { found, last } = await this.#scan(client, after.uid, visitor);
      for (const message of found) {
        const read = await this.#read(client, message);
        if (read !== null) {
          await visitor.take(read, { validity, uid: message.uid });
        }
      }
      return { validity, uid: last };
    });
  }

  /** Look at who new messages are for. */
  async #scan(
    client: ImapFlow,
    after: number,
    visitor: MailVisitor,
  ): Promise<{ found: Found[]; last: number }> {
    const found: Found[] = [];
    let last = after;
    const range = `${String(after + 1)}:*`;
    const query = { uid: true, size: true, headers: [...RECIPIENT_HEADERS] };
    for await (const message of client.fetch(range, query, { uid: true })) {
      const { uid, size = 0, headers } = message;
      // With nothing new, the range still names the last message there is.
      if (uid > after) {
        last = Math.max(last, uid);
        if (headers !== undefined && visitor.wants(headers.toString())) {
          found.push({ uid, size });
        }
      }
    }
    // A server may answer in any order, but reading goes on from the last one taken.
    found.sort((a, b) => a.uid - b.uid);
    return { found, last };
  }

  /** Read a message, or null when it was deleted in the meantime. */
  async #read(
    client: ImapFlow,
    { uid, size }: Found,
  ): Promise<MailMessage | null> {
    const isCut = size > ImapMailbox.#maxBytes;
    const message = await client.fetchOne(
      String(uid),
      isCut ? { headers: true } : { source: true },
      { uid: true },
    );
    const source =
      message === false ? undefined : (message.source ?? message.headers);
    return source === undefined ? null : { source, isCut };
  }
}
