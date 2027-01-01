/** @file The HTTP API and static web app, built on Hono. */

import { Hono } from "hono";

import { API_PATH, PublicApi, type ApiService } from "../api/index.ts";
import type { ArchiveService } from "../archive/index.ts";
import type { AssistService } from "../assist/index.ts";
import type { AuthService } from "../auth/index.ts";
import type { BackupService } from "../backups/index.ts";
import type { FeedService } from "../feed/index.ts";
import type { FileService } from "../files/index.ts";
import type { HistoryService } from "../history/index.ts";
import type { InboundService } from "../inbound/index.ts";
import type { MailService } from "../mail/index.ts";
import type { PeopleService } from "../people/index.ts";
import type { PushService } from "../push/index.ts";
import type { PhoneReminders } from "../reminders/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { Logger } from "../shared/logger.ts";
import type { SharingService } from "../sharing/index.ts";
import type { TokenService } from "../tokens/index.ts";
import type { WebhookService } from "../webhooks/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import {
  ACCOUNT_PATH,
  AccountRoutes,
  RECOVERY_EMAIL_PATH,
  ResetRoutes,
  TWO_STEP_PATH,
} from "./account-routes.ts";
import { ArchiveRoutes } from "./archive-routes.ts";
import { AssistRoutes } from "./assist-routes.ts";
import { BackupRoutes } from "./backup-routes.ts";
import { Defenses } from "./defenses.ts";
import { FeedRoutes } from "./feed-routes.ts";
import { FileRoutes } from "./file-routes.ts";
import { Guards } from "./guards.ts";
import { HistoryRoutes } from "./history-routes.ts";
import {
  HomeAssistantDoor,
  HomeAssistantIdentity,
  HomeAssistantProxy,
} from "./home-assistant.ts";
import { CookieIdentity, type Identity } from "./identity.ts";
import { InboundRoutes } from "./inbound-routes.ts";
import { MailRoutes } from "./mail-routes.ts";
import { NotificationRoutes } from "./notification-routes.ts";
import {
  ASSIST_PATH,
  BACKUPS_PATH,
  EXPORT_PATH,
  FEED_PATH,
  FILES_PATH,
  HISTORY_PATH,
  IMPORT_PATH,
  INBOUND_PATH,
  MAIL_PATH,
  MEMBERS_PATH,
  NOTIFICATIONS_PATH,
  PEOPLE_PATH,
  PROGRESS_PATH,
  PUSH_PATH,
  SYNC_PATH,
  TOKENS_PATH,
  WEBHOOKS_PATH,
} from "./paths.ts";
import { PeopleRoutes } from "./people-routes.ts";
import { PushRoutes } from "./push-routes.ts";
import {
  Requests,
  type App,
  type AppContext,
  type Variables,
} from "./request.ts";
import { SessionCookies } from "./session-cookies.ts";
import { SessionRoutes } from "./session-routes.ts";
import { SharingRoutes } from "./sharing-routes.ts";
import { SyncRoutes } from "./sync-routes.ts";
import { TokenRoutes, type ApiCertificate } from "./token-routes.ts";
import { WebRoutes } from "./web-routes.ts";
import { WebhookRoutes } from "./webhook-routes.ts";

/** What the app needs from the rest of the server. */
export interface AppDependencies {
  readonly api: ApiService;
  readonly tokens: TokenService;
  readonly webhooks: WebhookService;
  readonly inbound: InboundService;
  readonly archive: ArchiveService;
  readonly assist: AssistService;
  readonly backups: BackupService;
  readonly auth: AuthService;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly push: PushService;
  readonly mail: MailService;
  readonly phoneReminders: PhoneReminders;
  readonly feed: FeedService;
  readonly people: PeopleService;
  readonly sharing: SharingService;
  readonly history: HistoryService;
  readonly logger: Logger;
  readonly webDir: string | null;
  readonly secureCookies: boolean;
  /** The only address requests may come from when Home Assistant signs people in, or null. */
  readonly homeAssistantProxy: string | null;
  /** Tell browsers to use nothing but HTTPS for this host from now on. */
  readonly strictTransport: boolean;
  /** Whether requests come through a proxy that says where they are from. */
  readonly behindProxy: boolean;
  /** What a program needs to know about the API's certificate. */
  readonly apiCertificate: () => ApiCertificate;
  readonly version: string;
}

/** Puts the web server's routes together. */
export class WaymarkApp {
  readonly #app: App;
  readonly #deps: AppDependencies;
  readonly #cookies: SessionCookies;
  readonly #identity: Identity;
  readonly #guards: Guards;

  constructor(app: App, deps: AppDependencies) {
    this.#app = app;
    this.#deps = deps;
    if (deps.homeAssistantProxy === null) {
      this.#cookies = new SessionCookies(deps.secureCookies);
      this.#identity = new CookieIdentity(deps.auth, this.#cookies);
    } else {
      this.#cookies = new SessionCookies(deps.secureCookies, (context) =>
        HomeAssistantProxy.pathOf(context),
      );
      this.#identity = new HomeAssistantIdentity(deps.auth, this.#cookies);
    }
    this.#guards = new Guards(deps.auth, this.#identity);
  }

  /** Build the application. */
  static create(deps: AppDependencies): App {
    const app: App = new Hono<{ Variables: Variables }>();
    const inHomeAssistant = deps.homeAssistantProxy !== null;
    new Defenses(app, deps.logger).add({
      strictTransport: deps.strictTransport,
      isFramed: inHomeAssistant,
    });
    if (deps.homeAssistantProxy !== null) {
      new HomeAssistantDoor(app, deps.homeAssistantProxy).add();
    }
    app.route(API_PATH, PublicApi.create(deps.api, deps.tokens, deps.version));
    new WaymarkApp(app, deps).#addApi();
    if (deps.webDir !== null) {
      new WebRoutes(app, deps.webDir).add(
        inHomeAssistant
          ? (context) => HomeAssistantProxy.pathOf(context)
          : undefined,
      );
    }
    return app;
  }

  /** Build an application with the public API and nothing else, for a port where only tokens count. */
  static createApi({
    api,
    tokens,
    logger,
    version,
  }: Pick<AppDependencies, "api" | "tokens" | "logger" | "version">): App {
    const app: App = new Hono<{ Variables: Variables }>();
    // The certificate there is one Waymark made, which must not bind the rest of the host to HTTPS.
    new Defenses(app, logger).add({ strictTransport: false, isFramed: false });
    app.route(API_PATH, PublicApi.create(api, tokens, version));
    app.all("*", () => {
      throw new HttpError(
        404,
        "notFound",
        `Only the API is here, at ${API_PATH}`,
      );
    });
    return app;
  }

  /** Add the routes the web app uses. */
  #addApi(): void {
    this.#app.get("/api/health", (context) =>
      context.json({ status: "ok", version: this.#deps.version }),
    );
    this.#app.use("/api/*", async (context: AppContext, next) => {
      const place = Requests.placeOf(context, this.#deps.behindProxy);
      context.set(
        "place",
        this.#deps.homeAssistantProxy === null
          ? place
          : { ...place, address: HomeAssistantProxy.addressOf(context) },
      );
      await next();
    });
    const sessions = new SessionRoutes(this.#app, {
      auth: this.#deps.auth,
      cookies: this.#cookies,
      identity: this.#identity,
      logger: this.#deps.logger,
    });
    sessions.add();
    new ResetRoutes(this.#app, this.#deps.auth).add();
    sessions.addSignOut();
    this.#guard();
    this.#addAccount();
    this.#addWorkspace();
    this.#addConnections();
    this.#app.all("/api/*", () => {
      throw new HttpError(404, "notFound", "No such API route");
    });
  }

  /** Say what each route needs; every route after this is for someone signed in. */
  #guard(): void {
    const signedIn = this.#guards.signedIn();
    const confirmed = this.#guards.confirmed();
    for (const route of [
      ACCOUNT_PATH,
      FILES_PATH,
      PUSH_PATH,
      MAIL_PATH,
      NOTIFICATIONS_PATH,
      FEED_PATH,
      PEOPLE_PATH,
      MEMBERS_PATH,
      HISTORY_PATH,
      PROGRESS_PATH,
      EXPORT_PATH,
      IMPORT_PATH,
      BACKUPS_PATH,
      TOKENS_PATH,
      WEBHOOKS_PATH,
      INBOUND_PATH,
      ASSIST_PATH,
      SYNC_PATH,
    ]) {
      // This also covers everything below the path.
      this.#app.use(`${route}/*`, signedIn);
    }
    for (const route of [
      `${TWO_STEP_PATH}/*`,
      `${RECOVERY_EMAIL_PATH}/*`,
      FEED_PATH,
      `${PEOPLE_PATH}/*`,
      TOKENS_PATH,
      `${TOKENS_PATH}/rotate`,
      WEBHOOKS_PATH,
      ASSIST_PATH,
    ]) {
      this.#app.use(route, confirmed);
    }
    this.#app.use(`${SYNC_PATH}/*`, Guards.current());
  }

  /** Add the routes for the account and the people here. */
  #addAccount(): void {
    new AccountRoutes(this.#app, this.#deps.auth).add((context, session) => {
      this.#cookies.set(context, session);
    });
    new PushRoutes(this.#app, this.#deps.push).add();
    new MailRoutes(this.#app, this.#deps.mail).add();
    new NotificationRoutes(this.#app, this.#deps.phoneReminders).add();
    new FeedRoutes({
      app: this.#app,
      feed: this.#deps.feed,
      auth: this.#deps.auth,
    }).add();
    new PeopleRoutes({
      app: this.#app,
      people: this.#deps.people,
      auth: this.#deps.auth,
    }).add();
    new SharingRoutes(this.#app, this.#deps.sharing).add();
  }

  /** Add the routes for what is in a workspace. */
  #addWorkspace(): void {
    const history = new HistoryRoutes(this.#app, this.#deps.history);
    history.add();
    history.addProgress();
    new ArchiveRoutes(this.#app, this.#deps.archive).add();
    new BackupRoutes(this.#app, this.#deps.backups).add();
    new FileRoutes({
      app: this.#app,
      files: this.#deps.files,
      workspace: this.#deps.workspace,
    }).add();
    new SyncRoutes(this.#app, this.#deps.workspace).add();
  }

  /** Add the routes for what other programs and email do here. */
  #addConnections(): void {
    new TokenRoutes({
      app: this.#app,
      tokens: this.#deps.tokens,
      certificate: this.#deps.apiCertificate,
      auth: this.#deps.auth,
    }).add();
    new WebhookRoutes({
      app: this.#app,
      webhooks: this.#deps.webhooks,
      auth: this.#deps.auth,
    }).add();
    new InboundRoutes(this.#app, this.#deps.inbound).add();
    new AssistRoutes(this.#app, this.#deps.assist).add();
  }
}
