/** @file A mailbox that messages are read from. */

/** How far a mailbox has been read. */
export interface MailCursor {
  /** Changes when the mailbox numbers its messages anew. */
  readonly validity: string;
  /** The number of the last message looked at. */
  readonly uid: number;
}

/** What to do with the messages in a mailbox. */
export interface MailVisitor {
  /** Whether a message is wanted, judging by the headers that name recipients. */
  readonly wants: (headers: string) => boolean;
  /** Take a wanted message; the cursor is where reading goes on after it. */
  readonly take: (source: Buffer, cursor: MailCursor) => Promise<void>;
}

/** A mailbox. Reading it changes nothing in it. */
export interface Mailbox {
  /**
   * Show a visitor the messages that arrived after a cursor, oldest first.
   * Without a cursor, or when the mailbox was renumbered, it only notes where the mailbox ends.
   * @returns Where to go on next time.
   */
  visit(after: MailCursor | null, visitor: MailVisitor): Promise<MailCursor>;
}
