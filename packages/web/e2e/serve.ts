/** @file Start the real server on a fresh data folder, serving the built web app, for end-to-end tests. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ImapSource } from "../../server/tests/imap-source.ts";
import { SmtpSink } from "../../server/tests/smtp-sink.ts";
import { FakeHomeAssistant } from "./home-assistant.ts";

/** The server under test, with the mail servers it talks to. */
class TestServer {
  /** Start the mail servers, and then the server that knows of them. */
  static async run(env: NodeJS.ProcessEnv): Promise<void> {
    const port = env["WAYMARK_E2E_PORT"] ?? "8787";
    // A mail server that accepts everything, so the email settings can be tried for real.
    const sink = new SmtpSink();
    // Whatever is sent through it lands in the mailbox that tasks are added from.
    const mailbox = new ImapSource(() =>
      sink.messages.map((message) => message.replaceAll("\n", "\r\n")),
    );
    Object.assign(env, {
      WAYMARK_DATA_DIR: mkdtempSync(path.join(tmpdir(), "waymark-e2e-")),
      // Inside the data folder: a real server's backups are not for tests.
      WAYMARK_BACKUP_DIR: "",
      WAYMARK_WEB_DIR: path.resolve(import.meta.dirname, "..", "dist"),
      WAYMARK_HOST: "127.0.0.1",
      WAYMARK_PORT: port,
      WAYMARK_SMTP_URL: await sink.listen(Number(port) + 1),
      WAYMARK_MAIL_FROM: "waymark@example.com",
      // The mail servers above have no encryption.
      WAYMARK_PLAIN_SMTP: "true",
      WAYMARK_PLAIN_IMAP: "true",
      // Links that set a new password are emailed, so they need to know where this is.
      WAYMARK_PUBLIC_URL: `https://127.0.0.1:${port}`,
      WAYMARK_IMAP_URL: await mailbox.listen(),
      WAYMARK_MAIL_IN: "tasks+*@example.com",
    });
    if (env["WAYMARK_HOME_ASSISTANT"] !== undefined) {
      new FakeHomeAssistant(Number(port)).listen(Number(port) + 2);
    }
    await import("../../server/src/main.ts");
  }
}

await TestServer.run(process.env);
