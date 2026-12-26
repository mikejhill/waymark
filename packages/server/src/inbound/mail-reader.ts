/** @file Reads what a message says. */

import { simpleParser, type ParsedMail } from "mailparser";

/** Reads an email as a task. */
export class MailReader {
  static readonly #maxTitle = 500;
  static readonly #maxDescription = 16_000;
  static readonly maxFiles = 10;
  /** How many files that did not come along are named; the others are counted. */
  static readonly #maxNames = 20;
  static readonly #maxName = 100;
  static readonly #maxHtml = 1024 * 1024;
  static readonly #tooLarge =
    "This email is too large to bring over. Its text and files are only in the mailbox.";

  /** The task line in a message: its subject, or the first line of its text. */
  static lineOf({ subject, text }: ParsedMail): string {
    const lines = [
      MailReader.#withoutMarks(subject ?? ""),
      ...(text ?? "").split("\n"),
    ];
    const first = lines.map((line) => line.trim()).find((line) => line !== "");
    return MailReader.#cut(
      first ?? "Email without a subject",
      MailReader.#maxTitle,
    );
  }

  /** A message's text, saying what did not come along. */
  static descriptionOf(
    { text = "" }: ParsedMail,
    isCut: boolean,
    leftOut: readonly string[],
  ): string {
    const notes = [
      ...(isCut ? [MailReader.#tooLarge] : []),
      ...(leftOut.length === 0
        ? []
        : [`Not attached: ${MailReader.#listed(leftOut)}`]),
    ].join("\n\n");
    const body = MailReader.#cut(
      text.trim(),
      MailReader.#maxDescription - notes.length - 2,
    );
    return [body, notes].filter((part) => part !== "").join("\n\n");
  }

  /** Read a message so that it has text even if it only came as HTML. */
  static async read(source: Buffer): Promise<ParsedMail> {
    const mail = await MailReader.#parse(source);
    if (mail.text !== undefined || typeof mail.html !== "string") {
      return mail;
    }
    // The parser turns HTML into text only when nothing is attached to it.
    const { text = "" } = await MailReader.#parse(
      `Content-Type: text/html; charset=utf-8\r\n\r\n${mail.html}`,
    );
    return { ...mail, text };
  }

  /** Text cut to a length, showing that it was cut. */
  static #cut(text: string, length: number): string {
    return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
  }

  /** A subject without the marks that replying and forwarding put before it. */
  static #withoutMarks(subject: string): string {
    let rest = subject.trim();
    while (/^(?:re|fwd?):/i.test(rest)) {
      rest = rest.slice(rest.indexOf(":") + 1).trim();
    }
    return rest;
  }

  /** The first names, and how many more there are. */
  static #listed(names: readonly string[]): string {
    const more = names.length - MailReader.#maxNames;
    const first = names
      .slice(0, MailReader.#maxNames)
      .map((name) => MailReader.#cut(name, MailReader.#maxName))
      .join(", ");
    return more > 0 ? `${first}, and ${String(more)} more` : first;
  }

  /** Read a message. */
  static async #parse(source: Buffer | string): Promise<ParsedMail> {
    return simpleParser(source, {
      skipTextToHtml: true,
      skipImageLinks: true,
      maxHtmlLengthToParse: MailReader.#maxHtml,
    });
  }
}
