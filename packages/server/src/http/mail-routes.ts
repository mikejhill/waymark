/** @file The routes that say whether email works, and try it. */

import type { MailService } from "../mail/index.ts";
import { MAIL_PATH } from "./paths.ts";
import type { App } from "./request.ts";

/** The routes that say whether email works, and try it. */
export class MailRoutes {
  readonly #app: App;
  readonly #mail: MailService;

  constructor(app: App, mail: MailService) {
    this.#app = app;
    this.#mail = mail;
  }

  /** Add the routes that say whether email works and try it. */
  add(): void {
    this.#app.get(MAIL_PATH, (context) =>
      context.json({ configured: this.#mail.configured }),
    );

    this.#app.post(`${MAIL_PATH}/test`, async (context) => {
      await this.#mail.test(context.get("user").id);
      return context.json({ sent: true });
    });
  }
}
