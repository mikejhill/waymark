/** @file Reads a mailbox over IMAP, without marking, moving, or deleting anything. */

import { ImapFlow } from "imapflow";

import type { Mailbox, MailCursor, MailVisitor } from "./mailbox.js";

const TIMEOUT_MS = 30_000;

/** Of larger messages, only the headers are read. */
const MAX_BYTES = 35 * 1024 * 1024;

/** Headers in which mail servers say who a message is for, Bcc and forwards included. */
const RECIPIENT_HEADERS = [
  "to",
  "cc",
  "delivered-to",
  "envelope-to",
  "x-original-to",
  "x-forwarded-to",
];

/** A wanted message before it is read. */
interface Found {
  readonly uid: number;
  readonly size: number;
}

/** The real mailbox. It connects for each visit, so a lost connection heals itself. */
export class ImapMailbox implements Mailbox {
  readonly #url: URL;

  /**
   * Create the mailbox; nothing connects until the first visit.
   * @param url - `imaps://user:password@host`, with the folder as the path unless it is the inbox.
   */
  constructor(url: string) {
    this.#url = new URL(url);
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
      auth: {
        user: decodeURIComponent(username),
        pass: decodeURIComponent(password),
      },
      logger: false,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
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
        const source = await this.#read(client, message);
        if (source !== null) {
          await visitor.take(source, { validity, uid: message.uid });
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
    const query = { uid: true, size: true, headers: RECIPIENT_HEADERS };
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
    return { found, last };
  }

  /** Read a message, or null when it was deleted in the meantime. */
  async #read(client: ImapFlow, { uid, size }: Found): Promise<Buffer | null> {
    const message = await client.fetchOne(
      String(uid),
      size > MAX_BYTES ? { headers: true } : { source: true },
      { uid: true },
    );
    return message === false
      ? null
      : (message.source ?? message.headers ?? null);
  }
}
