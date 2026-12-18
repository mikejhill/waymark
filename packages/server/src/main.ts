#!/usr/bin/env node
/** @file Composition root: read configuration, open storage, and serve HTTP. */

import { createRequire } from "node:module";
import path from "node:path";

import { serve } from "@hono/node-server";

import { AuthService } from "./auth/index.js";
import { DiskBlobs, FileService } from "./files/index.js";
import { createApp } from "./http/index.js";
import { PushService, WebPushSender } from "./push/index.js";
import { ReminderService } from "./reminders/index.js";
import { systemClock } from "./shared/clock.js";
import { loadConfig } from "./shared/config.js";
import { Logger } from "./shared/logger.js";
import { SqliteStore } from "./store/index.js";
import { WorkspaceService } from "./workspace/index.js";

const HOUSEKEEPING_MS = 6 * 60 * 60 * 1000;
const REMINDERS_MS = 5 * 1000;
const PROJECT_URL = "https://github.com/mikejhill/waymark";

const metadata: unknown = createRequire(import.meta.url)("../package.json");
const version =
  typeof metadata === "object" &&
  metadata !== null &&
  "version" in metadata &&
  typeof metadata.version === "string"
    ? metadata.version
    : "unknown";

const logger = new Logger(process.stderr);
const config = loadConfig(process.env, process.cwd());
const store = new SqliteStore(config.dataDir);
const workspace = new WorkspaceService(store, systemClock);
const push = new PushService(
  store,
  // Push services accept only an https contact, so a plain http address cannot be used.
  new WebPushSender(
    config.publicUrl?.startsWith("https:") === true
      ? config.publicUrl
      : PROJECT_URL,
  ),
  systemClock,
);
const reminders = new ReminderService(
  store,
  workspace,
  systemClock,
  (userId, notifications) => {
    for (const { id, title, taskId } of notifications) {
      void push
        .send(userId, { title, body: "Reminder", taskId, tag: id })
        .then((failures) => {
          for (const error of failures) {
            logger.log("error", "Could not push a reminder", { error });
          }
        });
    }
  },
);
const files = new FileService(
  store,
  new DiskBlobs(path.join(config.dataDir, "files")),
  systemClock,
);
const auth = new AuthService(store, systemClock, (userId) => {
  workspace.initialize(userId);
});

const housekeeping = (): void => {
  auth.cleanUp();
  reminders.removeOld();
  const purged = workspace.purgeExpiredTrash();
  if (purged > 0) {
    logger.log("info", "Purged expired trash", { purged });
  }
  files
    .removeUnused((userId) => workspace.attachmentIds(userId))
    .then((removed) => {
      if (removed > 0) {
        logger.log("info", "Removed unused files", { removed });
      }
    })
    .catch((error: unknown) => {
      logger.log("error", "Could not remove unused files", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
};
housekeeping();
setInterval(housekeeping, HOUSEKEEPING_MS).unref();

const checkReminders = (): void => {
  try {
    reminders.check();
  } catch (error: unknown) {
    logger.log("error", "Could not check reminders", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
checkReminders();
setInterval(checkReminders, REMINDERS_MS).unref();

const app = createApp({
  auth,
  workspace,
  files,
  push,
  logger,
  webDir: config.webDir,
  secureCookies: config.secureCookies,
  version,
});
const server = serve(
  { fetch: app.fetch, hostname: config.host, port: config.port },
  (info) => {
    logger.log("info", "Waymark is listening", {
      url: `http://${config.host}:${String(info.port)}`,
      dataDir: config.dataDir,
      version,
    });
  },
);

const shutdown = (): void => {
  server.close(() => {
    store.close();
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
