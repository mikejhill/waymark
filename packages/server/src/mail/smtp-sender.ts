/** @file Sends mail through the owner's SMTP server. */

import { createTransport, type Transporter } from "nodemailer";

import { MailAddress } from "../shared/mail-address.ts";
import type { Mail, MailSender } from "./mail-service.ts";

/** The real sender. */
export class SmtpSender implements MailSender {
  static readonly #timeoutMs = 15_000;

  readonly #transport: Transporter;
  readonly #from: string;

  /**
   * Create the sender; nothing connects until the first message.
   * @param url - `smtp://` or `smtps://`, with the user and password if the server needs them.
   * @param from - The address messages come from.
   */
  constructor(url: string, from: string) {
    this.#transport = createTransport({
      url,
      connectionTimeout: SmtpSender.#timeoutMs,
      greetingTimeout: SmtpSender.#timeoutMs,
      socketTimeout: SmtpSender.#timeoutMs,
      // Messages are plain text: never read a file or address named in one.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    this.#from = from;
  }

  /**
   * Send one message.
   * @throws Error when the address would be read as another one.
   */
  async send(mail: Mail): Promise<void> {
    if (!MailAddress.isPlain(mail.to)) {
      throw new Error("The recipient is not a plain email address");
    }
    await this.#transport.sendMail({
      from: this.#from,
      // As an object, the address is taken whole and cannot name more recipients.
      to: { name: "", address: mail.to },
      subject: mail.subject,
      text: mail.text,
    });
  }
}
