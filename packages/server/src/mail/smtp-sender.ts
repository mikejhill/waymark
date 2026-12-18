/** @file Sends mail through the owner's SMTP server. */

import { createTransport, type Transporter } from "nodemailer";

import type { Mail, MailSender } from "./mail-service.js";

const TIMEOUT_MS = 15_000;

/** The real sender. */
export class SmtpSender implements MailSender {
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
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
      // Messages are plain text: never read a file or address named in one.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    this.#from = from;
  }

  /** Send one message. */
  async send(mail: Mail): Promise<void> {
    await this.#transport.sendMail({
      from: this.#from,
      // As an object, the address is taken whole and cannot name more recipients.
      to: { name: "", address: mail.to },
      subject: mail.subject,
      text: mail.text,
    });
  }
}
