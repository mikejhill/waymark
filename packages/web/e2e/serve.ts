/** @file Start the real server on a fresh data folder, serving the built web app, for end-to-end tests. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ImapSource } from "../../server/tests/imap-source.js";
import { SmtpSink } from "../../server/tests/smtp-sink.js";

const here = path.dirname(fileURLToPath(import.meta.url));
process.env["WAYMARK_DATA_DIR"] = mkdtempSync(
  path.join(tmpdir(), "waymark-e2e-"),
);
process.env["WAYMARK_WEB_DIR"] = path.resolve(here, "..", "dist");
process.env["WAYMARK_HOST"] = "127.0.0.1";
process.env["WAYMARK_PORT"] = process.env["WAYMARK_E2E_PORT"] ?? "8787";

// A mail server that accepts everything, so the email settings can be tried for real.
const sink = new SmtpSink();
process.env["WAYMARK_SMTP_URL"] = await sink.listen(
  Number(process.env["WAYMARK_PORT"]) + 1,
);
process.env["WAYMARK_MAIL_FROM"] = "waymark@example.com";
// Links that set a new password are emailed, so they need to know where this is.
process.env["WAYMARK_PUBLIC_URL"] =
  `https://127.0.0.1:${process.env["WAYMARK_PORT"]}`;

// Whatever is sent through it lands in the mailbox that tasks are added from.
process.env["WAYMARK_IMAP_URL"] = await new ImapSource(() =>
  sink.messages.map((message) => message.replaceAll("\n", "\r\n")),
).listen();
process.env["WAYMARK_MAIL_IN"] = "tasks+*@example.com";

await import("../../server/src/main.js");
