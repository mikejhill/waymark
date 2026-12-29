/** @file Sends mail through the owner's SMTP server. */

import { createTransport, type Transporter } from "nodemailer";

import type { SmtpSettings } from "../shared/config.ts";
import { MailAddress } from "../shared/mail-address.ts";
import type { Mail, MailSender } from "./mail-service.ts";

/** The real sender. */
export class SmtpSender implements MailSender {
  static readonly #timeoutMs = 15_000;

  readonly #transport: Transporter;
  readonly #from: string;

  /** Create the sender; nothing connects until the first message. */
  constructor({ url, from, allowPlain }: SmtpSettings) {
    this.#transport = createTransport({
      url,
      // Without this, whoever hides the offer of encryption reads the password and the mail.
      requireTLS: !allowPlain,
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
