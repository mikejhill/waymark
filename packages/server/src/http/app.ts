/** @file The HTTP API and static web app, built on Hono. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";
import { ActivityText, type ActivityEvent } from "@waymark/core";
import { decodeCommand, type Command } from "@waymark/sync";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";

import { API_PATH, publicApi, type ApiService } from "../api/index.ts";
import { MAX_ARCHIVE_BYTES, type ArchiveService } from "../archive/index.ts";
import type {
  AuthService,
  Place,
  NewSession,
  SecurityEvent,
  SessionUser,
} from "../auth/index.ts";
import type { BackupService } from "../backups/index.ts";
import type { FeedService } from "../feed/index.ts";
import { MAX_FILE_BYTES, type FileService } from "../files/index.ts";
import type { HistoryService } from "../history/index.ts";
import type { InboundService } from "../inbound/index.ts";
import type { MailService } from "../mail/index.ts";
import type { PeopleService } from "../people/index.ts";
import type { PushService, PushSubscription } from "../push/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { Logger } from "../shared/logger.ts";
import type { SharingService } from "../sharing/index.ts";
import type { TokenService } from "../tokens/index.ts";
import type { WebhookService } from "../webhooks/index.ts";
import type { CommandResult, WorkspaceService } from "../workspace/index.ts";
import {
  ACCOUNT_PATH,
  accountRoutes,
  RECOVERY_EMAIL_PATH,
  resetRoutes,
  TWO_STEP_PATH,
} from "./account-routes.ts";
import {
  jsonBody,
  listField,
  placeOf,
  stringField,
  type App,
  type AppContext,
  type Variables,
} from "./request.ts";

/** What the app needs from the rest of the server. */
export interface AppDependencies {
  readonly api: ApiService;
  readonly tokens: TokenService;
  readonly webhooks: WebhookService;
  readonly inbound: InboundService;
  readonly archive: ArchiveService;
  readonly backups: BackupService;
  readonly auth: AuthService;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly push: PushService;
  readonly mail: MailService;
  readonly feed: FeedService;
  readonly people: PeopleService;
  readonly sharing: SharingService;
  readonly history: HistoryService;
  readonly logger: Logger;
  readonly webDir: string | null;
  readonly secureCookies: boolean;
  /** Tell browsers to use nothing but HTTPS for this host from now on. */
  readonly strictTransport: boolean;
  /** Whether requests come through a proxy that says where they are from. */
  readonly behindProxy: boolean;
  readonly version: string;
}

/**
 * The name of the session cookie. Browsers take a `__Host-` cookie only over HTTPS and only from this
 * host, and one from before HTTPS, which they would still send in the open, no longer signs in.
 */
function sessionCookie(deps: AppDependencies): string {
  return deps.secureCookies ? "__Host-waymark_session" : "waymark_session";
}
const CLIENT_HEADER = "x-waymark-client";
const MAX_BATCH = 500;
const FILES_PATH = "/api/files";
const PUSH_PATH = "/api/push";
const MAIL_PATH = "/api/mail";
const FEED_PATH = "/api/feed";
const PEOPLE_PATH = "/api/people";
const MEMBERS_PATH = "/api/members";
const HISTORY_PATH = "/api/history";
const PROGRESS_PATH = "/api/progress";
const EXPORT_PATH = "/api/export";
const IMPORT_PATH = "/api/import";
const BACKUPS_PATH = "/api/backups";
const TOKENS_PATH = "/api/tokens";
const WEBHOOKS_PATH = "/api/webhooks";
const INBOUND_PATH = "/api/inbound";

/** Media types a browser may show in the page; every other file downloads. */
const INLINE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
]);

/** Decode the percent-encoded file name header. */
function fileName(header: string | undefined): string {
  try {
    return decodeURIComponent(header ?? "");
  } catch {
    throw new HttpError(400, "badRequest", "Percent-encode x-file-name");
  }
}

/** The headers that serve a stored file safely. */
function fileHeaders(
  name: string,
  type: string,
  etag: string,
): Record<string, string> {
  const inline = INLINE_TYPES.has(type);
  return {
    "content-type": inline ? type : "application/octet-stream",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    // Asked for again each time, so that leaving a project or signing out counts at once.
    "cache-control": "private, no-cache",
    etag,
    "content-security-policy": "default-src 'none'; sandbox",
  };
}

/**
 * Whether the account signed in is the one the page belongs to. Another tab can sign in as
 * someone else, and this one must not go on in their name. A link names the account in its
 * address, because it cannot send a header.
 */
function isMeant(context: Context, user: SessionUser | null): boolean {
  const meant =
    context.req.header("x-waymark-user") ?? context.req.query("account");
  return meant === undefined || user === null || meant === user.id;
}

/** Read `name` and `password` strings from a credentials body. */
function credentials(body: unknown): { name: string; password: string } {
  if (
    typeof body !== "object" ||
    body === null ||
    !("name" in body) ||
    !("password" in body)
  ) {
    throw new HttpError(400, "badRequest", "Send a name and a password");
  }
  const { name, password } = body;
  if (typeof name !== "string" || typeof password !== "string") {
    throw new HttpError(400, "badRequest", "Send a name and a password");
  }
  return { name, password };
}

/** A command as it was sent: decoded, or why it cannot be. */
type Sent =
  | { readonly id: string; readonly command: Command }
  | { readonly id: string; readonly command: null; readonly error: string };

/** Decode one command. Only one without an id fails the batch: the others can be told apart. */
function sentCommand(item: unknown, index: number): Sent {
  const decoded = decodeCommand(item);
  if (decoded.ok) {
    return { id: decoded.command.id, command: decoded.command };
  }
  if (
    typeof item === "object" &&
    item !== null &&
    "id" in item &&
    typeof item.id === "string"
  ) {
    return { id: item.id, command: null, error: decoded.error };
  }
  throw new HttpError(
    400,
    "badRequest",
    `Command ${String(index)} is invalid: ${decoded.error}`,
  );
}

/** Apply a batch, rejecting the invalid commands without holding up the rest. */
function applySent(
  workspace: WorkspaceService,
  userId: string,
  batch: readonly Sent[],
): CommandResult[] {
  const applied = workspace.apply(
    userId,
    batch.flatMap(({ command }) => command ?? []),
  );
  return batch.flatMap((sent) =>
    sent.command === null
      ? [{ id: sent.id, status: "rejected" as const, error: sent.error }]
      : applied.splice(0, 1),
  );
}

/** Decode a command batch. */
function commandBatch(body: unknown): Sent[] {
  if (
    typeof body !== "object" ||
    body === null ||
    !("commands" in body) ||
    !Array.isArray(body.commands)
  ) {
    throw new HttpError(400, "badRequest", "Send { commands: [...] }");
  }
  const raw: unknown[] = body.commands;
  if (raw.length > MAX_BATCH) {
    throw new HttpError(
      400,
      "badRequest",
      `Send at most ${String(MAX_BATCH)} commands at once`,
    );
  }
  return raw.map(sentCommand);
}

/** Read a non-negative integer query parameter. */
function revisionParam(value: string | undefined): number {
  const rev = Number(value ?? "0");
  if (!Number.isInteger(rev) || rev < 0) {
    throw new HttpError(400, "badRequest", "Send a whole number");
  }
  return rev;
}

/** Add the routes that manage push notifications for a device. */
function pushRoutes(app: App, push: PushService): void {
  /** The browser subscription in a request. */
  const subscriptionIn = async (
    context: AppContext,
  ): Promise<PushSubscription> => {
    const body = await jsonBody(context);
    return {
      endpoint: stringField(body, "endpoint"),
      p256dh: stringField(body, "p256dh"),
      auth: stringField(body, "auth"),
    };
  };

  app.get(PUSH_PATH, (context) =>
    context.json({ publicKey: push.publicKey() }),
  );

  app.post(`${PUSH_PATH}/subscribe`, async (context) => {
    const subscription = await subscriptionIn(context);
    push.subscribe(context.get("signedIn").session, subscription);
    return context.json({ subscribed: true });
  });

  app.post(`${PUSH_PATH}/renew`, async (context) => {
    const subscription = await subscriptionIn(context);
    const subscribed = push.renew(
      context.get("signedIn").session,
      subscription,
    );
    return context.json({ subscribed });
  });

  app.post(`${PUSH_PATH}/unsubscribe`, async (context) => {
    const endpoint = stringField(await jsonBody(context), "endpoint");
    push.unsubscribe(context.get("user").id, endpoint);
    return context.json({ subscribed: false });
  });

  app.post(`${PUSH_PATH}/test`, async (context) => {
    const [failure] = await push.send(context.get("user").id, {
      title: "Notifications Work",
      body: "Reminders will look like this.",
      taskId: null,
      tag: "test",
    });
    if (failure !== undefined) {
      throw new HttpError(502, "unavailable", failure);
    }
    return context.json({ sent: true });
  });
}

/** Add the routes that say whether email works and try it. */
function mailRoutes(app: App, mail: MailService): void {
  app.get(MAIL_PATH, (context) =>
    context.json({ configured: mail.configured }),
  );

  app.post(`${MAIL_PATH}/test`, async (context) => {
    await mail.test(context.get("user").id);
    return context.json({ sent: true });
  });
}

/** Do something that gives lasting access, and note it with the account, or do neither. */
function noted<T>(
  context: AppContext,
  auth: AuthService,
  event: SecurityEvent,
  work: () => T,
): T {
  return auth.noting(
    context.get("signedIn"),
    event,
    context.get("place"),
    work,
  );
}

/** Add the routes that manage the calendar feed, and the one calendar apps read. */
function feedRoutes(app: App, feed: FeedService, auth: AuthService): void {
  app.get(FEED_PATH, (context) =>
    context.json({ active: feed.active(context.get("user").id) }),
  );

  app.post(FEED_PATH, (context) =>
    context.json({
      path: `/feeds/${noted(context, auth, "feedMade", () =>
        feed.create(context.get("user").id),
      )}.ics`,
    }),
  );

  app.post(`${FEED_PATH}/remove`, (context) => {
    feed.remove(context.get("user").id);
    return context.json({ active: false });
  });

  app.get("/feeds/:file", (context) => {
    const calendar = feed.read(context.req.param("file").replace(/\.ics$/, ""));
    if (calendar === null) {
      throw new HttpError(404, "notFound", "No such feed");
    }
    return context.body(calendar, 200, {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, no-cache",
    });
  });
}

/** Add the routes that list, invite, and remove people. */
function peopleRoutes(
  app: App,
  people: PeopleService,
  auth: AuthService,
): void {
  app.get(PEOPLE_PATH, (context) =>
    context.json({ people: people.list(context.get("user").id) }),
  );

  app.post(`${PEOPLE_PATH}/two-step-off`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    auth.turnOffTwoStep(context.get("signedIn"), id, context.get("place"));
    return context.json({ on: false });
  });

  app.post(`${PEOPLE_PATH}/reset`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    return context.json({
      token: auth.makeReset(context.get("signedIn"), id, context.get("place")),
    });
  });

  app.post(`${PEOPLE_PATH}/invite`, (context) =>
    context.json({ token: people.invite(context.get("user").id) }),
  );

  app.post(`${PEOPLE_PATH}/remove`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    await people.remove(context.get("user").id, id);
    return context.json({ removed: true });
  });
}

/** Add the routes that manage who shares a project. */
function sharingRoutes(app: App, sharing: SharingService): void {
  app.post(`${MEMBERS_PATH}/add`, async (context) => {
    const body = await jsonBody(context);
    sharing.add(
      context.get("user").id,
      stringField(body, "projectId"),
      stringField(body, "userId"),
      stringField(body, "role"),
    );
    return context.json({ shared: true });
  });

  app.post(`${MEMBERS_PATH}/role`, async (context) => {
    const body = await jsonBody(context);
    sharing.setRole(
      context.get("user").id,
      stringField(body, "projectId"),
      stringField(body, "userId"),
      stringField(body, "role"),
    );
    return context.json({ changed: true });
  });

  app.post(`${MEMBERS_PATH}/remove`, async (context) => {
    const body = await jsonBody(context);
    sharing.remove(
      context.get("user").id,
      stringField(body, "projectId"),
      stringField(body, "userId"),
    );
    return context.json({ removed: true });
  });
}

/** Read an event name, or null when none is asked for. */
function eventParam(value: string | undefined): ActivityEvent | null {
  if (value === undefined) {
    return null;
  }
  if (!ActivityText.isEvent(value)) {
    throw new HttpError(400, "badRequest", "No such event");
  }
  return value;
}

/** Add the route that reads the history. */
function historyRoutes(app: App, history: HistoryService): void {
  app.get(HISTORY_PATH, (context) => {
    const query = (name: string): string | undefined => context.req.query(name);
    const before = query("before");
    return context.json(
      history.read(context.get("user").id, {
        projectId: query("project") ?? null,
        taskId: query("task") ?? null,
        actorId: query("actor") ?? null,
        event: eventParam(query("event")),
        before: before === undefined ? null : revisionParam(before),
      }),
    );
  });
}

/** Add the route that counts completed tasks. */
function progressRoutes(app: App, history: HistoryService): void {
  app.get(PROGRESS_PATH, (context) =>
    context.json({ days: history.completions(context.get("user").id) }),
  );
}

/** A response body that asks for the next piece only when the last one is on its way. */
function streamOf(pieces: AsyncGenerator<Uint8Array>): ReadableStream {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await pieces.next();
      if (next.done === true) {
        controller.close();
      } else {
        controller.enqueue(next.value);
      }
    },
    async cancel() {
      await pieces.return(undefined);
    },
  });
}

/** Add the routes that take everything out of an account, and add it to one. */
function archiveRoutes(app: App, archive: ArchiveService): void {
  app.get(EXPORT_PATH, (context) =>
    context.body(streamOf(archive.export(context.get("user").id)), 200, {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="waymark-export.zip"',
      "cache-control": "no-store",
    }),
  );

  app.post(IMPORT_PATH, async (context) => {
    const bytes = new Uint8Array(await context.req.arrayBuffer());
    // Without a name it is taken for an export.
    const name = fileName(context.req.header("x-file-name"));
    return context.json(
      await archive.import(context.get("user").id, name, bytes),
    );
  });
}

/** Read how many days a token is to work: null when it goes on, undefined when it is not said. */
function daysField(body: unknown): number | null | undefined {
  const days =
    typeof body === "object" && body !== null && "days" in body
      ? body.days
      : undefined;
  if (days !== undefined && days !== null && typeof days !== "number") {
    throw new HttpError(400, "badRequest", "Send days as a number");
  }
  return days;
}

/** Add the routes that manage the tokens other programs use. */
function tokenRoutes(app: App, tokens: TokenService, auth: AuthService): void {
  app.get(TOKENS_PATH, (context) =>
    context.json({ tokens: tokens.list(context.get("user").id) }),
  );

  app.post(TOKENS_PATH, async (context) => {
    const body = await jsonBody(context);
    const secret = noted(context, auth, "tokenMade", () =>
      tokens.create(
        context.get("user").id,
        stringField(body, "name"),
        stringField(body, "access"),
        daysField(body),
      ),
    );
    return context.json({ secret });
  });

  app.post(`${TOKENS_PATH}/revoke`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    tokens.revoke(context.get("user").id, id);
    return context.json({ revoked: true });
  });
}

/** Add the routes that manage webhooks. */
function webhookRoutes(
  app: App,
  webhooks: WebhookService,
  auth: AuthService,
): void {
  app.get(WEBHOOKS_PATH, (context) =>
    context.json({ webhooks: webhooks.list(context.get("user").id) }),
  );

  app.post(WEBHOOKS_PATH, async (context) => {
    const body = await jsonBody(context);
    const secret = noted(context, auth, "webhookMade", () =>
      webhooks.create(
        context.get("user").id,
        stringField(body, "url"),
        listField(body, "topics"),
      ),
    );
    return context.json({ secret });
  });

  app.post(`${WEBHOOKS_PATH}/remove`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    webhooks.remove(context.get("user").id, id);
    return context.json({ removed: true });
  });

  app.post(`${WEBHOOKS_PATH}/resume`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    webhooks.resume(context.get("user").id, id);
    return context.json({ resumed: true });
  });

  app.post(`${WEBHOOKS_PATH}/test`, async (context) => {
    const id = stringField(await jsonBody(context), "id");
    await webhooks.test(context.get("user").id, id);
    return context.json({ sent: true });
  });
}

/** Add the routes that manage the addresses that turn email into tasks. */
function inboundRoutes(app: App, inbound: InboundService): void {
  app.get(INBOUND_PATH, (context) =>
    context.json({
      configured: inbound.configured,
      addresses: inbound.list(context.get("user").id),
    }),
  );

  app.post(INBOUND_PATH, async (context) => {
    const projectId = stringField(await jsonBody(context), "projectId");
    inbound.create(context.get("user").id, projectId);
    return context.json({ created: true });
  });

  app.post(`${INBOUND_PATH}/remove`, async (context) => {
    const address = stringField(await jsonBody(context), "address");
    inbound.remove(context.get("user").id, address);
    return context.json({ removed: true });
  });

  app.post(`${INBOUND_PATH}/check`, async (context) => {
    try {
      await inbound.check();
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        throw error;
      }
      throw new HttpError(
        502,
        "unavailable",
        "The mailbox could not be read; the server log says why",
      );
    }
    return context.json({ checked: true });
  });
}

/** Add the routes that list backups and make one, which are for the owner. */
function backupRoutes(app: App, backups: BackupService): void {
  app.use(BACKUPS_PATH, async (context, next) => {
    if (!context.get("user").owner) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can see and make backups",
      );
    }
    await next();
  });

  app.get(BACKUPS_PATH, async (context) =>
    context.json(await backups.report()),
  );

  app.post(BACKUPS_PATH, async (context) => {
    await backups.make();
    return context.json(await backups.report());
  });
}

/** Add the API routes. */
function apiRoutes(app: App, deps: AppDependencies): void {
  const setSession = (context: Context, session: NewSession): void => {
    setCookie(context, sessionCookie(deps), session.token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: deps.secureCookies,
      path: "/",
      expires: session.expiresAt,
    });
  };
  const startSession = (context: Context, session: NewSession): Response => {
    setSession(context, session);
    return context.json({
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
    });
  };

  /** Try to sign someone in, and log when that is refused. */
  const loggingRefusals = async <T>(
    { address }: Place,
    work: () => T | Promise<T>,
  ): Promise<T> => {
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        // Not the name: people type their password there by mistake.
        deps.logger.log("warn", "Sign-in refused", {
          address,
          status: error.status,
        });
      }
      throw error;
    }
  };

  app.get("/api/health", (context) =>
    context.json({ status: "ok", version: deps.version }),
  );

  app.use("/api/*", async (context: AppContext, next) => {
    context.set("place", placeOf(context, deps.behindProxy));
    await next();
  });

  app.get("/api/session", (context) => {
    const token = getCookie(context, sessionCookie(deps));
    const signedIn = deps.auth.authenticate(token, context.get("place"));
    return context.json({
      setupRequired: deps.auth.setupRequired(),
      resetsByEmail: deps.auth.resetsByEmail,
      user: signedIn?.user ?? null,
      expiresAt: signedIn?.session.expiresAt ?? null,
    });
  });

  app.post("/api/setup", async (context) => {
    const { name, password } = credentials(await jsonBody(context));
    return startSession(
      context,
      await deps.auth.setup(name, password, context.get("place")),
    );
  });

  app.post("/api/join", async (context) => {
    const body = await jsonBody(context);
    const { name, password } = credentials(body);
    const token = stringField(body, "token");
    return startSession(
      context,
      await deps.auth.join(token, name, password, context.get("place")),
    );
  });

  app.post("/api/sign-in", async (context) => {
    const { name, password } = credentials(await jsonBody(context));
    const place = context.get("place");
    const next = await loggingRefusals(place, async () =>
      deps.auth.signIn(name, password, place),
    );
    return "challenge" in next
      ? context.json(next)
      : startSession(context, next);
  });

  app.post("/api/sign-in/code", async (context) => {
    const body = await jsonBody(context);
    const challenge = stringField(body, "challenge");
    const code = stringField(body, "code");
    const place = context.get("place");
    return startSession(
      context,
      await loggingRefusals(place, () =>
        deps.auth.signInWithCode(challenge, code, place),
      ),
    );
  });

  resetRoutes(app, deps.auth);

  app.post("/api/sign-out", (context) => {
    const token = getCookie(context, sessionCookie(deps));
    const signedIn = deps.auth.authenticate(token, context.get("place"));
    if (isMeant(context, signedIn?.user ?? null)) {
      deps.auth.signOut(token);
      deleteCookie(context, sessionCookie(deps), {
        path: "/",
        secure: deps.secureCookies,
      });
    }
    return context.json({ signedOut: true });
  });

  const signedIn = async (
    context: Context<{ Variables: Variables }>,
    next: () => Promise<void>,
  ): Promise<void> => {
    const found = deps.auth.authenticate(
      getCookie(context, sessionCookie(deps)),
      context.get("place"),
    );
    if (found === null) {
      throw new HttpError(401, "unauthorized", "Sign in to continue");
    }
    if (!isMeant(context, found.user)) {
      throw new HttpError(401, "unauthorized", "Someone else signed in");
    }
    context.set("user", found.user);
    context.set("signedIn", found);
    await next();
  };
  /** For steps that give lasting access: the password must have been given lately. */
  const confirmed = async (
    context: AppContext,
    next: () => Promise<void>,
  ): Promise<void> => {
    if (context.req.method === "POST") {
      deps.auth.requireConfirmed(context.get("signedIn"));
    }
    await next();
  };
  app.use(`${ACCOUNT_PATH}/*`, signedIn);
  app.use(`${TWO_STEP_PATH}/*`, confirmed);
  app.use(`${RECOVERY_EMAIL_PATH}/*`, confirmed);
  accountRoutes(app, deps.auth, setSession);
  app.use("/api/sync/*", signedIn, async (context, next) => {
    // A page from before the server was updated does not say whose changes it sends. It keeps
    // them, and shows this.
    const { req } = context;
    if (
      req.header("x-waymark-client") === "web" &&
      req.header("x-waymark-user") === undefined
    ) {
      throw new HttpError(
        409,
        "conflict",
        "Waymark was updated; reload this page",
      );
    }
    await next();
  });
  app.use(FILES_PATH, signedIn);
  app.use(`${FILES_PATH}/*`, signedIn);
  app.use(PUSH_PATH, signedIn);
  app.use(`${PUSH_PATH}/*`, signedIn);
  pushRoutes(app, deps.push);
  app.use(MAIL_PATH, signedIn);
  app.use(`${MAIL_PATH}/*`, signedIn);
  mailRoutes(app, deps.mail);
  app.use(FEED_PATH, signedIn, confirmed);
  app.use(`${FEED_PATH}/*`, signedIn);
  feedRoutes(app, deps.feed, deps.auth);
  app.use(PEOPLE_PATH, signedIn);
  app.use(`${PEOPLE_PATH}/*`, signedIn, confirmed);
  peopleRoutes(app, deps.people, deps.auth);
  app.use(`${MEMBERS_PATH}/*`, signedIn);
  sharingRoutes(app, deps.sharing);
  app.use(HISTORY_PATH, signedIn);
  historyRoutes(app, deps.history);
  app.use(PROGRESS_PATH, signedIn);
  progressRoutes(app, deps.history);
  app.use(EXPORT_PATH, signedIn);
  app.use(IMPORT_PATH, signedIn);
  archiveRoutes(app, deps.archive);
  app.use(BACKUPS_PATH, signedIn);
  backupRoutes(app, deps.backups);
  app.use(TOKENS_PATH, signedIn, confirmed);
  app.use(`${TOKENS_PATH}/*`, signedIn);
  tokenRoutes(app, deps.tokens, deps.auth);
  app.use(WEBHOOKS_PATH, signedIn, confirmed);
  app.use(`${WEBHOOKS_PATH}/*`, signedIn);
  webhookRoutes(app, deps.webhooks, deps.auth);
  app.use(INBOUND_PATH, signedIn);
  app.use(`${INBOUND_PATH}/*`, signedIn);
  inboundRoutes(app, deps.inbound);

  app.post(FILES_PATH, async (context) => {
    const bytes = new Uint8Array(await context.req.arrayBuffer());
    const attachment = await deps.files.save(
      context.get("user").id,
      fileName(context.req.header("x-file-name")),
      context.req.header("content-type") ?? "",
      bytes,
    );
    return context.json({ attachment });
  });

  app.get(`${FILES_PATH}/:id`, async (context) => {
    const { file, bytes } = await deps.files.open(
      context.get("user").id,
      context.req.param("id"),
      deps.workspace.attachmentIds(context.get("user").id),
    );
    // A stored file never changes, so its id says which version it is.
    const etag = `"${file.id}"`;
    const headers = fileHeaders(file.name, file.type, etag);
    return context.req.header("if-none-match") === etag
      ? context.body(null, 304, headers)
      : context.body(new Uint8Array(bytes), 200, headers);
  });

  app.get("/api/sync/changes", (context) => {
    const since = revisionParam(context.req.query("since"));
    return context.json(
      deps.workspace.changesSince(
        context.get("user").id,
        since,
        context.req.query("epoch"),
      ),
    );
  });

  app.post("/api/sync/commands", async (context) => {
    const commands = commandBatch(await jsonBody(context));
    const since = revisionParam(context.req.query("since"));
    const userId = context.get("user").id;
    const epoch = context.req.query("epoch");
    // A device that last saw the server before a backup was restored starts over first. It
    // keeps what got no result, and sends it again on top of what is here now.
    const results =
      epoch === deps.workspace.epoch() || (epoch === undefined && since === 0)
        ? applySent(deps.workspace, userId, commands)
        : [];
    return context.json({
      results,
      ...deps.workspace.changesSince(userId, since, epoch),
    });
  });

  app.all("/api/*", () => {
    throw new HttpError(404, "notFound", "No such API route");
  });
}

/** Serve the built web app, falling back to index.html for client-side routes. */
function webRoutes(app: App, webDir: string): void {
  const root = path.relative(process.cwd(), webDir);
  app.use("/*", serveStatic({ root }));
  // A page from before an update can ask for files that are gone; the page is no answer.
  app.get("/assets/*", () => {
    throw new HttpError(404, "notFound", "No such file");
  });
  app.get("*", async (context) => {
    const html = await readFile(path.join(webDir, "index.html"), "utf8");
    return context.html(html);
  });
}

/** Build the application. */
export function createApp(deps: AppDependencies): App {
  const app: App = new Hono<{ Variables: Variables }>();

  app.use(
    "*",
    secureHeaders({
      strictTransportSecurity: deps.strictTransport,
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
      permissionsPolicy: {
        camera: [],
        geolocation: [],
        microphone: [],
        payment: [],
        usb: [],
      },
    }),
  );
  app.use("/api/*", async (context, next) => {
    await next();
    // Answers are someone's own, so nothing on the way or on the disk keeps them.
    if (!context.res.headers.has("cache-control")) {
      context.header("cache-control", "no-store");
    }
  });
  const smallBodies = bodyLimit({ maxSize: 2 * 1024 * 1024 });
  const fileBodies = bodyLimit({ maxSize: MAX_FILE_BYTES });
  const archiveBodies = bodyLimit({ maxSize: MAX_ARCHIVE_BYTES });
  const limitFor = (path: string): typeof smallBodies => {
    switch (path) {
      case FILES_PATH:
        return fileBodies;
      case IMPORT_PATH:
        return archiveBodies;
      default:
        return smallBodies;
    }
  };
  app.use(
    "/api/*",
    async (context: Context<{ Variables: Variables }, string>, next) =>
      limitFor(context.req.path)(context, next),
  );
  app.use("/api/*", async (context, next) => {
    // Browsers cannot send this header cross-site without a CORS preflight, which this server never allows.
    if (
      // A token is never sent by a browser on its own, so it needs no such proof.
      !context.req.path.startsWith(`${API_PATH}/`) &&
      context.req.method !== "GET" &&
      context.req.header(CLIENT_HEADER) === undefined
    ) {
      throw new HttpError(403, "forbidden", `Send the ${CLIENT_HEADER} header`);
    }
    await next();
  });

  app.onError((error, context) => {
    if (error instanceof HttpError) {
      if (error.retryAfter !== null) {
        context.header("retry-after", String(error.retryAfter));
      }
      return context.json(
        { error: { code: error.code, message: error.message } },
        error.status,
      );
    }
    deps.logger.log("error", "Unhandled error", {
      path: context.req.path,
      error: error.stack ?? error.message,
    });
    return context.json(
      {
        error: {
          code: "internal",
          message: "Something went wrong on the server",
        },
      },
      500,
    );
  });

  app.route(API_PATH, publicApi(deps.api, deps.tokens, deps.version));
  apiRoutes(app, deps);
  if (deps.webDir !== null) {
    webRoutes(app, deps.webDir);
  }
  return app;
}
