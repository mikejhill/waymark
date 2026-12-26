#!/usr/bin/env node
/** @file Composition root: read configuration, open storage, and serve HTTPS. */

import { createServer, Server as HttpsServer } from "node:https";
import { createRequire } from "node:module";
import path from "node:path";

import { serve } from "@hono/node-server";
import { NewsText, type Notification } from "@waymark/core";

import { ApiService } from "./api/index.ts";
import { ArchiveService } from "./archive/index.ts";
import { AuthService } from "./auth/index.ts";
import { BackupService } from "./backups/index.ts";
import { FeedService } from "./feed/index.ts";
import { DiskBlobs, FileService } from "./files/index.ts";
import { HistoryService } from "./history/index.ts";
import { createApp } from "./http/index.ts";
import { ImapMailbox, InboundService } from "./inbound/index.ts";
import { MailService, SmtpSender } from "./mail/index.ts";
import { PeopleService } from "./people/index.ts";
import { PushService, WebPushSender } from "./push/index.ts";
import { ReminderService } from "./reminders/index.ts";
import { systemClock } from "./shared/clock.ts";
import { loadConfig } from "./shared/config.ts";
import { Logger } from "./shared/logger.ts";
import { SharingService } from "./sharing/index.ts";
import { SqliteStore } from "./store/index.ts";
import { fingerprint, TlsFiles, type LoadedPair } from "./tls/index.ts";
import { TokenService } from "./tokens/index.ts";
import { HttpWebhookSender, WebhookService } from "./webhooks/index.ts";
import { WorkspaceService, type Deliver } from "./workspace/index.ts";

const HOUSEKEEPING_MS = 6 * 60 * 60 * 1000;
const BACKUP_CHECK_MS = 60 * 60 * 1000;
const CERTIFICATE_MS = 60 * 1000;
const REMINDERS_MS = 5 * 1000;
const WEBHOOKS_MS = 10 * 1000;
const INBOUND_MS = 60 * 1000;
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
const mail = new MailService(
  config.smtp === null
    ? null
    : new SmtpSender(config.smtp.url, config.smtp.from),
  workspace,
  systemClock,
  config.publicUrl,
  (error) => {
    logger.log("error", "Could not send email", { error });
  },
);

const webhooks = new WebhookService(
  store,
  workspace,
  new HttpWebhookSender(),
  systemClock,
);
workspace.onActivity((actorId, entries) => {
  webhooks.happened(actorId, entries);
});

/** Send webhook messages that are due another try. */
const flushWebhooks = (): void => {
  webhooks.flush().catch((error: unknown) => {
    logger.log("error", "Could not send webhooks", {
      error: error instanceof Error ? error.message : String(error),
    });
  });
};
flushWebhooks();
setInterval(flushWebhooks, WEBHOOKS_MS).unref();

/** Push a notification to the user's devices; failures are logged, not retried. */
const deliver = async (
  userId: string,
  notification: Notification,
): Promise<void> => {
  const { id, title, taskId } = notification;
  const body = NewsText.of(notification) ?? (taskId === null ? "" : "Reminder");
  const failures = await push.send(userId, { title, body, taskId, tag: id });
  for (const error of failures) {
    logger.log("error", "Could not push a notification", { error });
  }
};
const deliverAll: Deliver = (userId, notifications) => {
  for (const notification of notifications) {
    void deliver(userId, notification);
    void mail.deliver(userId, notification);
  }
};
workspace.onNews(deliverAll);
const reminders = new ReminderService(
  store,
  workspace,
  systemClock,
  (userId, notifications) => {
    deliverAll(userId, notifications);
    webhooks.reminded(userId, notifications);
  },
);
const filesDir = path.join(config.dataDir, "files");
const files = new FileService(store, new DiskBlobs(filesDir), systemClock);
const backups = new BackupService(
  store,
  { filesDir, ...config.backups },
  systemClock,
  (files) => {
    logger.log("error", "Attached files are missing from the backup", {
      files,
    });
  },
);
/** Log what went wrong with an alert or a recovery email. */
const alertFailed = (error: unknown): void => {
  logger.log("error", "Could not send an alert", {
    error: error instanceof Error ? error.message : String(error),
  });
};
const auth = new AuthService(store, systemClock, {
  initialize: (userId) => {
    workspace.initialize(userId);
  },
  overHttps: config.secureCookies,
  recoveryMail: mail,
  onError: alertFailed,
  sendAlert: (userId, { title, body }, devices) => {
    push
      .send(userId, { title, body, taskId: null, tag: title }, devices)
      .then((failures) => {
        failures.forEach(alertFailed);
      })
      .catch(alertFailed);
    mail
      .alert(userId, title, body, store.recoveryAddress(userId))
      .catch(alertFailed);
  },
});

const housekeeping = (): void => {
  auth.cleanUp();
  reminders.removeOld();
  const purged = workspace.purgeExpiredTrash();
  if (purged > 0) {
    logger.log("info", "Purged expired trash", { purged });
  }
  const forgotten = workspace.forgetOldChanges();
  if (forgotten > 0) {
    logger.log("info", "Forgot old changes", { forgotten });
  }
  files
    .removeUnused(workspace.filesInUse())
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

const checkBackups = (): void => {
  backups
    .check()
    .then((backup) => {
      if (backup !== null) {
        logger.log("info", "Made a backup", { name: backup.name });
      }
    })
    .catch((error: unknown) => {
      logger.log("error", "Could not make a backup", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
};
checkBackups();
setInterval(checkBackups, BACKUP_CHECK_MS).unref();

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

const sharing = new SharingService(store, workspace, systemClock);
const history = new HistoryService(store, workspace);
const api = new ApiService(store, workspace, systemClock);
const inbound = new InboundService(
  { store, workspace, api, files },
  systemClock,
  config.inbound === null
    ? null
    : {
        mailbox: new ImapMailbox(config.inbound.url),
        pattern: config.inbound.pattern,
      },
  (error) => {
    logger.log("error", "Could not add a task from an email", { error });
  },
);

let mailProblem = "";
/** Read new email; a problem that lasts is logged once, not every minute. */
const checkInbound = (): void => {
  inbound.check().then(
    () => {
      mailProblem = "";
    },
    (error: unknown) => {
      const problem = error instanceof Error ? error.message : String(error);
      if (problem !== mailProblem) {
        logger.log("error", "Could not read the mailbox", { error: problem });
      }
      mailProblem = problem;
    },
  );
};
if (inbound.configured) {
  checkInbound();
  setInterval(checkInbound, INBOUND_MS).unref();
}

const app = createApp({
  history,
  api,
  inbound,
  tokens: new TokenService(store, systemClock),
  webhooks,
  archive: new ArchiveService(store, workspace, files, history, systemClock),
  backups,
  auth,
  workspace,
  files,
  push,
  mail,
  feed: new FeedService(store, workspace, systemClock, config.publicUrl),
  people: new PeopleService(store, workspace, files, sharing, systemClock),
  sharing,
  logger,
  webDir: config.webDir,
  secureCookies: config.secureCookies,
  behindProxy: config.behindProxy,
  // Not with a certificate of its own making, which would bind every other site on the same host
  // to HTTPS; and behind a proxy, that is for the proxy to say.
  strictTransport: config.tls?.kind === "files",
  version,
});

const tls = config.tls === null ? null : new TlsFiles(config.tls, systemClock);
/** Read the certificate, or make one, and say so: a new one has to be trusted again. */
const loadPair = (files: TlsFiles): LoadedPair => {
  const pair = files.load();
  if (pair.made) {
    logger.log("info", "Made a self-signed certificate", {
      file: files.certFile,
      fingerprint: fingerprint(pair.cert),
    });
  }
  return pair;
};
const pair = tls === null ? null : loadPair(tls);
if (pair === null) {
  logger.log("warn", "Serving plain HTTP, because WAYMARK_PLAIN_HTTP is set");
}
const server = serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
    ...(pair === null
      ? {}
      : {
          createServer,
          serverOptions: { cert: pair.cert, key: pair.key },
        }),
  },
  (info) => {
    logger.log("info", "Waymark is listening", {
      url: `${pair === null ? "http" : "https"}://${config.host}:${String(info.port)}`,
      dataDir: config.dataDir,
      version,
      // What the command line client asks to compare.
      ...(pair === null ? {} : { fingerprint: fingerprint(pair.cert) }),
    });
  },
);

if (tls !== null && server instanceof HttpsServer) {
  // A renewed certificate is taken up without a restart, and before the health check misses it.
  let served = pair;
  let problem = "";
  setInterval(() => {
    try {
      const next = loadPair(tls);
      if (next.cert !== served?.cert || next.key !== served.key) {
        server.setSecureContext({ cert: next.cert, key: next.key });
        served = next;
        logger.log("info", "Took up a new certificate", {
          fingerprint: fingerprint(next.cert),
        });
      }
      problem = "";
    } catch (error: unknown) {
      const now = error instanceof Error ? error.message : String(error);
      if (now !== problem) {
        logger.log("error", "Could not renew the certificate", { error: now });
      }
      problem = now;
    }
  }, CERTIFICATE_MS).unref();
}

const shutdown = (): void => {
  server.close(() => {
    store.close();
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
