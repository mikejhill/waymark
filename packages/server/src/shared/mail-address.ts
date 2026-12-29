/** @file Which address the mail library reads in a text. */

import addressparser from "nodemailer/lib/addressparser";

/** Reads addresses the way they are read when a message is sent. */
export class MailAddress {
  /** The one address a text names, without its display name; null if it names none or several. */
  static read(text: string): string | null {
    const [first, ...others] = addressparser(text, { flatten: true });
    return first === undefined || first.address === "" || others.length > 0
      ? null
      : first.address;
  }

  /** True when mail for a text goes to exactly that address, so nothing in it is read as a comment. */
  static isPlain(text: string): boolean {
    return MailAddress.read(text) === text;
  }
}
