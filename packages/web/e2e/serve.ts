/** @file Start the real server on a fresh data folder, serving the built web app, for end-to-end tests. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
process.env["WAYMARK_DATA_DIR"] = mkdtempSync(
  path.join(tmpdir(), "waymark-e2e-"),
);
process.env["WAYMARK_WEB_DIR"] = path.resolve(here, "..", "dist");
process.env["WAYMARK_HOST"] = "127.0.0.1";
process.env["WAYMARK_PORT"] = process.env["WAYMARK_E2E_PORT"] ?? "8787";

await import("../../server/src/main.js");
